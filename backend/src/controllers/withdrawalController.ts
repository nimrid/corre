import type { Request, Response } from "express";
import { pool } from "../db.js";

const FORBIDDEN_WALLET_ERROR = "Forbidden: wallet does not belong to authenticated user";

/**
 * Verifies that `ownerWallet` is registered to `privyUserId` in `wallets`.
 * Allows unauthenticated requests only in non-production when Privy server
 * credentials are not configured (matching `requirePrivyAuth` dev fallback).
 */
export async function assertWalletOwnedByUser(
  privyUserId: string | undefined,
  ownerWallet: string,
): Promise<boolean> {
  if (!privyUserId) {
    const hasPrivyCreds = Boolean(
      process.env.PRIVY_APP_ID?.trim() && process.env.PRIVY_APP_SECRET?.trim(),
    );
    return process.env.NODE_ENV !== "production" && !hasPrivyCreds;
  }

  const result = await pool.query(
    `SELECT 1
       FROM wallets w
       JOIN users u ON u.id = w.user_id
      WHERE u.privy_user_id = $1 AND w.address = $2
      LIMIT 1`,
    [privyUserId, ownerWallet],
  );
  return result.rows.length > 0;
}

/**
 * GET /withdrawals/pending
 */
export async function getPendingWithdrawals(req: Request, res: Response) {
  const { privyUserId, owner } = req.query as { privyUserId: string; owner?: string };

  try {
    if (owner) {
      const owned = await assertWalletOwnedByUser(req.privyUserId, owner);
      if (!owned) {
        return res.status(403).json({ error: FORBIDDEN_WALLET_ERROR });
      }
    }
    const result = await pool.query(
      `SELECT privy_user_id, owner, withdrawal_id, mint_address, native_amount,
              created_timestamp, cooldown_seconds, source, completed, completed_at
         FROM pending_withdrawals
        WHERE privy_user_id = $1 AND completed = FALSE
        ORDER BY created_timestamp DESC`,
      [privyUserId]
    );

    const nowMs = Date.now();

    const mapped = result.rows.map((row) => {
      const createdSec = Number(row.created_timestamp ?? 0);
      const cooldownSec = Number(row.cooldown_seconds ?? 0);
      const readyAtMs = (createdSec + cooldownSec) * 1000;

      return {
        privyUserId: row.privy_user_id as string,
        owner: row.owner as string,
        withdrawalId: row.withdrawal_id as number,
        mintAddress: row.mint_address as string,
        nativeAmount: row.native_amount as string,
        createdTimestamp: createdSec,
        cooldownSeconds: cooldownSec,
        readyAt: new Date(readyAtMs).toISOString(),
        canComplete: nowMs >= readyAtMs,
        source: (row.source ?? undefined) as string | undefined,
      };
    });

    return res.json({ pendingWithdrawals: mapped });
  } catch (err) {
    console.error("Error querying pending withdrawals", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}

/**
 * POST /withdrawals/pending
 */
export async function createPendingWithdrawal(req: Request, res: Response) {
  const body = req.body as {
    privyUserId: string;
    owner: string;
    withdrawalId: number;
    mintAddress: string;
    nativeAmount: string;
    createdTimestamp: number;
    cooldownSeconds: number;
    source?: string;
  };

  try {
    const owned = await assertWalletOwnedByUser(req.privyUserId, body.owner);
    if (!owned) {
      return res.status(403).json({ error: FORBIDDEN_WALLET_ERROR });
    }

    await pool.query(
      `INSERT INTO pending_withdrawals
       (privy_user_id, owner, withdrawal_id, mint_address, native_amount,
        created_timestamp, cooldown_seconds, source, completed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE)
       ON CONFLICT (privy_user_id, withdrawal_id)
       DO UPDATE SET mint_address      = EXCLUDED.mint_address,
                     native_amount     = EXCLUDED.native_amount,
                     created_timestamp = EXCLUDED.created_timestamp,
                     cooldown_seconds  = EXCLUDED.cooldown_seconds,
                     source            = EXCLUDED.source`,
      [
        body.privyUserId, body.owner, body.withdrawalId, body.mintAddress,
        body.nativeAmount, body.createdTimestamp, body.cooldownSeconds,
        body.source ?? null,
      ]
    );

    return res.json({ success: true });
  } catch (err) {
    console.error("Error upserting pending withdrawal", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}

/**
 * POST /withdrawals/complete
 */
export async function completePendingWithdrawal(req: Request, res: Response) {
  const { privyUserId, withdrawalId, owner } = req.body as {
    privyUserId: string;
    withdrawalId: number;
    owner?: string;
  };

  try {
    if (owner) {
      const owned = await assertWalletOwnedByUser(req.privyUserId, owner);
      if (!owned) {
        return res.status(403).json({ error: FORBIDDEN_WALLET_ERROR });
      }
    }

    const existing = await pool.query(
      `SELECT owner
         FROM pending_withdrawals
        WHERE privy_user_id = $1 AND withdrawal_id = $2 AND completed = FALSE
        LIMIT 1`,
      [privyUserId, withdrawalId]
    );

    if (!existing.rows.length) {
      return res.status(404).json({ error: "Pending withdrawal not found" });
    }

    const rowOwner = existing.rows[0].owner as string;
    if (!(await assertWalletOwnedByUser(req.privyUserId, rowOwner))) {
      return res.status(403).json({ error: FORBIDDEN_WALLET_ERROR });
    }

    const result = await pool.query(
      `UPDATE pending_withdrawals
          SET completed    = TRUE,
              completed_at = NOW()
        WHERE privy_user_id = $1 AND withdrawal_id = $2 AND completed = FALSE
        RETURNING id`,
      [privyUserId, withdrawalId]
    );

    if (!result.rows.length) {
      return res.status(404).json({ error: "Pending withdrawal not found" });
    }

    return res.json({ success: true });
  } catch (err) {
    console.error("Error completing pending withdrawal", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}
