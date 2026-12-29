import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { pool } from '../db.js';
import { invalidateCache } from '../lib/responseCache.js';
import { sendNotification } from '../services/notificationService.js';

const router = Router();

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function getHeliusWebhookSecret(): string {
  return (process.env.HELIUS_WEBHOOK_SECRET || '').trim();
}

interface TokenTransfer {
  mint: string;
  toUserAccount: string;
  fromUserAccount: string;
  tokenAmount: number;
  tokenDecimals: number;
}

interface Transaction {
  type: string;
  signature?: string;
  tokenTransfers?: TokenTransfer[];
}

interface HeliusWebhookPayload {
  transactions?: Transaction[];
}

/**
 * Verify a Helius webhook request.
 *
 * Helius does NOT sign webhook bodies (there is no HMAC / `x-helius-signature`).
 * Instead it echoes back, verbatim in the `Authorization` header, whatever
 * static `authHeader` string you configured when the webhook was created. So
 * authenticity is a constant-time comparison of that header against our shared
 * secret — verifying the parsed body is meaningless here.
 *
 * Behaviour:
 *   • secret configured   → require Authorization === secret (fail CLOSED).
 *   • secret NOT configured → warn loudly and allow, so deploying this code
 *     alone never silently breaks live deposit crediting. Set
 *     HELIUS_WEBHOOK_SECRET (and the matching authHeader on the Helius
 *     dashboard) to activate enforcement.
 */
function verifyHeliusAuth(req: Request, secret: string): boolean {
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[Helius Webhook] HELIUS_WEBHOOK_SECRET is not set in production — rejecting webhook (fail-closed).');
      return false;
    }
    console.warn('[Helius Webhook] HELIUS_WEBHOOK_SECRET not set — skipping verification in non-production.');
    return true;
  }

  const provided = (req.headers['authorization'] as string) || '';
  const expected = secret;

  const providedBuf = Buffer.from(provided);
  const expectedBuf = Buffer.from(expected);

  // timingSafeEqual throws on length mismatch — guard first so a wrong-length
  // header is a clean reject rather than an exception.
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Record an incoming USDC transfer for the user associated with `walletAddress`.
 * Returns `true` only when a new transaction row was inserted.
 */
async function updateUserUSDCBalance(
  walletAddress: string,
  fromAddress: string,
  amount: number,
  txSignature: string,
): Promise<boolean> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Find user by Solana wallet address
    const userResult = await client.query(
      `SELECT u.id, u.privy_user_id
       FROM users u
       JOIN wallets w ON w.user_id = u.id
       WHERE w.address = $1 AND w.chain_type = 'solana'
       LIMIT 1`,
      [walletAddress],
    );

    if (!userResult.rows.length) {
      console.log(`No user found for wallet ${walletAddress}, skipping balance update`);
      await client.query('ROLLBACK');
      return false;
    }

    const userId = userResult.rows[0].id;
    const privyUserId = userResult.rows[0].privy_user_id;

    // Record the incoming USDC transfer in transactions atomically — composite unique index
    // prevents TOCTOU duplicate inserts on concurrent webhook retries while allowing
    // Corre-to-Corre transfers (sender outgoing + recipient incoming) to share a tx_signature.
    const insertResult = await client.query(
      `INSERT INTO transactions
       (user_id, chain_type, asset_symbol, amount, direction, tx_signature, from_address, to_address, source)
       VALUES ($1, 'solana', 'USDC', $2, 'incoming', $3, $4, $5, 'helius_webhook')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [userId, amount.toString(), txSignature || null, fromAddress || null, walletAddress],
    );

    await client.query('COMMIT');

    if (insertResult.rows.length === 0) {
      console.log(`[Helius Webhook] Duplicate transfer ${txSignature} ignored (already recorded)`);
      return false;
    }

    invalidateCache(`/transactions/${privyUserId}`);

    void sendNotification({
      privyUserId,
      type: 'deposit_received',
      title: `+$${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC received`,
      body: 'An incoming USDC deposit landed in your Corre wallet and is ready to save or invest.',
      actionUrl: '/home',
      metadata: { amount, txSignature, fromAddress },
      dedupeKey: txSignature ? `helius_deposit:${txSignature}:${privyUserId}` : undefined,
    });

    console.log(
      `USDC incoming transfer recorded: ${amount} USDC to user ${privyUserId} (wallet: ${walletAddress})`,
    );
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error recording incoming USDC transfer:', error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * POST /api/webhooks/helius
 * Receives Helius webhook notifications for token transfers
 */
router.post('/helius', async (req: Request, res: Response) => {
  try {
    // Verify webhook authenticity (static Authorization header echoed by Helius)
    if (!verifyHeliusAuth(req, getHeliusWebhookSecret())) {
      console.error('[Helius Webhook] Invalid or missing Authorization header');
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const transactions = Array.isArray(req.body)
      ? (req.body as Transaction[])
      : Array.isArray((req.body as HeliusWebhookPayload | undefined)?.transactions)
        ? ((req.body as HeliusWebhookPayload).transactions as Transaction[])
        : null;

    if (!transactions) {
      console.warn('Invalid webhook payload structure');
      return res.status(400).json({ error: 'Invalid payload' });
    }

    let processedCount = 0;
    let failedCount = 0;

    for (const tx of transactions) {
      // Only process token transfers
      if (
        (tx.type !== 'TRANSFER' && tx.type !== 'TOKEN_TRANSFER') ||
        !Array.isArray(tx.tokenTransfers)
      ) {
        continue;
      }

      for (const transfer of tx.tokenTransfers) {
        // Only process USDC transfers
        if (transfer.mint !== USDC_MINT || !transfer.toUserAccount) {
          continue;
        }

        try {
          // Helius Enhanced Webhooks deliver transfer.tokenAmount already in UI-scaled decimal units (e.g. 10.5 USDC)
          const amount = Number(transfer.tokenAmount);
          if (!Number.isFinite(amount) || amount <= 0) {
            console.warn(`[Helius Webhook] Skipping non-positive or invalid tokenAmount: ${transfer.tokenAmount}`);
            continue;
          }

          const inserted = await updateUserUSDCBalance(
            transfer.toUserAccount,
            transfer.fromUserAccount || '',
            amount,
            tx.signature || '',
          );

          if (inserted) {
            processedCount++;
          }
        } catch (error) {
          failedCount++;
          console.error(`Error processing USDC transfer to ${transfer.toUserAccount}:`, error);
          // Continue processing other transfers
        }
      }
    }

    if (failedCount > 0) {
      console.error(`[Helius Webhook] ${failedCount} transfer(s) failed to persist (processed: ${processedCount})`);
      return res.status(500).json({
        success: false,
        error: 'Failed to persist one or more transfers',
        processed: processedCount,
        failed: failedCount,
      });
    }

    console.log(`Helius webhook processed ${processedCount} incoming USDC transfers`);
    return res.json({ success: true, processed: processedCount });
  } catch (error) {
    console.error('Helius webhook error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
