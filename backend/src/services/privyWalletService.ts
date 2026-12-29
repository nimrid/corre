/**
 * Privy Wallet Service — Server-Side Transaction Signing
 *
 * Provides server-side wallet operations via the Privy Wallet API:
 * - Lookup a user's embedded Solana wallet (address + wallet ID)
 * - Build USDC SPL transfer transactions
 * - Build Lulo savings deposit transactions
 * - Sign and broadcast via Privy's signAndSendTransaction RPC
 *
 * Security: Uses Privy App ID + App Secret for Basic Auth.
 * All transactions are validated against amount limits before execution.
 */

import { PrivyClient } from "@privy-io/server-auth";
import { pool } from "../db.js";
import { resolveUserId } from "../lib/dbHelpers.js";
import { invalidateCache } from "../lib/responseCache.js";
import { recordReferralAction, REFERRAL_POINTS } from "../lib/referral.js";
import { findStockToken, getStockDecimals } from "../config/usStockTokens.js";
import {
  getSunriseQuote,
  executeSunriseQuote,
  getSunriseOrderByTx,
  listSunriseStocks,
  SunriseApiError,
  USDC_MINT,
} from "./sunriseService.js";
import crypto from "crypto";
import canonicalize from "canonicalize";

// ── Constants ──────────────────────────────────────────────────────────────────
const USDC_DECIMALS = 6;
const LULO_REFERRER = (process.env.LULO_REFERRER || "597T8XMSLJkt39cmTivoQdEBKyufXGipC2nKeJSzPmHe").trim();
const LULO_BASE_URL = "https://api.lulo.fi";
const MAX_IN_CHAT_AMOUNT_USDC = 500; // Maximum single tx for in-chat signing

const PRIVY_API_BASE = "https://api.privy.io/v1";

// ── Environment ────────────────────────────────────────────────────────────────
const privyAppId = process.env.PRIVY_APP_ID || "";
const privyAppSecret = process.env.PRIVY_APP_SECRET || "";

function getLuloApiKey(): string {
  return (process.env.LULO_API_KEY || process.env.VITE_LULO_API_KEY || "").trim();
}

function getPrivyAuthPrivateKey(): string | undefined {
  return process.env.PRIVY_DELEGATE_SIGNER || process.env.PRIVY_AUTH_PRIVATE_KEY;
}

function getSolanaRpc(): string {
  const rpc =
    process.env.SOLANA_RPC_URL ||
    process.env.HELIUS_RPC_URL ||
    process.env.VITE_SOLANA_RPC ||
    process.env.VITE_HELIUS_RPC_URL ||
    "https://api.mainnet-beta.solana.com";
  return rpc.trim().replace(/^['"]|['"]$/g, "").trim();
}

// ── Privy Client ───────────────────────────────────────────────────────────────
const privy = privyAppId && privyAppSecret
  ? new PrivyClient(privyAppId, privyAppSecret, {
      walletApi: {
        authorizationPrivateKey: getPrivyAuthPrivateKey(),
      },
    })
  : null;

// ── Types ──────────────────────────────────────────────────────────────────────
export interface WalletInfo {
  walletAddress: string;
  walletId: string;  // Privy's internal wallet ID for RPC calls
  chainType: "solana";
}

export interface TransactionResult {
  success: boolean;
  txSignature?: string;
  error?: string;
  solscanUrl?: string;
  // When the user's wallet isn't delegated to the agent, this one-tap link
  // sends them to Corre to authorize the agent so future in-chat signing works.
  authorizeUrl?: string;
}

export interface PendingTransaction {
  id: string;
  type: "transfer" | "savings_deposit" | "savings_withdraw" | "stock_buy" | "stock_sell" | "rebalance" | "offramp";
  privyUserId: string;
  walletAddress: string;
  walletId: string;
  usdcAmount: number;
  // Transfer-specific
  recipientAddress?: string;
  // Savings-specific
  vaultType?: "shielded" | "standard";
  // Stock-specific
  stockSymbol?: string;
  stockName?: string;
  stockMint?: string;
  stockDecimals?: number;
  provider?: "sunrise" | "jupiter";
  sharesAmount?: number;
  outAmountRaw?: string;
  jupiterRequestId?: string;
  // Offramp-specific
  offrampOrderId?: string;
  // Metadata
  createdAt: number;
  executed: boolean;
}

// ── Pending Transaction Store (Redis-backed with in-memory fallback) ───────────
import { getRedis, isRedisAvailable } from "../lib/redis.js";
import { sendNotification } from "./notificationService.js";

const PENDING_TX_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PENDING_TX_TTL_SEC = Math.floor(PENDING_TX_TTL_MS / 1000);

// In-memory fallback (single-instance only)
const pendingTransactionsMemory = new Map<string, PendingTransaction>();

// Cleanup expired entries every 60s (in-memory only)
setInterval(() => {
  if (isRedisAvailable()) return; // Redis handles TTL automatically
  const now = Date.now();
  for (const [id, tx] of pendingTransactionsMemory) {
    if (now - tx.createdAt > PENDING_TX_TTL_MS || tx.executed) {
      pendingTransactionsMemory.delete(id);
    }
  }
}, 60_000).unref();

export async function storePendingTransaction(tx: PendingTransaction): Promise<void> {
  const redis = getRedis();
  if (isRedisAvailable() && redis) {
    try {
      await redis.setex(`pending_tx:${tx.id}`, PENDING_TX_TTL_SEC, JSON.stringify(tx));
      return;
    } catch (err) {
      console.error("[PendingTx] Redis store failed, falling back to memory:", err);
    }
  }
  pendingTransactionsMemory.set(tx.id, tx);
}

export async function getPendingTransaction(id: string, _ownerPrivyUserId?: string): Promise<PendingTransaction | null> {
  if (!id) return null;

  let tx: PendingTransaction | undefined;

  const redis = getRedis();
  if (isRedisAvailable() && redis) {
    try {
      const data = await redis.get(`pending_tx:${id}`);
      if (data) tx = JSON.parse(data);
    } catch (err) {
      console.error("[PendingTx] Redis get failed, falling back to memory:", err);
    }
  }

  if (!tx) {
    tx = pendingTransactionsMemory.get(id);
  }

  if (tx) {
    if (Date.now() - tx.createdAt > PENDING_TX_TTL_MS) {
      await deletePendingTransaction(id);
      return null;
    }
    return tx;
  }

  return null;
}

export async function markTransactionExecuted(id: string): Promise<void> {
  const redis = getRedis();
  if (isRedisAvailable() && redis) {
    try {
      const data = await redis.get(`pending_tx:${id}`);
      if (data) {
        const tx = JSON.parse(data);
        tx.executed = true;
        await redis.setex(`pending_tx:${id}`, PENDING_TX_TTL_SEC, JSON.stringify(tx));
      }
      return;
    } catch (err) {
      console.error("[PendingTx] Redis mark failed, falling back to memory:", err);
    }
  }
  const tx = pendingTransactionsMemory.get(id);
  if (tx) tx.executed = true;
}

async function deletePendingTransaction(id: string): Promise<void> {
  const redis = getRedis();
  if (isRedisAvailable() && redis) {
    try {
      await redis.del(`pending_tx:${id}`);
    } catch (err) {
      console.error("[PendingTx] Redis delete failed:", err);
    }
  }
  pendingTransactionsMemory.delete(id);
}

// ── Helper to validate Privy Wallet IDs ───────────────────────────────────────
function isValidPrivyWalletId(id?: string): boolean {
  if (!id || typeof id !== "string") return false;
  const trimmed = id.trim();
  // Solana base58 public keys are 32-44 chars base58. Privy wallet IDs are CUIDs/UUIDs like "clx...", "cm...", "w_..."
  // If it matches a 32-44 base58 address, it's a Solana address, NOT a Privy wallet ID.
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
    return false;
  }
  return trimmed.length > 5;
}

/**
 * Gets real Privy wallet details (address + Privy wallet ID) for a user via Privy API.
 */
async function getPrivyWalletDetails(
  privyUserId: string,
  targetAddress?: string
): Promise<{ walletAddress: string; walletId: string } | null> {
  if (!privy || !privyUserId) return null;

  try {
    const pUser = await privy.getUser(privyUserId).catch(() => null);
    if (!pUser || !pUser.linkedAccounts) return null;

    const solWallets = pUser.linkedAccounts.filter((a: any) => {
      const isWalletType = a.type === "wallet" || a.type === "solana";
      const chainType = String(a.chainType || a.chain_type || "").toLowerCase();
      const addr = typeof a.address === "string" ? a.address.trim() : "";
      const isSolanaChain =
        chainType !== "ethereum" &&
        !addr.toLowerCase().startsWith("0x") &&
        (chainType === "solana" || (chainType === "" && Boolean(addr)));
      const isPrivyClient =
        a.walletClientType === "privy" || a.wallet_client_type === "privy";
      return isWalletType && isSolanaChain && isPrivyClient;
    });

    console.log(`[PrivyWallet] Found ${solWallets.length} embedded Solana wallets for Privy user ${privyUserId}`);

    // Try case-insensitive address match first
    for (const w of solWallets) {
      const addr = (w as any).address;
      const wId = (w as any).id || (w as any).walletId;

      if (targetAddress && addr) {
        if (addr.toLowerCase().trim() === targetAddress.toLowerCase().trim()) {
          if (isValidPrivyWalletId(wId)) {
            return { walletAddress: addr, walletId: wId };
          }
        }
      }
    }

    // Fall back to first Solana wallet with a valid Privy wallet ID
    for (const w of solWallets) {
      const addr = (w as any).address;
      const wId = (w as any).id || (w as any).walletId;
      if (addr && isValidPrivyWalletId(wId)) {
        return { walletAddress: addr, walletId: wId };
      }
    }
  } catch (err) {
    console.error(`[PrivyWallet] Error fetching Privy wallet details for ${privyUserId}:`, err);
  }

  return null;
}

// ── Wallet Lookup ──────────────────────────────────────────────────────────────
/**
 * Looks up a user's embedded Solana wallet address and Privy wallet ID.
 * Resolves local DB user records and validates Privy API embedded wallet IDs.
 */
export async function lookupUserWallet(privyUserId: string): Promise<WalletInfo | null> {
  if (!privyUserId) return null;

  let actualPrivyUserId = privyUserId;
  let userId: number | null = null;

  // 1. Check if privyUserId is an email address
  if (privyUserId.includes("@")) {
    try {
      const userRes = await pool.query(`SELECT id, privy_user_id FROM users WHERE email = $1`, [privyUserId.toLowerCase()]);
      if (userRes.rows.length > 0) {
        userId = userRes.rows[0].id;
        actualPrivyUserId = userRes.rows[0].privy_user_id;
      }
    } catch (e) {}
  } else {
    try {
      userId = await resolveUserId(privyUserId);
    } catch (e) {}
  }

  // 2. Query local DB for wallet linked to user
  let localAddress: string | undefined;
  if (userId) {
    try {
      const walletRes = await pool.query(
        `SELECT address FROM wallets WHERE user_id = $1 AND chain_type = 'solana' LIMIT 1`,
        [userId]
      );
      localAddress = walletRes.rows[0]?.address;
    } catch (err) {
      console.warn("[PrivyWallet] DB wallet lookup failed:", err);
    }
  }

  // 3. Fetch real Privy Wallet Details (walletAddress & valid Privy walletId) via Privy API
  const details = await getPrivyWalletDetails(actualPrivyUserId, localAddress);
  if (details) {
    return {
      walletAddress: details.walletAddress,
      walletId: isValidPrivyWalletId(details.walletId) ? details.walletId : "",
      chainType: "solana",
    };
  }

  if (localAddress) {
    return {
      walletAddress: localAddress,
      walletId: "",
      chainType: "solana",
    };
  }

  return null;
}

// ── Amount Validation ──────────────────────────────────────────────────────────
export function validateInChatAmount(usdcAmount: number): { valid: boolean; reason?: string } {
  if (!usdcAmount || !isFinite(usdcAmount) || usdcAmount <= 0) {
    return { valid: false, reason: "Invalid amount. Please provide a positive number." };
  }
  if (usdcAmount > MAX_IN_CHAT_AMOUNT_USDC) {
    return {
      valid: false,
      reason: `In-chat transactions are limited to $${MAX_IN_CHAT_AMOUNT_USDC} USDC. For larger amounts, please use the Corre web app.`,
    };
  }
  return { valid: true };
}

// ── Build USDC Transfer Transaction ────────────────────────────────────────────
/**
 * Constructs a raw Solana SPL TransferChecked transaction for USDC.
 */
export async function buildUsdcTransferTx(
  senderAddress: string,
  recipientAddress: string,
  usdcAmount: number,
  feePayerAddress?: string
): Promise<string> {
  const {
    Connection,
    PublicKey,
    Transaction,
  } = await import("@solana/web3.js");
  const {
    createTransferCheckedInstruction,
    createAssociatedTokenAccountIdempotentInstruction,
    getAssociatedTokenAddress,
  } = await import("@solana/spl-token");

  const connection = new Connection(getSolanaRpc(), "confirmed");
  const senderPubkey = new PublicKey(senderAddress);
  const recipientPubkey = new PublicKey(recipientAddress);
  const mintPubkey = new PublicKey(USDC_MINT);
  const payerPubkey = feePayerAddress ? new PublicKey(feePayerAddress) : senderPubkey;

  const senderAta = await getAssociatedTokenAddress(mintPubkey, senderPubkey, true);
  const recipientAta = await getAssociatedTokenAddress(mintPubkey, recipientPubkey, true);

  const rawAmount = BigInt(Math.round(usdcAmount * Math.pow(10, USDC_DECIMALS)));

  const tx = new Transaction();

  // Ensure the recipient's USDC associated token account exists. If it does not,
  // TransferChecked fails simulation with InvalidAccountData. The idempotent
  // instruction is a no-op when the ATA already exists, so it's always safe to include.
  // Use senderPubkey (NOT payerPubkey/feePayerAddress) as the ATA rent payer so
  // sponsored transfers do not attempt to debit lamports from the gas sponsor.
  const recipientAtaInfo = await connection.getAccountInfo(recipientAta);
  if (!recipientAtaInfo) {
    tx.add(
      createAssociatedTokenAccountIdempotentInstruction(
        senderPubkey,
        recipientAta,
        recipientPubkey,
        mintPubkey
      )
    );
  }

  const transferInstruction = createTransferCheckedInstruction(
    senderAta,
    mintPubkey,
    recipientAta,
    senderPubkey,
    rawAmount,
    USDC_DECIMALS
  );

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = payerPubkey;
  tx.add(transferInstruction);

  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}

const LULO_TIMEOUT_MS = 15_000;

async function generateLuloTransaction(
  action: "deposit" | "withdrawProtected" | "initiateRegularWithdraw" | "completeRegularWithdrawal",
  body: Record<string, unknown>,
  errorLabel: string
): Promise<string> {
  const apiKey = getLuloApiKey();
  const url = `${LULO_BASE_URL}/v1/generate.transactions.${action}?priorityFee=50000`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers["x-api-key"] = apiKey;
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(LULO_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`[PrivyWallet] Lulo ${action} API error:`, errorText);
    throw new Error(`Failed to generate Lulo ${errorLabel} transaction: ${errorText}`);
  }

  const data = (await response.json()) as any;
  const encodedTx: string | undefined =
    data?.transaction ||
    data?.tx ||
    data?.transactions?.[0]?.transaction;

  if (!encodedTx || typeof encodedTx !== "string") {
    throw new Error(`Lulo ${errorLabel} transaction not found in response.`);
  }

  return encodedTx;
}

// ── Build Lulo Savings Deposit Transaction ─────────────────────────────────────
/**
 * Fetches a deposit transaction from Lulo API for savings yield deposits.
 */
export async function buildSavingsDepositTx(
  userWalletAddress: string,
  usdcAmount: number,
  vaultType: "shielded" | "standard" | "protected" | "regular" = "shielded",
  feePayerAddress?: string
): Promise<string> {
  const isProtected = vaultType === "shielded" || vaultType === "protected";
  return generateLuloTransaction(
    "deposit",
    {
      owner: userWalletAddress,
      feePayer: feePayerAddress || userWalletAddress,
      mintAddress: USDC_MINT,
      regularAmount: isProtected ? 0 : usdcAmount,
      protectedAmount: isProtected ? usdcAmount : 0,
      referrer: LULO_REFERRER,
    },
    "deposit"
  );
}

/**
 * Fetches a withdrawal transaction from Lulo API for savings yield withdrawals
 * (instant protected withdrawal or initiating a 24h cooldown regular withdrawal).
 */
export async function buildSavingsWithdrawTx(
  userWalletAddress: string,
  usdcAmount: number,
  vaultType: "shielded" | "standard" | "protected" | "regular" = "shielded",
  feePayerAddress?: string
): Promise<string> {
  const isProtected = vaultType === "shielded" || vaultType === "protected";
  const action = isProtected ? "withdrawProtected" : "initiateRegularWithdraw";
  return generateLuloTransaction(
    action,
    {
      owner: userWalletAddress,
      feePayer: feePayerAddress || userWalletAddress,
      mintAddress: USDC_MINT,
      amount: usdcAmount,
    },
    "withdrawal"
  );
}

/**
 * Fetches a transaction to complete/claim a regular Lulo withdrawal once its cooldown has elapsed.
 */
export async function buildCompleteRegularWithdrawalTx(
  userWalletAddress: string,
  pendingWithdrawalId: number | string,
  feePayerAddress?: string
): Promise<string> {
  const numericWithdrawalId = Number(pendingWithdrawalId);
  if (!Number.isFinite(numericWithdrawalId)) {
    throw new Error(`Invalid pendingWithdrawalId: ${pendingWithdrawalId}`);
  }

  return generateLuloTransaction(
    "completeRegularWithdrawal",
    {
      owner: userWalletAddress,
      feePayer: feePayerAddress || userWalletAddress,
      pendingWithdrawalId: numericWithdrawalId,
    },
    "complete regular withdrawal"
  );
}

// ── Canonical Signature helper for Privy REST Wallet API ───────────────────────
// Implements Privy's required signing flow per docs:
// https://docs.privy.io/controls/authorization-keys/using-owners/sign/direct-implementation
//
// Steps:
// 1. Build payload object {version, method, url, body, headers}
// 2. RFC 8785 canonicalize (sorted keys, minimal separators)
// 3. Sign with crypto.sign('sha256', buffer, privateKey) — outputs DER base64

function signPrivyRpcRequest(
  method: string,
  url: string,
  body: object,
  expiryTimestamp: number,
  idempotencyKey?: string
): string | null {
  const rawKey = getPrivyAuthPrivateKey();
  if (!rawKey) return null;

  try {
    // Strip the 'wallet-auth:' prefix and wrap in PEM format
    const keyBase64 = rawKey.replace(/^wallet-auth:/i, "").trim();
    const privateKeyPem = `-----BEGIN PRIVATE KEY-----\n${keyBase64}\n-----END PRIVATE KEY-----`;
    const privateKey = crypto.createPrivateKey({ key: privateKeyPem, format: "pem" });

    const headers: Record<string, string> = {
      "privy-app-id": privyAppId,
      // Must be a string to exactly match the `privy-request-expiry` header value sent
      // on the request. RFC 8785 canonicalization is type-sensitive, so signing a number
      // here while sending a string header produces a mismatched signature → Privy 401.
      "privy-request-expiry": String(expiryTimestamp),
    };

    // Privy requires EVERY privy-* header sent on the HTTP request to be inside
    // the RFC 8785 canonicalized signature payload.
    if (idempotencyKey) {
      headers["privy-idempotency-key"] = idempotencyKey;
    }

    // Build the signature payload exactly per Privy's spec
    const payloadToSign: Record<string, unknown> = {
      version: 1,
      method: method.toUpperCase(),
      url,
      body,
      headers,
    };

    // RFC 8785 JSON canonicalization (sorted keys, minimal whitespace)
    const serializedPayload = canonicalize(payloadToSign) as string;
    const payloadBuffer = Buffer.from(serializedPayload);

    // Sign using crypto.sign() — produces DER-encoded ECDSA signature in base64
    const signatureBuffer = crypto.sign("sha256", payloadBuffer, privateKey);
    return signatureBuffer.toString("base64");
  } catch (err) {
    console.warn("[PrivyWallet] Failed to create RPC authorization signature:", err);
    return null;
  }
}

// ── Sign and Send via Privy Wallet API ─────────────────────────────────────────
/**
 * Signs and broadcasts a Solana transaction using Privy's Wallet API.
 *
 * Uses Basic Auth with PRIVY_APP_ID:PRIVY_APP_SECRET and PRIVY_AUTH_PRIVATE_KEY signature.
 * The wallet must be an embedded wallet managed by the Privy app.
 *
 * @param walletId - Privy's internal wallet ID (from linkedAccounts)
 * @param base64Transaction - Base64-encoded serialized transaction
 * @returns Transaction signature/hash
 */
export async function signAndSendViaPrivy(
  walletId: string,
  base64Transaction: string,
  idempotencyKey?: string
): Promise<string> {
  // Solana mainnet CAIP-2 identifier
  const caip2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

  const rpcPayload = {
    method: "signAndSendTransaction",
    caip2,
    params: {
      transaction: base64Transaction,
      encoding: "base64",
    },
  };

  console.log(`[PrivyWallet] Calling signAndSendTransaction for wallet ${walletId}`);

  const result = await postPrivyWalletRpc(walletId, rpcPayload, idempotencyKey);
  const txHash = result?.data?.hash || result?.hash || result?.data?.signature || result?.signature || "";

  if (!txHash) {
    console.error("[PrivyWallet] No tx hash in response:", JSON.stringify(result));
    throw new Error("Transaction was submitted but no signature was returned.");
  }

  console.log(`[PrivyWallet] Transaction signed and sent: ${txHash}`);
  return txHash;
}

/**
 * Signs a transaction with the user's Privy wallet WITHOUT broadcasting it.
 *
 * Used for gas-sponsored transactions: Privy applies the user's signature, then the
 * fee payer co-signs and we broadcast. Mirrors the frontend + sponsorTransaction flow.
 *
 * @returns Base64-encoded transaction with the user's signature applied.
 */
export async function signViaPrivy(
  walletId: string,
  base64Transaction: string,
  idempotencyKey?: string
): Promise<string> {
  const rpcPayload = {
    method: "signTransaction",
    params: {
      transaction: base64Transaction,
      encoding: "base64",
    },
  };

  console.log(`[PrivyWallet] Calling signTransaction (sign-only) for wallet ${walletId}`);

  const result = await postPrivyWalletRpc(walletId, rpcPayload, idempotencyKey);
  const signed =
    result?.data?.signed_transaction ||
    result?.signed_transaction ||
    result?.data?.signedTransaction ||
    result?.signedTransaction ||
    "";

  if (!signed) {
    console.error("[PrivyWallet] No signed_transaction in response:", JSON.stringify(result));
    throw new Error("Privy did not return a signed transaction.");
  }

  return signed;
}

/**
 * Co-signs a user-signed transaction with the fee payer (gas sponsor) key and broadcasts it.
 *
 * The fee payer private key (FEE_PAYER_PRIVATE_KEY, base58) is the same key used by the
 * backend's /gas-sponsorship/sponsor-transaction endpoint. Handles both legacy and
 * versioned transactions.
 */
async function coSignWithFeePayerAndBroadcast(
  signedBase64Tx: string,
  onBeforeBroadcast?: () => Promise<void>
): Promise<string> {
  const feePayerKey = process.env.FEE_PAYER_PRIVATE_KEY;
  if (!feePayerKey) {
    throw new Error("Gas sponsorship is unavailable: FEE_PAYER_PRIVATE_KEY is not configured.");
  }

  const { Keypair, Connection, VersionedTransaction } = await import("@solana/web3.js");
  const bs58 = (await import("bs58")).default;

  const feePayerWallet = Keypair.fromSecretKey(bs58.decode(feePayerKey));
  const feePayerAddress = feePayerWallet.publicKey.toBase58();
  const connection = new Connection(getSolanaRpc(), "confirmed");

  const txBuffer = Buffer.from(signedBase64Tx, "base64");

  // VersionedTransaction.deserialize correctly parses both legacy and versioned 
  // transactions transparently, avoiding the "Versioned messages must be deserialized..." error
  const vtx = VersionedTransaction.deserialize(txBuffer);
  const message = vtx.message;

  let addressLookupTableAccounts: any[] = [];
  if (message.addressTableLookups && message.addressTableLookups.length > 0) {
    const lookups = await Promise.all(
      message.addressTableLookups.map((lookup) => connection.getAddressLookupTable(lookup.accountKey))
    );
    addressLookupTableAccounts = lookups.map((l) => l.value).filter((l) => l !== null);
  }

  const accountKeys = message.getAccountKeys({ addressLookupTableAccounts });
  const feePayer = accountKeys.get(0);
  if (!feePayer || feePayer.toBase58() !== feePayerAddress) {
    throw new Error("Invalid fee payer in transaction.");
  }

  // Guard against unauthorized use of FEE_PAYER_ADDRESS:
  // - Block FEE_PAYER as a writable/signer account in System Program Transfer (2),
  //   Assign (1), or TransferWithSeed (11) instructions.
  // - Block FEE_PAYER as a writable/signer account in SPL Token and Token-2022 instructions.
  // - Allow CreateAssociatedTokenAccount / Lulo PDA rent init when legitimately generated.
  const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
  const TOKEN_PROGRAMS = new Set([
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022
  ]);

  for (const instruction of message.compiledInstructions) {
    const programId = accountKeys.get(instruction.programIdIndex)?.toBase58();
    if (!programId) continue;

    let checkFeePayer = false;
    if (programId === SYSTEM_PROGRAM_ID) {
      const data = instruction.data;
      const sysIxType =
        data.length >= 4
          ? Buffer.from(data).readUInt32LE(0)
          : data.length > 0
            ? data[0]
            : -1;
      if (sysIxType === 2 || sysIxType === 1 || sysIxType === 11) {
        checkFeePayer = true;
      }
    } else if (TOKEN_PROGRAMS.has(programId)) {
      checkFeePayer = true;
    }

    if (checkFeePayer) {
      for (const keyIndex of instruction.accountKeyIndexes) {
        if (keyIndex < 0 || keyIndex >= accountKeys.length) {
          throw new Error("Malformed instruction account index.");
        }
        const accountAddress = accountKeys.get(keyIndex)?.toBase58();
        if (
          accountAddress === feePayerAddress &&
          (message.isAccountWritable(keyIndex) || message.isAccountSigner(keyIndex))
        ) {
          throw new Error("Transaction attempts unauthorized use of fee payer account.");
        }
      }
    }
  }

  vtx.sign([feePayerWallet]); // fills the fee payer's signature slot (works for both)
  const rawTx = vtx.serialize();

  await onBeforeBroadcast?.();
  const signature = await connection.sendRawTransaction(rawTx);
  console.log(`[PrivyWallet] Sponsored transaction co-signed and broadcast: ${signature}`);
  return signature;
}

/**
 * Shared low-level caller for Privy's Wallet RPC endpoint (POST /v1/wallets/{id}/rpc).
 * Applies Basic Auth + the required authorization signature headers.
 */
async function postPrivyWalletRpc(
  walletId: string,
  rpcPayload: object,
  idempotencyKey?: string
): Promise<any> {
  if (!privyAppId || !privyAppSecret) {
    throw new Error("Privy App credentials not configured (PRIVY_APP_ID / PRIVY_APP_SECRET).");
  }

  const authHeader = "Basic " + Buffer.from(`${privyAppId}:${privyAppSecret}`).toString("base64");
  const url = `${PRIVY_API_BASE}/wallets/${encodeURIComponent(walletId)}/rpc`;
  const expiryTimestamp = Date.now() + 5 * 60 * 1000; // 5 minutes in future

  const authSig = signPrivyRpcRequest("POST", url, rpcPayload, expiryTimestamp, idempotencyKey);
  if (getPrivyAuthPrivateKey() && !authSig) {
    throw new Error("Privy RPC authorization signing failed despite configured authorization key.");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Authorization": authHeader,
    "privy-app-id": privyAppId,
    "privy-request-expiry": String(expiryTimestamp),
  };

  if (idempotencyKey) {
    headers["privy-idempotency-key"] = idempotencyKey;
  }

  if (authSig) {
    headers["privy-authorization-signature"] = authSig;
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(rpcPayload),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    const errBody = await response.text();
    console.error(`[PrivyWallet] RPC call failed (${response.status}):`, errBody);
    throw new Error(`Privy signing failed (${response.status}): ${errBody}`);
  }

  return response.json();
}

// ── Gas Sponsorship Check ──────────────────────────────────────────────────────
/**
 * Checks gas sponsorship eligibility for a user's transaction.
 * Returns the fee payer address if eligible, null otherwise.
 */
export async function checkGasSponsorship(
  privyUserId: string,
  amountUSD: number,
  _backendUrl = ""
): Promise<{ sponsored: boolean; feePayerAddress?: string }> {
  try {
    const { checkGasSponsorshipEligibility, checkCircuitBreaker } = await import("../middleware/gasSponsorship.js");
    const circuitBreaker = await checkCircuitBreaker();
    if (!circuitBreaker.enabled) {
      return { sponsored: false };
    }

    const eligibility = await checkGasSponsorshipEligibility(privyUserId, amountUSD);
    if (!eligibility.allowed || eligibility.sponsorshipAllowed === false) {
      return { sponsored: false };
    }

    const feePayerKey = process.env.FEE_PAYER_PRIVATE_KEY;
    if (feePayerKey) {
      const { Keypair } = await import("@solana/web3.js");
      const bs58 = (await import("bs58")).default;
      const feePayerWallet = Keypair.fromSecretKey(bs58.decode(feePayerKey));
      return { sponsored: true, feePayerAddress: feePayerWallet.publicKey.toBase58() };
    }

    return { sponsored: false };
  } catch (err) {
    console.warn("[PrivyWallet] Gas sponsorship internal check failed:", err);
    return { sponsored: false };
  }
}

// In-flight lock preventing concurrent execution / double-spend of the same pending tx ID
const executingTransactions = new Set<string>();

// ── Execute Pending Transaction ────────────────────────────────────────────────
/**
 * Executes a previously prepared pending transaction.
 * This is the main entry point called by the execute_transaction MCP tool.
 */
export async function executePendingTransaction(
  transactionId: string,
  callerPrivyUserId?: string
): Promise<TransactionResult> {
  if (!transactionId || executingTransactions.has(transactionId)) {
    return { success: false, error: "Transaction is already executing" };
  }

  executingTransactions.add(transactionId);
  let broadcastAttempted = false;
  let redisLockAcquired = false;
  const lockKey = `pending_tx_lock:${transactionId}`;

  const redis = getRedis();
  try {
    if (isRedisAvailable() && redis) {
      const lockResult = await redis.set(lockKey, "1", "EX", 120, "NX");
      if (lockResult === null) {
        return { success: false, error: "Transaction is already executing" };
      }
      redisLockAcquired = true;
    }

    const pending = await getPendingTransaction(transactionId, callerPrivyUserId);
    if (!pending) {
      return { success: false, error: "Transaction not found or expired. Please prepare a new transaction." };
    }

    // 🔒 Ownership check: the caller executing the transaction must be the same
    // authenticated user who prepared it. Prevents one user from broadcasting
    // another user's pending transaction.
    if (!callerPrivyUserId || pending.privyUserId !== callerPrivyUserId) {
      return { success: false, error: "You are not authorized to execute this transaction." };
    }

    if (pending.executed) {
      return { success: false, error: "This transaction has already been executed." };
    }

    // Validate amount limits.
    // Stock sells are denominated in shares (usdcAmount is 0), so validate the
    // share quantity instead of the USDC notional for that type.
    if (pending.type === "stock_sell") {
      if (!pending.sharesAmount || !isFinite(pending.sharesAmount) || pending.sharesAmount <= 0) {
        return { success: false, error: "Invalid share amount. Please prepare a new sell order." };
      }
    } else {
      const amountCheck = validateInChatAmount(pending.usdcAmount);
      if (!amountCheck.valid) {
        return { success: false, error: amountCheck.reason };
      }
    }

    // Ensure walletId is valid for Privy server signing
    if (!isValidPrivyWalletId(pending.walletId)) {
      const appBaseUrl = (
        process.env.FRONTEND_URL ||
        process.env.APP_URL ||
        process.env.VITE_APP_URL ||
        "http://localhost:8080"
      ).trim().replace(/\/+$/, "");
      return {
        success: false,
        error:
          "Your wallet isn't authorized for in-chat signing yet. Tap the link to authorize your AI agent in Corre (one-time), then ask me to run this again.",
        authorizeUrl: `${appBaseUrl}/login`,
      };
    }

    let txSignature: string;

    const markBeforeBroadcast = async () => {
      broadcastAttempted = true;
      await markTransactionExecuted(transactionId);
    };

    if (pending.type === "stock_buy" || pending.type === "stock_sell") {
      if (pending.provider === "jupiter") {
        // Legacy xStocks fallback (Jupiter V2 Order + Execute)
        const stockResult = await executeJupiterStockOrder(pending, markBeforeBroadcast);
        txSignature = stockResult.txSignature;
        if (stockResult.outAmountRaw) {
          pending.outAmountRaw = stockResult.outAmountRaw;
        }
        if (stockResult.requestId) {
          pending.jupiterRequestId = stockResult.requestId;
        }
      } else {
        const isBuy = pending.type === "stock_buy";
        const sunriseResult = await executeSunriseStockOrder(
          pending.walletId,
          pending.walletAddress,
          pending,
          isBuy,
          pending.id,
          pending.privyUserId,
          markBeforeBroadcast
        );
        if (!sunriseResult.success) {
          return {
            success: false,
            error: sunriseResult.error || "Failed to execute Sunrise stock order.",
            ...(sunriseResult.signature
              ? {
                  txSignature: sunriseResult.signature,
                  solscanUrl: `https://solscan.io/tx/${sunriseResult.signature}`,
                }
              : {}),
          };
        }
        txSignature = sunriseResult.signature || "";
        if (sunriseResult.outAmountRaw) {
          pending.outAmountRaw = sunriseResult.outAmountRaw;
        }
        if (sunriseResult.quoteId) {
          pending.jupiterRequestId = sunriseResult.quoteId;
        }
      }
    } else {
      let base64Tx: string;

      // Determine the backend URL for gas sponsorship check
      const backendUrl = process.env.BACKEND_URL || process.env.APP_URL || "http://localhost:3001";

      // Check gas sponsorship eligibility
      const gasSponsor = await checkGasSponsorship(pending.privyUserId, pending.usdcAmount, backendUrl);
      const feePayerAddress = gasSponsor.sponsored ? gasSponsor.feePayerAddress : undefined;

      // Build the transaction based on type
      switch (pending.type) {
        case "transfer": {
          if (!pending.recipientAddress) {
            return { success: false, error: "Recipient address missing from transaction." };
          }
          base64Tx = await buildUsdcTransferTx(
            pending.walletAddress,
            pending.recipientAddress,
            pending.usdcAmount,
            feePayerAddress
          );
          break;
        }
        case "savings_deposit": {
          base64Tx = await buildSavingsDepositTx(
            pending.walletAddress,
            pending.usdcAmount,
            pending.vaultType || "shielded",
            feePayerAddress
          );
          break;
        }
        case "savings_withdraw": {
          base64Tx = await buildSavingsWithdrawTx(
            pending.walletAddress,
            pending.usdcAmount,
            pending.vaultType || "shielded",
            feePayerAddress
          );
          break;
        }
        case "offramp": {
          if (!pending.recipientAddress) {
            return { success: false, error: "Offramp deposit address missing from transaction. Please prepare a new offramp order." };
          }
          base64Tx = await buildUsdcTransferTx(
            pending.walletAddress,
            pending.recipientAddress,
            pending.usdcAmount,
            feePayerAddress
          );
          break;
        }
        default:
          return { success: false, error: `Unknown transaction type: ${pending.type}` };
      }

      // Sign and send via Privy.
      // If the transaction is gas-sponsored, its fee payer is the sponsor address, so Privy
      // can only apply the user's signature — the fee payer must co-sign before broadcast.
      // Otherwise the user's wallet is the fee payer and Privy can sign + send in one call.
      if (feePayerAddress) {
        const userSignedTx = await signViaPrivy(pending.walletId, base64Tx, pending.id);
        txSignature = await coSignWithFeePayerAndBroadcast(userSignedTx, markBeforeBroadcast);
      } else {
        await markBeforeBroadcast();
        txSignature = await signAndSendViaPrivy(pending.walletId, base64Tx, pending.id);
      }
    }

    // Record in DB (fire-and-forget)
    recordTransaction(pending, txSignature).catch((err) =>
      console.error("[PrivyWallet] Failed to record transaction:", err)
    );

    const solscanUrl = txSignature ? `https://solscan.io/tx/${txSignature}` : undefined;

    return {
      success: true,
      ...(txSignature ? { txSignature } : {}),
      ...(solscanUrl ? { solscanUrl } : {}),
    };
  } catch (err: any) {
    console.error("[PrivyWallet] Transaction execution failed:", err);
    const rawError = err?.message || String(err);
    const userFriendlyError = formatUserFriendlySolanaError(rawError);

    return {
      success: false,
      error: userFriendlyError,
    };
  } finally {
    executingTransactions.delete(transactionId);
    if (redisLockAcquired && !broadcastAttempted && redis) {
      await redis.del(lockKey).catch(() => {});
    }
  }
}

/**
 * Converts raw RPC, Solana, or Privy errors into user-friendly explanations.
 */
export function formatUserFriendlySolanaError(rawError: string): string {
  if (!rawError) return "Transaction execution failed. Please try again or use the Corre app.";

  const normalized = typeof rawError === "string"
    ? rawError.replace(/\\"/g, '"')
    : JSON.stringify(rawError);

  // Price Slippage FIRST (0x1771 / 6001 / slippage) — must precede 0x1 check
  if (/\b0x1771\b|\b6001\b|slippage/i.test(normalized)) {
    return "Price Moved (Slippage Exceeded): Market prices changed before confirmation. Please try again.";
  }

  // Insufficient Funds / Custom: 1 (SPL Token 0x1)
  if (
    /\b0x1\b/i.test(normalized) ||
    /Custom["']?\s*:\s*1\b/.test(normalized) ||
    /\bInsufficientFunds\b/i.test(normalized) ||
    /insufficient\s+(lamports|funds|balance)/i.test(normalized)
  ) {
    return "Insufficient Balance: Your Solana wallet does not have enough USDC (or SOL for gas fees) to complete this transaction. Please fund your wallet and try again.";
  }

  // Authorization / Session
  if (/\bunauthorized\b|not authorized|invalid token/i.test(normalized)) {
    return "Session Authorization Required: Your wallet session expired. Please sign into Corre to authorize your AI agent.";
  }

  // Timeout / Network errors
  if (/AbortError|TimeoutError|timed out/i.test(normalized)) {
    return "Network timeout while processing transaction. Please check your transaction history before retrying.";
  }

  // Unknown errors: return a clean sanitized message without leaking raw stack traces or internal upstream JSON
  return "Transaction failed. Please verify your wallet balance and try again, or use the Corre app.";
}

// ── Record Transaction in DB ───────────────────────────────────────────────────
async function recordTransaction(pending: PendingTransaction, txSignature: string): Promise<void> {
  try {
    const userId = await resolveUserId(pending.privyUserId);
    if (!userId) return;

    const normalizedTxSig = txSignature && txSignature.trim() ? txSignature.trim() : null;

    if (pending.type === "transfer") {
      await pool.query(
        `INSERT INTO transactions (user_id, chain_type, asset_symbol, amount, direction, tx_signature, from_address, to_address, source)
         VALUES ($1, 'solana', 'USDC', $2, 'outgoing', $3, $4, $5, 'mcp_in_chat')
         ON CONFLICT DO NOTHING`,
        [userId, pending.usdcAmount.toString(), normalizedTxSig, pending.walletAddress, pending.recipientAddress]
      );
      invalidateCache(`/transactions/${pending.privyUserId}`);
    } else if (pending.type === "savings_deposit") {
      const vaultType = pending.vaultType === "shielded" ? "protected" : "regular";
      const vaultLabel = pending.vaultType === "shielded" ? "lulo_vault_protected" : "lulo_vault_regular";
      await pool.query(
        `INSERT INTO transactions (user_id, chain_type, asset_symbol, amount, direction, tx_signature, from_address, to_address, source)
         VALUES ($1, 'solana', 'USDC', $2, 'outgoing', $3, $4, $5, 'mcp_in_chat')
         ON CONFLICT DO NOTHING`,
        [userId, pending.usdcAmount.toString(), normalizedTxSig, pending.walletAddress, vaultLabel]
      );
      await pool.query(
        `INSERT INTO savings_activity (user_id, vault_type, direction, usdc_amount, wallet_address, tx_signature, source)
         VALUES ($1, $2, 'deposit', $3, $4, $5, 'mcp_in_chat')
         ON CONFLICT DO NOTHING`,
        [userId, vaultType, pending.usdcAmount.toString(), pending.walletAddress || null, normalizedTxSig]
      );
      invalidateCache(`/savings-activity/${pending.privyUserId}`);
      invalidateCache(`/transactions/${pending.privyUserId}`);
    } else if (pending.type === "savings_withdraw") {
      const vaultType = pending.vaultType === "shielded" ? "protected" : "regular";
      const vaultLabel = pending.vaultType === "shielded" ? "lulo_vault_protected" : "lulo_vault_regular";
      await pool.query(
        `INSERT INTO transactions (user_id, chain_type, asset_symbol, amount, direction, tx_signature, from_address, to_address, source)
         VALUES ($1, 'solana', 'USDC', $2, 'incoming', $3, $4, $5, 'mcp_in_chat')
         ON CONFLICT DO NOTHING`,
        [userId, pending.usdcAmount.toString(), normalizedTxSig, vaultLabel, pending.walletAddress]
      );
      await pool.query(
        `INSERT INTO savings_activity (user_id, vault_type, direction, usdc_amount, wallet_address, tx_signature, source)
         VALUES ($1, $2, 'withdrawal', $3, $4, $5, 'mcp_in_chat')
         ON CONFLICT DO NOTHING`,
        [userId, vaultType, pending.usdcAmount.toString(), pending.walletAddress || null, normalizedTxSig]
      );
      invalidateCache(`/savings-activity/${pending.privyUserId}`);
      invalidateCache(`/transactions/${pending.privyUserId}`);
    } else if (pending.type === "stock_buy") {
      const stockConfig = pending.stockMint ? findStockToken(pending.stockMint) : (pending.stockSymbol ? findStockToken(pending.stockSymbol) : undefined);
      const stockMint = pending.stockMint || stockConfig?.mint;
      if (!stockMint) {
        throw new Error("Cannot record stock_buy transaction: stockMint is missing.");
      }
      const stockName = pending.stockName || stockConfig?.name || pending.stockSymbol || "Tokenized US Stock";
      const stockSymbol = pending.stockSymbol || stockConfig?.symbol || "STOCK";
      const decimals = pending.stockDecimals ?? getStockDecimals(stockMint);
      const sharesAmountStr = pending.outAmountRaw
        ? (Number(pending.outAmountRaw) / (10 ** decimals)).toString()
        : (pending.sharesAmount ? pending.sharesAmount.toString() : null);
      const sharesDelta = sharesAmountStr ? parseFloat(sharesAmountStr) : 0;

      await pool.query(
        `INSERT INTO transactions (user_id, chain_type, asset_symbol, amount, direction, tx_signature, from_address, to_address, source)
         VALUES ($1, 'solana', $2, $3, 'outgoing', $4, $5, $6, 'mcp_in_chat')
         ON CONFLICT DO NOTHING`,
        [userId, stockSymbol, pending.usdcAmount.toString(), normalizedTxSig, pending.walletAddress, stockMint]
      );

      const purchaseRes = await pool.query(
        `INSERT INTO stock_purchases
         (user_id, stock_mint, stock_symbol, stock_name, usdc_amount, shares_amount,
          wallet_address, tx_signature, jupiter_request_id, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          userId,
          stockMint,
          stockSymbol,
          stockName,
          pending.usdcAmount.toString(),
          sharesAmountStr,
          pending.walletAddress || null,
          normalizedTxSig,
          pending.jupiterRequestId || null,
          pending.provider === "jupiter" ? "invest_buy" : "sunrise_rfq_buy",
        ]
      );

      if (purchaseRes.rows.length > 0) {
        await pool.query(
          `INSERT INTO stock_holdings_summary (user_id, stock_mint, shares)
           VALUES ($1, $2, GREATEST($3::numeric, 0::numeric))
           ON CONFLICT (user_id, stock_mint)
           DO UPDATE SET
             shares     = GREATEST(stock_holdings_summary.shares + $3::numeric, 0::numeric),
             updated_at = NOW()`,
          [userId, stockMint, sharesDelta]
        );
        recordReferralAction(userId, "BUY_US_STOCK", REFERRAL_POINTS.BUY_US_STOCK).catch(() => {});
      }

      invalidateCache(`/stocks/history/${pending.privyUserId}`);
      invalidateCache(`/stock-history/${pending.privyUserId}`);
      invalidateCache(`/stocks/holdings/${pending.privyUserId}`);
      invalidateCache(`/stock-holdings/${pending.privyUserId}`);
      invalidateCache(`/transactions/${pending.privyUserId}`);
    } else if (pending.type === "stock_sell") {
      const stockConfig = pending.stockMint ? findStockToken(pending.stockMint) : (pending.stockSymbol ? findStockToken(pending.stockSymbol) : undefined);
      const stockMint = pending.stockMint || stockConfig?.mint;
      if (!stockMint) {
        throw new Error("Cannot record stock_sell transaction: stockMint is missing.");
      }
      if (!pending.sharesAmount || !isFinite(pending.sharesAmount) || pending.sharesAmount <= 0) {
        throw new Error("Cannot record stock_sell transaction: sharesAmount is missing.");
      }
      const stockName = pending.stockName || stockConfig?.name || pending.stockSymbol || "Tokenized US Stock";
      const stockSymbol = pending.stockSymbol || stockConfig?.symbol || "STOCK";
      const usdcReceivedStr = pending.outAmountRaw
        ? (Number(pending.outAmountRaw) / 1_000_000).toString()
        : (pending.usdcAmount ? pending.usdcAmount.toString() : "0");
      const sharesAmountStr = pending.sharesAmount.toString();
      const sharesDelta = -parseFloat(sharesAmountStr);

      await pool.query(
        `INSERT INTO transactions (user_id, chain_type, asset_symbol, amount, direction, tx_signature, from_address, to_address, source)
         VALUES ($1, 'solana', $2, $3, 'outgoing', $4, $5, $6, 'mcp_in_chat')
         ON CONFLICT DO NOTHING`,
        [userId, stockSymbol, sharesAmountStr, normalizedTxSig, pending.walletAddress, "USDC"]
      );

      const saleRes = await pool.query(
        `INSERT INTO stock_sales
         (user_id, stock_mint, stock_symbol, stock_name, usdc_amount, shares_amount,
          wallet_address, tx_signature, jupiter_request_id, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          userId,
          stockMint,
          stockSymbol,
          stockName,
          usdcReceivedStr,
          sharesAmountStr,
          pending.walletAddress || null,
          normalizedTxSig,
          pending.jupiterRequestId || null,
          pending.provider === "jupiter" ? "invest_sell" : "sunrise_rfq_sell",
        ]
      );

      if (saleRes.rows.length > 0) {
        await pool.query(
          `INSERT INTO stock_holdings_summary (user_id, stock_mint, shares)
           VALUES ($1, $2, GREATEST($3::numeric, 0::numeric))
           ON CONFLICT (user_id, stock_mint)
           DO UPDATE SET
             shares     = GREATEST(stock_holdings_summary.shares + $3::numeric, 0::numeric),
             updated_at = NOW()`,
          [userId, stockMint, sharesDelta]
        );
      }

      invalidateCache(`/stocks/history/${pending.privyUserId}`);
      invalidateCache(`/stock-history/${pending.privyUserId}`);
      invalidateCache(`/stocks/holdings/${pending.privyUserId}`);
      invalidateCache(`/stock-holdings/${pending.privyUserId}`);
      invalidateCache(`/transactions/${pending.privyUserId}`);
    } else if (pending.type === "offramp") {
      await pool.query(
        `INSERT INTO transactions (user_id, chain_type, asset_symbol, amount, direction, tx_signature, from_address, to_address, source)
         VALUES ($1, 'solana', 'USDC', $2, 'outgoing', $3, $4, $5, 'mcp_offramp')
         ON CONFLICT DO NOTHING`,
        [userId, pending.usdcAmount.toString(), normalizedTxSig, pending.walletAddress, pending.recipientAddress || 'paj_ramp_deposit']
      );
      invalidateCache(`/transactions/${pending.privyUserId}`);

      if (pending.offrampOrderId) {
        await pool.query(
          `INSERT INTO paj_offramp_orders (id, privy_user_id, amount_usdc, status, updated_at)
           VALUES ($1, $2, $3, 'PENDING', NOW())
           ON CONFLICT (id) DO UPDATE
             SET privy_user_id = COALESCE(paj_offramp_orders.privy_user_id, EXCLUDED.privy_user_id),
                 status        = EXCLUDED.status,
                 updated_at    = NOW()
           WHERE paj_offramp_orders.status NOT IN ('COMPLETED', 'FAILED')`,
          [pending.offrampOrderId, pending.privyUserId, pending.usdcAmount]
        ).catch((err) => console.warn("[PrivyWallet] Failed to seed paj_offramp_orders:", err));
      }
    }
  } catch (err) {
    console.error("[PrivyWallet] DB record error:", err);
  }
}

export interface SunriseStockOrderParams {
  stockMint?: string;
  stockSymbol?: string;
  stockDecimals?: number;
  usdcAmount?: number;
  sharesAmount?: number;
}

export interface SunriseStockOrderResult {
  success: boolean;
  signature?: string;
  amountOut?: number;
  outAmountRaw?: string;
  quoteId?: string;
  error?: string;
}

/**
 * Executes a tokenized US stock/ETF buy or sell order via Sunrise Equities RFQ:
 * 1. Resolves mint & decimals from params or live Sunrise catalog.
 * 2. Checks gas sponsorship eligibility.
 * 3. Fetches Sunrise quote (with optional server-side sponsor partial signature).
 * 4. Signs the transaction via Privy Wallet RPC (`signViaPrivy`).
 * 5. Submits and polls `executeSunriseQuote` until filled or settled.
 */
export async function executeSunriseStockOrder(
  walletId: string,
  userWalletAddress: string,
  params: SunriseStockOrderParams,
  isBuy: boolean,
  idempotencyKey: string,
  privyUserId: string,
  onBeforeBroadcast?: () => Promise<void>
): Promise<SunriseStockOrderResult> {
  let stockMint = params.stockMint?.trim() || "";
  let stockDecimals = params.stockDecimals;
  let estimatedUsd = typeof params.usdcAmount === "number" && Number.isFinite(params.usdcAmount) ? params.usdcAmount : 0;

  if (!stockMint || stockDecimals == null || (!isBuy && estimatedUsd <= 0)) {
    const stocks = await listSunriseStocks().catch(() => []);
    const matched = stockMint
      ? stocks.find((s) => s.address === stockMint)
      : params.stockSymbol
        ? stocks.find((s) => s.symbol.toUpperCase() === params.stockSymbol!.trim().toUpperCase())
        : undefined;
    if (matched) {
      if (!stockMint) stockMint = matched.address;
      if (stockDecimals == null) stockDecimals = matched.decimals;
      if (!isBuy && estimatedUsd <= 0 && matched.usdPrice && params.sharesAmount) {
        estimatedUsd = matched.usdPrice * params.sharesAmount;
      }
    }
  }

  if (!stockMint) {
    return { success: false, error: "Stock mint address is missing from order parameters." };
  }

  const resolvedDecimals = stockDecimals ?? 8;
  const fromToken = isBuy ? USDC_MINT : stockMint;
  const toToken = isBuy ? stockMint : USDC_MINT;
  const outDecimals = isBuy ? resolvedDecimals : USDC_DECIMALS;

  let rawFromAmount: number;
  if (isBuy) {
    if (!params.usdcAmount || !Number.isFinite(params.usdcAmount) || params.usdcAmount <= 0) {
      return { success: false, error: "Invalid USDC amount for stock buy order." };
    }
    rawFromAmount = Math.round(params.usdcAmount * 10 ** USDC_DECIMALS);
  } else {
    if (!params.sharesAmount || !Number.isFinite(params.sharesAmount) || params.sharesAmount <= 0) {
      return { success: false, error: "Invalid shares amount for stock sell order." };
    }
    rawFromAmount = Math.round(params.sharesAmount * 10 ** resolvedDecimals);
  }

  if (rawFromAmount <= 0) {
    return { success: false, error: "Order amount is too small to execute." };
  }

  const fromAmount = String(rawFromAmount);
  const gasSponsor = await checkGasSponsorship(privyUserId, estimatedUsd);
  const sponsorGas = gasSponsor.sponsored;

  let quoteResp: Awaited<ReturnType<typeof getSunriseQuote>>;
  try {
    quoteResp = await getSunriseQuote({
      fromToken,
      toToken,
      fromAmount,
      fromAddress: userWalletAddress,
      toAddress: userWalletAddress,
      sponsorGas,
    });
  } catch (err: any) {
    if (err instanceof SunriseApiError) {
      return { success: false, error: err.message };
    }
    throw err;
  }

  const pickSunriseQuote = (resp: Awaited<ReturnType<typeof getSunriseQuote>>) => {
    if (resp.quote && (resp.quote.transactionToSign || resp.quote.unsignedTransaction)) {
      return {
        quote: resp.quote,
        txToSign: resp.quote.transactionToSign || resp.quote.unsignedTransaction || "",
      };
    }
    const fallbackQuote = resp.quotes.find((q) => Boolean(q.unsignedTransaction));
    if (fallbackQuote?.unsignedTransaction) {
      return {
        quote: fallbackQuote,
        txToSign: fallbackQuote.unsignedTransaction,
      };
    }
    return { quote: null, txToSign: "" };
  };

  // Prefer the selected quote (with transactionToSign if sponsor-signed), or first quote carrying unsignedTransaction
  let { quote: selectedQuote, txToSign } = pickSunriseQuote(quoteResp);

  // Sunrise only partially signs rfq-fill quotes with the sponsor key. If a non-rfq-fill
  // route was selected while sponsorGas was true, its unsignedTransaction still names the
  // sponsor as feePayer without a sponsor signature — requote unsponsored before signing.
  if (sponsorGas && selectedQuote && selectedQuote.routeName !== "rfq-fill") {
    try {
      quoteResp = await getSunriseQuote({
        fromToken,
        toToken,
        fromAmount,
        fromAddress: userWalletAddress,
        toAddress: userWalletAddress,
        sponsorGas: false,
      });
    } catch (err: any) {
      if (err instanceof SunriseApiError) {
        return { success: false, error: err.message };
      }
      throw err;
    }
    ({ quote: selectedQuote, txToSign } = pickSunriseQuote(quoteResp));
  }

  if (!selectedQuote || !txToSign) {
    const rfqUnavailable = quoteResp.unavailableRoutes.find((r) => r.routeName === "rfq-fill")
      ?? quoteResp.unavailableRoutes[0];
    if (rfqUnavailable?.code === "market_closed") {
      return {
        success: false,
        error: "US equity market is currently closed (open Sun 8:00 PM – Fri 8:00 PM ET). Please try again when trading resumes.",
      };
    }
    return {
      success: false,
      error: rfqUnavailable?.message || "No Sunrise trading route is currently available for this stock. Market may be closed or paused.",
    };
  }

  const signedTransaction = await signViaPrivy(walletId, txToSign, idempotencyKey);
  await onBeforeBroadcast?.();

  const execRequest = {
    quoteId: selectedQuote.quoteId,
    routeName: selectedQuote.routeName,
    providerRequestId: selectedQuote.providerRequestId,
    signedTransaction,
  };

  let capturedOpenTx: string | null = null;
  const maxAttempts = 30;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let execRes: Awaited<ReturnType<typeof executeSunriseQuote>> | null = null;
    try {
      execRes = await executeSunriseQuote(execRequest);
    } catch {
      execRes = null;
    }

    if (!execRes || execRes.statusCode >= 500 || execRes.statusCode === 429) {
      if (execRes?.payload?.error?.code === "bad_gateway" && attempt >= 4) {
        return {
          success: false,
          error: execRes.payload.error.message || "Sunrise gateway error while executing order.",
        };
      }
      const retrySec = execRes?.retryAfter ? Number(execRes.retryAfter) : NaN;
      const waitMs = Number.isFinite(retrySec) && retrySec > 0 ? Math.min(retrySec * 1000, 5000) : 2000;
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    if (execRes.statusCode === 403 || execRes.statusCode === 409 || execRes.statusCode === 422) {
      return {
        success: false,
        error: execRes.payload?.error?.message || `Sunrise order could not be executed (${execRes.statusCode}).`,
      };
    }

    if (execRes.statusCode === 410 && capturedOpenTx) {
      const lookup = await getSunriseOrderByTx(capturedOpenTx).catch(() => null);
      const found = lookup?.orders?.[0];
      if (found) {
        const status = String(found.status || "").toUpperCase();
        if (status === "FILLED" || status === "PARTIALLY_FILLED") {
          const sig = found.details?.fillTxHash || found.details?.openTxHash || capturedOpenTx || "";
          const deliveredRaw = found.details?.deliveredAmountRaw ?? selectedQuote.toAmount;
          return {
            success: true,
            signature: sig,
            amountOut: Number(deliveredRaw) / 10 ** outDecimals,
            outAmountRaw: String(deliveredRaw),
            quoteId: selectedQuote.quoteId,
          };
        }
        if (status === "CANCELLED" || status === "REFUNDED" || status === "FAILED" || status === "EXPIRED") {
          return {
            success: false,
            error: `Order ${status.toLowerCase()}. No trade occurred — your funds remain in your wallet.`,
          };
        }
        const pendingSig = found.details?.fillTxHash || found.details?.openTxHash || capturedOpenTx || undefined;
        return {
          success: false,
          ...(pendingSig ? { signature: pendingSig } : {}),
          error: "Order submitted on-chain but still pending settlement. Check your activity tab shortly.",
        };
      }
    }

    if (!execRes.payload?.success || !execRes.payload?.data) {
      return {
        success: false,
        error: execRes.payload?.error?.message || `Sunrise order execution failed (${execRes.statusCode}).`,
      };
    }

    const data = execRes.payload.data;
    const order = Array.isArray(data.orders) ? data.orders[0] : undefined;
    const txFromOrder = order?.details?.openTxHash ?? data.txHash ?? null;
    if (txFromOrder && !capturedOpenTx) {
      capturedOpenTx = txFromOrder;
    }

    if (data.done) {
      if (order) {
        const status = String(order.status || "").toUpperCase();
        if (status === "FILLED" || status === "PARTIALLY_FILLED") {
          const signature = order.details?.fillTxHash || order.details?.openTxHash || data.txHash || "";
          const deliveredRaw = order.details?.deliveredAmountRaw ?? selectedQuote.toAmount;
          return {
            success: true,
            signature,
            amountOut: Number(deliveredRaw) / 10 ** outDecimals,
            outAmountRaw: String(deliveredRaw),
            quoteId: selectedQuote.quoteId,
          };
        }
        if (status === "CANCELLED" || status === "REFUNDED" || status === "FAILED" || status === "EXPIRED") {
          return {
            success: false,
            error: `Order ${status.toLowerCase()}. No trade occurred — your funds remain in your wallet.`,
          };
        }
        const pendingSig = order.details?.fillTxHash || order.details?.openTxHash || data.txHash || capturedOpenTx || undefined;
        return {
          success: false,
          ...(pendingSig ? { signature: pendingSig } : {}),
          error: `Order is ${status ? status.toLowerCase() : "pending"} and not yet filled. Please check your activity tab shortly.`,
        };
      }

      const signature = data.txHash || capturedOpenTx || "";
      return {
        success: true,
        signature,
        amountOut: Number(selectedQuote.toAmount) / 10 ** outDecimals,
        outAmountRaw: String(selectedQuote.toAmount),
        quoteId: selectedQuote.quoteId,
      };
    }

    await new Promise((r) => setTimeout(r, 2000));
  }

  if (capturedOpenTx) {
    return {
      success: false,
      error: "Order submitted on-chain but still pending settlement. Check your activity tab shortly.",
      signature: capturedOpenTx,
    };
  }

  return {
    success: false,
    error: "Timed out waiting for Sunrise order settlement. Please check your order history.",
  };
}

/**
 * Executes a tokenized stock swap (buy/sell) using the exact Jupiter v2 Order and Execute endpoints
 * matching frontend `useTradeDialog.ts` (used for legacy non-Sunrise xStock holdings).
 */
export async function executeJupiterStockOrder(
  pending: PendingTransaction,
  onBeforeBroadcast?: () => Promise<void>
): Promise<{ txSignature: string; outAmountRaw?: string; requestId?: string }> {
  const isBuy = pending.type === "stock_buy";
  const stockConfig = pending.stockMint
    ? findStockToken(pending.stockMint)
    : (pending.stockSymbol ? findStockToken(pending.stockSymbol) : undefined);
  const stockMint = pending.stockMint || stockConfig?.mint;
  if (!stockMint) {
    throw new Error("Stock mint address is missing from pending transaction.");
  }
  const inputMint = isBuy ? USDC_MINT : stockMint;
  const outputMint = isBuy ? stockMint : USDC_MINT;

  let rawAmount: number;
  if (isBuy) {
    rawAmount = Math.round(pending.usdcAmount * 1_000_000);
  } else {
    if (!pending.sharesAmount || !isFinite(pending.sharesAmount) || pending.sharesAmount <= 0) {
      throw new Error("Shares amount is missing or invalid for stock sell order.");
    }
    const decimals = getStockDecimals(stockMint);
    rawAmount = Math.round(pending.sharesAmount * (10 ** decimals));
  }

  const apiKey = (process.env.JUP_API_KEY || process.env.VITE_JUP_API_KEY || "").trim();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers["x-api-key"] = apiKey;
  }

  // 1. Order endpoint (exact frontend match)
  const base = "https://api.jup.ag/swap/v2/order";
  const params = new URLSearchParams({
    inputMint,
    outputMint,
    amount: String(rawAmount),
    taker: pending.walletAddress,
    referralAccount: "5VAt8EHw6jQuSC3X2ezTZDmF9pfLrLnoZLbVwMP7B8Ga",
    referralFee: "100",
  });
  const url = `${base}?${params.toString()}`;

  const res = await fetch(url, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(15_000),
  });

  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    const apiMsg = data?.error ?? data?.message ?? data?.errorMessage ?? data?.detail ?? `Jupiter API error ${res.status}`;
    const errString = typeof apiMsg === "object" ? (apiMsg?.message || JSON.stringify(apiMsg)) : String(apiMsg);
    throw new Error(errString);
  }

  if (data?.errorMessage || (data?.error && typeof data.error === "string")) {
    throw new Error(data.errorMessage || data.error);
  }

  const unsignedTx = data?.transaction as string | undefined;
  const requestId = data?.requestId as string | undefined;
  const lastValidBlockHeight = data?.lastValidBlockHeight != null ? String(data.lastValidBlockHeight) : null;
  const outAmountRaw = data?.outAmount as string | undefined;

  if (!unsignedTx || !requestId) {
    throw new Error(data?.errorMessage || "Incomplete quote response from Jupiter. Token may not be tradeable via this route.");
  }

  // 2. Sign transaction with user's Privy wallet (server-side signing)
  const signedBase64 = await signViaPrivy(pending.walletId, unsignedTx, pending.id);

  // Mark executed right before broadcast
  await onBeforeBroadcast?.();

  // 3. Execute order on Jupiter (exact frontend match)
  const execRes = await fetch("https://api.jup.ag/swap/v2/execute", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify({
      signedTransaction: signedBase64,
      requestId,
      lastValidBlockHeight: lastValidBlockHeight != null ? String(lastValidBlockHeight) : undefined,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!execRes.ok) {
    const execErr = await execRes.json().catch(() => null);
    const msg = execErr?.error ?? execErr?.message ?? execErr?.errorMessage ?? `Failed to execute stock order: ${execRes.status}`;
    const errString = typeof msg === "object" ? (msg?.message || JSON.stringify(msg)) : String(msg);
    throw new Error(errString);
  }

  const execData: any = await execRes.json().catch(() => null);
  const signature = execData?.signature ?? execData?.txid ?? "";

  if (!signature) {
    throw new Error("Jupiter did not return a transaction signature.");
  }

  return {
    txSignature: signature,
    outAmountRaw,
    requestId,
  };
}

// ── UUID Generator ─────────────────────────────────────────────────────────────
export function generateTransactionId(): string {
  return crypto.randomUUID();
}

let isAutoClaimRunning = false;

/**
 * Queries and claims all pending withdrawals whose cooldown has elapsed.
 */
async function processReadyWithdrawals(): Promise<{ processedCount: number; successCount: number }> {
  const query = `
    SELECT pw.id, pw.privy_user_id, pw.owner, pw.withdrawal_id, pw.mint_address, pw.native_amount,
           pw.created_timestamp, pw.cooldown_seconds
      FROM pending_withdrawals pw
     WHERE pw.completed = FALSE
       AND (EXTRACT(EPOCH FROM NOW()) >= (pw.created_timestamp + pw.cooldown_seconds))
     ORDER BY pw.created_timestamp ASC
     LIMIT 20
  `;

  const { rows } = await pool.query(query);
  if (!rows || rows.length === 0) {
    return { processedCount: 0, successCount: 0 };
  }

  console.log(`[AutoClaimWorker] Found ${rows.length} pending withdrawals ready for auto-claim.`);
  let successCount = 0;

  for (const row of rows) {
    try {
      const wallet = await lookupUserWallet(row.privy_user_id);
      if (!wallet || !wallet.walletId) {
        console.warn(`[AutoClaimWorker] No Privy wallet found for user ${row.privy_user_id}`);
        continue;
      }

      if (row.withdrawal_id === null || row.withdrawal_id === undefined) {
        console.warn(`[AutoClaimWorker] Missing withdrawal_id for row ${row.id}`);
        continue;
      }

      const amountUsdc = Number(row.native_amount) / 1_000_000 || 0;
      const ownerAddress = row.owner || wallet.walletAddress;
      const backendUrl = process.env.BACKEND_URL || process.env.APP_URL || "http://localhost:3001";
      const gasSponsor = await checkGasSponsorship(row.privy_user_id, amountUsdc, backendUrl);
      const feePayerAddress = gasSponsor.sponsored ? gasSponsor.feePayerAddress : undefined;

      const base64Tx = await buildCompleteRegularWithdrawalTx(
        ownerAddress,
        row.withdrawal_id,
        feePayerAddress
      );

      // Sign & Broadcast via Privy (co-sign with fee payer when gas-sponsored)
      const idempotencyKey = `autoclaim_${row.withdrawal_id}`;
      const txSignature = feePayerAddress
        ? await coSignWithFeePayerAndBroadcast(await signViaPrivy(wallet.walletId, base64Tx, idempotencyKey))
        : await signAndSendViaPrivy(wallet.walletId, base64Tx, idempotencyKey);

      // Mark as completed
      await pool.query(
        `UPDATE pending_withdrawals SET completed = TRUE, completed_at = NOW() WHERE id = $1`,
        [row.id]
      );

      // Record in transactions log
      const userId = await resolveUserId(row.privy_user_id);
      if (userId) {
        await pool.query(
          `INSERT INTO transactions (user_id, chain_type, asset_symbol, amount, direction, tx_signature, from_address, to_address, source)
           VALUES ($1, 'solana', 'USDC', $2, 'incoming', $3, 'lulo_vault_regular', $4, 'auto_claim_background')
           ON CONFLICT DO NOTHING`,
          [userId, amountUsdc.toString(), txSignature, wallet.walletAddress]
        );
      }

      invalidateCache(`/transactions/${row.privy_user_id}`);

      void sendNotification({
        privyUserId: row.privy_user_id,
        type: "withdrawal_claimed",
        title: `Savings withdrawal claimed (+$${amountUsdc.toFixed(2)} USDC)`,
        body: "Your Protected Savings cooldown finished and your USDC has been automatically claimed to your wallet.",
        actionUrl: "/save/protected",
        metadata: { withdrawalId: row.withdrawal_id, amountUsdc, txSignature },
        dedupeKey: `withdrawal_claimed:${row.privy_user_id}:${row.withdrawal_id}`,
      });

      console.log(`[AutoClaimWorker] Successfully auto-claimed withdrawal #${row.withdrawal_id} for user ${row.privy_user_id}: ${txSignature}`);
      successCount++;
    } catch (claimErr) {
      console.error(`[AutoClaimWorker] Failed to auto-claim withdrawal #${row.withdrawal_id}:`, claimErr);
    }
  }

  return { processedCount: rows.length, successCount };
}

/**
 * Scans pending_withdrawals for records whose 24-hour cooldown has elapsed,
 * and automatically signs & broadcasts the final claim transaction via Privy.
 * Guarded by both an in-process overlap flag and a Postgres session advisory lock
 * so overlapping ticks or multiple replicas never double-claim a withdrawal.
 */
export async function processAutomatedBackgroundWithdrawalClaims(): Promise<{ processedCount: number; successCount: number }> {
  if (isAutoClaimRunning) {
    console.log("[AutoClaimWorker] Previous run still in progress, skipping tick.");
    return { processedCount: 0, successCount: 0 };
  }

  isAutoClaimRunning = true;
  let lockClient: import("@neondatabase/serverless").PoolClient | null = null;
  let lockAcquired = false;

  try {
    lockClient = await pool.connect();
    const lockRes = await lockClient.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(748291) AS locked"
    );
    lockAcquired = Boolean(lockRes.rows[0]?.locked);

    if (!lockAcquired) {
      console.log("[AutoClaimWorker] Advisory lock held by another instance, skipping tick.");
      return { processedCount: 0, successCount: 0 };
    }

    return await processReadyWithdrawals();
  } catch (err) {
    console.error("[AutoClaimWorker] Error in background auto-claim worker:", err);
    return { processedCount: 0, successCount: 0 };
  } finally {
    if (lockClient) {
      if (lockAcquired) {
        try {
          await lockClient.query("SELECT pg_advisory_unlock(748291)");
        } catch (unlockErr) {
          console.error("[AutoClaimWorker] Failed to release advisory lock:", unlockErr);
        }
      }
      lockClient.release();
    }
    isAutoClaimRunning = false;
  }
}
