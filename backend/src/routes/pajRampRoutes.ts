import { Router, type Request, type Response } from "express";
import {
  initializeSDK,
  Environment,
  initiate,
  verify,
  getRateByType,
  RateType,
  getBanks,
  resolveBankAccount,
  addBankAccount,
  getBankAccounts,
  createOnrampOrder,
  createOfframpOrder,
  getAllTransactions,
  submitKyc,
  Currency,
  Chain,
  IdType,
  Country,
} from "paj_ramp";
import { cacheResponse } from "../lib/responseCache.js";
import { requirePrivyAuth } from "../middleware/privyAuth.js";
import { calculatePlatformFee } from "../config/feeConfig.js";
import { pool } from "../db.js";
import { resolveUserId } from "../lib/dbHelpers.js";
import { encryptKycId, hashKycId } from "../lib/kycCrypto.js";
import { sendNotification } from "../services/notificationService.js";

const router = Router();

let pajSdkInitialized = false;

function ensurePajSdkInitialized(): void {
  if (pajSdkInitialized) return;
  const isPajProd = process.env.PAJ_ENV === "production";
  try {
    initializeSDK(isPajProd ? Environment.Production : Environment.Staging);
    pajSdkInitialized = true;
  } catch (err) {
    console.error("[PAJ Ramp] Failed to initialize PAJ SDK:", err);
  }
}

router.use((_req, _res, next) => {
  ensurePajSdkInitialized();
  next();
});

function getBusinessApiKey(): string {
  return (
    process.env.PAJ_BUSINESS_API_KEY ||
    process.env.BUSINESS_API_KEY ||
    process.env.VITE_BUSINESS_API_KEY ||
    ""
  ).trim();
}

function getBackendPublicOrigin(req: Request): string | null {
  const configured = (process.env.BACKEND_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "").trim();
  if (configured && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(configured)) {
    return configured.replace(/\/$/, "");
  }
  if (process.env.NODE_ENV === "production") {
    return null;
  }
  const host = req.get("host") || "";
  // PAJ Ramp validates webhookURL with a strict public URL validator and rejects http://localhost
  if (!host || /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    return "https://defi-corre.onrender.com";
  }
  const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "https";
  return `${proto}://${host}`;
}

function getPajWebhookUrl(req: Request): string | null {
  const origin = getBackendPublicOrigin(req);
  if (!origin) return null;
  const secret = (process.env.PAJ_WEBHOOK_SECRET || "").trim();
  const base = `${origin}/webhook/paj-ramp`;
  return secret ? `${base}?secret=${encodeURIComponent(secret)}` : base;
}

async function resolveUserPajToken(req: Request): Promise<string | null> {
  const headerToken = (req.headers["x-paj-token"] as string | undefined)?.trim();
  if (headerToken) return headerToken;

  if (req.privyUserId) {
    try {
      const result = await pool.query(
        `SELECT session_token, expires_at FROM paj_user_sessions WHERE privy_user_id = $1 AND (is_active = true OR is_active IS NULL)`,
        [req.privyUserId],
      );
      const row = result.rows[0];
      if (row?.session_token) {
        if (!row.expires_at || new Date(row.expires_at).getTime() > Date.now()) {
          return row.session_token as string;
        }
      }
    } catch {
      // Fallback below
    }
  }
  return null;
}

// Public rate lookup (cached 30s)
router.get("/rate/:type", cacheResponse(30_000), async (req: Request, res: Response) => {
  const rawType = req.params.type.toLowerCase();
  const rateType =
    rawType === "onramp" || rawType === "on_ramp"
      ? RateType.onRamp
      : rawType === "offramp" || rawType === "off_ramp"
        ? RateType.offRamp
        : null;

  if (!rateType) {
    res.status(400).json({ error: "type must be onRamp or offRamp" });
    return;
  }

  try {
    const data = await getRateByType(rateType);
    res.json(data);
  } catch (err: any) {
    res.status(502).json({ error: err?.message || "Failed to fetch PAJ rate" });
  }
});

// Initiate PAJ OTP session (server holds business API key)
router.post("/initiate", requirePrivyAuth, async (req: Request, res: Response) => {
  const businessKey = getBusinessApiKey();
  if (!businessKey) {
    res.status(503).json({ error: "PAJ business API key is not configured on the server." });
    return;
  }
  const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
  if (!email) {
    res.status(400).json({ error: "email is required" });
    return;
  }

  try {
    const result = await initiate(email, businessKey);
    res.json(result);
  } catch (err: any) {
    res.status(502).json({ error: err?.message || "Failed to initiate PAJ session" });
  }
});

// Verify PAJ OTP and return session token
router.post("/verify", requirePrivyAuth, async (req: Request, res: Response) => {
  const businessKey = getBusinessApiKey();
  if (!businessKey) {
    res.status(503).json({ error: "PAJ business API key is not configured on the server." });
    return;
  }
  const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
  const otp = typeof req.body?.otp === "string" ? req.body.otp.trim() : "";
  const device = req.body?.device;
  if (!email || !otp || !device) {
    res.status(400).json({ error: "email, otp, and device are required" });
    return;
  }

  try {
    const verified = await verify(email, otp, device, businessKey);
    if (req.privyUserId && verified?.token) {
      const rawActive = verified.isActive as unknown;
      const isActiveBool =
        typeof rawActive === "boolean"
          ? rawActive
          : rawActive == null
            ? true
            : !["false", "0", "inactive"].includes(String(rawActive).trim().toLowerCase());
      const parsedExpiresAt =
        verified.expiresAt && !Number.isNaN(Date.parse(verified.expiresAt))
          ? new Date(verified.expiresAt).toISOString()
          : null;
      await pool.query(
        `INSERT INTO paj_user_sessions (
           privy_user_id, email, session_token, expires_at, is_active,
           otp, otp_pending, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, NULL, FALSE, NOW(), NOW())
         ON CONFLICT (privy_user_id) DO UPDATE SET
           email         = COALESCE(EXCLUDED.email, paj_user_sessions.email),
           session_token = EXCLUDED.session_token,
           expires_at    = COALESCE(EXCLUDED.expires_at, paj_user_sessions.expires_at),
           is_active     = EXCLUDED.is_active,
           otp           = NULL,
           otp_pending   = FALSE,
           updated_at    = NOW()`,
        [req.privyUserId, verified.recipient || email, verified.token, parsedExpiresAt, isActiveBool],
      );
    }
    res.json(verified);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Failed to verify OTP" });
  }
});

router.get("/banks", requirePrivyAuth, async (req: Request, res: Response) => {
  const token = await resolveUserPajToken(req);
  if (!token) {
    res.status(401).json({ error: "PAJ session token required" });
    return;
  }
  try {
    const banks = await getBanks(token);
    res.json(banks);
  } catch (err: any) {
    res.status(502).json({ error: err?.message || "Failed to fetch banks" });
  }
});

router.post("/resolve-account", requirePrivyAuth, async (req: Request, res: Response) => {
  const token = await resolveUserPajToken(req);
  if (!token) {
    res.status(401).json({ error: "PAJ session token required" });
    return;
  }
  const { bankId, accountNumber } = req.body ?? {};
  if (!bankId || !accountNumber) {
    res.status(400).json({ error: "bankId and accountNumber are required" });
    return;
  }
  try {
    const resolved = await resolveBankAccount(token, String(bankId), String(accountNumber));
    res.json(resolved);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Failed to resolve bank account" });
  }
});

router.get("/bank-accounts", requirePrivyAuth, async (req: Request, res: Response) => {
  const token = await resolveUserPajToken(req);
  if (!token) {
    res.status(401).json({ error: "PAJ session token required" });
    return;
  }
  try {
    const accounts = await getBankAccounts(token);
    res.json(accounts);
  } catch (err: any) {
    res.status(502).json({ error: err?.message || "Failed to fetch bank accounts" });
  }
});

router.post("/bank-accounts", requirePrivyAuth, async (req: Request, res: Response) => {
  const token = await resolveUserPajToken(req);
  if (!token) {
    res.status(401).json({ error: "PAJ session token required" });
    return;
  }
  const { bankId, accountNumber } = req.body ?? {};
  if (!bankId || !accountNumber) {
    res.status(400).json({ error: "bankId and accountNumber are required" });
    return;
  }
  try {
    const added = await addBankAccount(token, String(bankId), String(accountNumber));
    res.json(added);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Failed to add bank account" });
  }
});

const VALID_ID_TYPES = new Set<string>(Object.values(IdType));
const VALID_COUNTRIES = new Set<string>(Object.values(Country));

function extractPajErrorMessage(err: any, fallback: string): string {
  if (typeof err === "string" && err.trim()) return err.trim();
  // NestJS (api.paj.cash) returns { message: "...actual reason...", error: "Bad Request", statusCode: 400 }
  // Always prefer `message` over generic HTTP reason phrase `error`.
  const raw =
    err?.response?.data?.message ??
    err?.message ??
    err?.response?.data?.error ??
    err?.error ??
    fallback;
  if (Array.isArray(raw)) return raw.join(", ");
  return typeof raw === "string" && raw.trim() ? raw.trim() : fallback;
}

function extractPajErrorStatus(err: any): number | null {
  const code = err?.statusCode ?? err?.status ?? err?.response?.status;
  return typeof code === "number" && Number.isInteger(code) ? code : null;
}

function isPajKycRequiredError(message: string): boolean {
  return /\b(kyc|bvn|nin|government\s*id|gov\s*id|identity\s*verif|verify\s*your\s*(identity|government\s*id|id)|id\s*verif|tier\s*limit)/i.test(
    message,
  );
}

router.get("/kyc/status", requirePrivyAuth, async (req: Request, res: Response) => {
  if (!req.privyUserId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  try {
    const [kycRes, sessionRes] = await Promise.all([
      pool.query<{
        id_type: string;
        country: string;
        id_last4: string;
        status: string;
        verified_at: string;
      }>(
        `SELECT id_type, country, id_last4, status, verified_at
           FROM user_kyc
          WHERE privy_user_id = $1
          LIMIT 1`,
        [req.privyUserId],
      ),
      pool.query<{ kyc_verified: boolean }>(
        `SELECT kyc_verified FROM paj_user_sessions WHERE privy_user_id = $1`,
        [req.privyUserId],
      ),
    ]);

    const kycRow = kycRes.rows[0];
    const verified =
      kycRow?.status === "VERIFIED" || Boolean(sessionRes.rows[0]?.kyc_verified);

    // Never return raw or encrypted government ID numbers to the frontend — only masked last 4 digits.
    res.json({
      kycVerified: verified,
      idType: kycRow?.id_type ?? null,
      country: kycRow?.country ?? null,
      idLast4: kycRow?.id_last4 ?? null,
      verifiedAt: kycRow?.verified_at ?? null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Failed to check KYC status" });
  }
});

// Submit government-ID KYC (BVN/NIN) to PAJ Ramp and persist AES-256-GCM encrypted record in `user_kyc`.
// Never logs raw ID numbers and never returns them in API responses.
router.post("/kyc", requirePrivyAuth, async (req: Request, res: Response) => {
  const token = await resolveUserPajToken(req);
  if (!token) {
    res.status(401).json({ error: "PAJ session token required" });
    return;
  }

  const rawIdNumber = typeof req.body?.idNumber === "string" ? req.body.idNumber.trim() : "";
  const rawIdType = typeof req.body?.idType === "string" ? req.body.idType.trim().toUpperCase() : "";
  const rawCountry = typeof req.body?.country === "string" ? req.body.country.trim().toUpperCase() : "NG";

  if (!VALID_ID_TYPES.has(rawIdType)) {
    res.status(400).json({ error: "idType must be BVN or NIN" });
    return;
  }
  if (!VALID_COUNTRIES.has(rawCountry)) {
    res.status(400).json({ error: "Unsupported country code" });
    return;
  }
  if (rawCountry === "NG" && !/^\d{11}$/.test(rawIdNumber)) {
    res.status(400).json({ error: `${rawIdType} must be exactly 11 digits` });
    return;
  }
  if (!/^[A-Za-z0-9-]{6,24}$/.test(rawIdNumber)) {
    res.status(400).json({ error: "Please enter a valid government ID number" });
    return;
  }

  let idNumberEnc: string;
  let idNumberHash: string;
  try {
    idNumberEnc = encryptKycId(rawIdNumber);
    idNumberHash = hashKycId(rawCountry, rawIdType, rawIdNumber);
  } catch (cryptoErr: any) {
    console.error("[PAJ Ramp] KYC encryption/hashing unavailable:", cryptoErr?.message ?? cryptoErr);
    res.status(503).json({ error: "Identity verification service is temporarily unavailable." });
    return;
  }

  let result: Awaited<ReturnType<typeof submitKyc>>;
  try {
    result = await submitKyc(
      token,
      rawIdNumber,
      rawIdType as IdType,
      rawCountry as Country,
    );
  } catch (err: any) {
    const message = extractPajErrorMessage(err, "Failed to verify identity with PAJ Ramp");
    const upstreamStatus = extractPajErrorStatus(err);
    const status =
      upstreamStatus && upstreamStatus >= 400 && upstreamStatus < 500
        ? upstreamStatus
        : 400;
    res.status(status).json({ error: message });
    return;
  }

  const idLast4 = rawIdNumber.slice(-4);

  if (req.privyUserId) {
    const userId = await resolveUserId(req.privyUserId).catch(() => null);

    try {
      await pool.query(
        `INSERT INTO user_kyc
           (user_id, privy_user_id, id_type, country, id_number_enc, id_number_hash, id_last4, provider, status, verified_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'paj_ramp', 'VERIFIED', NOW(), NOW())
         ON CONFLICT (privy_user_id) DO UPDATE SET
           user_id        = COALESCE(user_kyc.user_id, EXCLUDED.user_id),
           id_type        = EXCLUDED.id_type,
           country        = EXCLUDED.country,
           id_number_enc  = EXCLUDED.id_number_enc,
           id_number_hash = EXCLUDED.id_number_hash,
           id_last4       = EXCLUDED.id_last4,
           status         = 'VERIFIED',
           verified_at    = NOW(),
           updated_at     = NOW()`,
        [userId, req.privyUserId, rawIdType, rawCountry, idNumberEnc, idNumberHash, idLast4],
      );
    } catch (dbErr: any) {
      if (dbErr?.code === "23505") {
        res.status(409).json({ error: "This government ID is already linked to another account." });
        return;
      }
      console.error("[PAJ Ramp] Failed to persist encrypted user_kyc record:", dbErr?.message ?? dbErr);
      res.status(500).json({ error: "Failed to save identity verification record." });
      return;
    }

    await pool
      .query(
        `INSERT INTO paj_user_sessions (privy_user_id, kyc_verified, updated_at)
         VALUES ($1, TRUE, NOW())
         ON CONFLICT (privy_user_id) DO UPDATE
           SET kyc_verified = TRUE, updated_at = NOW()`,
        [req.privyUserId],
      )
      .catch((dbErr) => {
        console.error("[PAJ Ramp] Failed to persist KYC verification status:", dbErr?.message ?? dbErr);
      });

    void sendNotification({
      privyUserId: req.privyUserId,
      type: "kyc_verified",
      title: "PAJ Ramp identity verified",
      body: "Your one-time identity check succeeded. Naira deposits and bank payouts are unlocked.",
      actionUrl: "/send/bank/africa",
      dedupeKey: `paj_kyc_verified:${req.privyUserId}`,
      emailFallback: false,
    });
  }

  res.json({
    message: result?.message || "KYC submitted successfully",
    kycVerified: true,
    idType: rawIdType,
    country: rawCountry,
    idLast4,
  });
});

// Server-computed fee onramp order
router.post("/onramp-order", requirePrivyAuth, async (req: Request, res: Response) => {
  const token = await resolveUserPajToken(req);
  if (!token) {
    res.status(401).json({ error: "PAJ session token required" });
    return;
  }
  const { fiatAmount, recipient, mint, chain } = req.body ?? {};
  const numericFiat = Number(fiatAmount);
  if (!Number.isFinite(numericFiat) || numericFiat <= 0 || !recipient || !mint) {
    res.status(400).json({ error: "Valid fiatAmount, recipient, and mint are required" });
    return;
  }

  const webhookURL = getPajWebhookUrl(req);
  if (!webhookURL) {
    res.status(503).json({ error: "Server public webhook URL is not configured." });
    return;
  }

  try {
    const rateData = await getRateByType(RateType.onRamp);
    const baseRate = Number(rateData?.rate);
    if (!Number.isFinite(baseRate) || baseRate <= 0) {
      res.status(502).json({ error: "Unable to determine live on-ramp rate" });
      return;
    }

    const estimatedUsdc = numericFiat / baseRate;
    const serverFeeUsdc = calculatePlatformFee(estimatedUsdc);
    const pajChain = (
      typeof chain === "string" && chain.toUpperCase() === "ARC" ? "ARC" : Chain.SOLANA
    ) as Chain;

    const order = await createOnrampOrder(
      {
        fiatAmount: numericFiat,
        currency: Currency.NGN,
        recipient: String(recipient),
        mint: String(mint),
        chain: pajChain,
        webhookURL,
        fee: serverFeeUsdc,
      },
      token,
    );

    const orderAny = order as Record<string, any> | null;
    if (orderAny?.id && req.privyUserId) {
      try {
        await pool.query(
          `INSERT INTO paj_onramp_orders
             (id, privy_user_id, account_number, account_name, bank, currency, amount_usdc, amount_fiat,
              mint, recipient, chain, rate, fee, status, raw_payload, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'INIT', $14, NOW())
           ON CONFLICT (id) DO UPDATE SET
             privy_user_id = COALESCE(paj_onramp_orders.privy_user_id, EXCLUDED.privy_user_id),
             updated_at    = NOW()`,
          [
            String(orderAny.id),
            req.privyUserId,
            String(orderAny.accountNumber ?? ""),
            String(orderAny.accountName ?? ""),
            String(orderAny.bank ?? ""),
            String(orderAny.currency ?? Currency.NGN),
            Number.isFinite(Number(orderAny.amount)) ? Number(orderAny.amount) : estimatedUsdc,
            Number.isFinite(Number(orderAny.fiatAmount)) ? Number(orderAny.fiatAmount) : numericFiat,
            String(mint),
            String(recipient),
            String(pajChain),
            Number.isFinite(Number(orderAny.rate)) ? Number(orderAny.rate) : baseRate,
            serverFeeUsdc,
            orderAny,
          ],
        );
      } catch (dbErr) {
        console.warn("[PAJ Ramp] Failed to pre-insert onramp order:", dbErr);
      }
    }

    res.json({ ...order, serverFeeUsdc });
  } catch (err: any) {
    console.error("[PAJ Ramp] onramp-order failed:", err);
    const message = extractPajErrorMessage(err, "Failed to create on-ramp order");
    const kycRequired = isPajKycRequiredError(message);
    const upstreamStatus = extractPajErrorStatus(err);
    const status = kycRequired
      ? 403
      : upstreamStatus && upstreamStatus >= 400 && upstreamStatus < 500
        ? upstreamStatus
        : 502;
    res.status(status).json({ error: message, ...(kycRequired ? { kycRequired: true } : {}) });
  }
});

// Server-computed fee offramp order
router.post("/offramp-order", requirePrivyAuth, async (req: Request, res: Response) => {
  const token = await resolveUserPajToken(req);
  if (!token) {
    res.status(401).json({ error: "PAJ session token required" });
    return;
  }
  const { amount, bank, accountNumber, mint, chain } = req.body ?? {};
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !bank || !accountNumber || !mint) {
    res.status(400).json({ error: "Valid amount, bank, accountNumber, and mint are required" });
    return;
  }

  const webhookURL = getPajWebhookUrl(req);
  if (!webhookURL) {
    res.status(503).json({ error: "Server public webhook URL is not configured." });
    return;
  }

  try {
    const serverFeeUsdc = calculatePlatformFee(numericAmount);
    const pajChain = (
      typeof chain === "string" && chain.toUpperCase() === "ARC" ? "ARC" : Chain.SOLANA
    ) as Chain;

    const order = await createOfframpOrder(
      {
        bank: String(bank),
        accountNumber: String(accountNumber),
        currency: Currency.NGN,
        amount: numericAmount,
        mint: String(mint),
        chain: pajChain,
        webhookURL,
        fee: serverFeeUsdc,
      },
      token,
    );

    const orderAny = order as Record<string, any> | null;
    if (orderAny?.id && req.privyUserId) {
      try {
        await pool.query(
          `INSERT INTO paj_offramp_orders
             (id, privy_user_id, account_number, bank, currency, amount_usdc, amount_fiat,
              rate, fee, status, raw_payload, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'INIT', $10, NOW())
           ON CONFLICT (id) DO UPDATE SET
             privy_user_id = COALESCE(paj_offramp_orders.privy_user_id, EXCLUDED.privy_user_id),
             updated_at    = NOW()`,
          [
            String(orderAny.id),
            req.privyUserId,
            String(accountNumber),
            String(bank),
            String(orderAny.currency ?? Currency.NGN),
            numericAmount,
            Number.isFinite(Number(orderAny.fiatAmount)) ? Number(orderAny.fiatAmount) : null,
            Number.isFinite(Number(orderAny.rate)) ? Number(orderAny.rate) : null,
            serverFeeUsdc,
            orderAny,
          ],
        );
      } catch (dbErr) {
        console.warn("[PAJ Ramp] Failed to pre-insert offramp order:", dbErr);
      }
    }

    res.json({ ...order, serverFeeUsdc });
  } catch (err: any) {
    console.error("[PAJ Ramp] offramp-order failed:", err);
    const message = extractPajErrorMessage(err, "Failed to create off-ramp order");
    const kycRequired = isPajKycRequiredError(message);
    const upstreamStatus = extractPajErrorStatus(err);
    const status = kycRequired
      ? 403
      : upstreamStatus && upstreamStatus >= 400 && upstreamStatus < 500
        ? upstreamStatus
        : 502;
    res.status(status).json({ error: message, ...(kycRequired ? { kycRequired: true } : {}) });
  }
});

router.get("/transactions", requirePrivyAuth, async (req: Request, res: Response) => {
  const token = await resolveUserPajToken(req);
  if (!token) {
    res.status(401).json({ error: "PAJ session token required" });
    return;
  }
  try {
    const txs = await getAllTransactions(token);
    res.json(txs);
  } catch (err: any) {
    res.status(502).json({ error: err?.message || "Failed to fetch PAJ transactions" });
  }
});

export default router;
