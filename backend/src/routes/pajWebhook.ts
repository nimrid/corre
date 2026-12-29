import { Router, Request, Response } from "express";
import crypto from "crypto";
import { pool } from "../db.js";
import { sendNotification } from "../services/notificationService.js";

const router = Router();

// Optional shared secret. PAJ Ramp does not sign its webhook bodies, so the only
// authenticity control available is a secret we configure on the callback URL.
// Set PAJ_WEBHOOK_SECRET and register the webhook with PAJ as either:
//   • a custom header  x-paj-webhook-secret: <secret>, OR
//   • a query string   ?secret=<secret>  appended to the webhook URL.
function getPajWebhookSecret(): string {
    return (process.env.PAJ_WEBHOOK_SECRET || "").trim();
}

const KNOWN_TRANSACTION_TYPES = new Set(["ON_RAMP", "OFF_RAMP"]);

function toFiniteNumber(v: unknown): number | null {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

/**
 * Constant-time comparison that tolerates length mismatches.
 */
function secretsMatch(provided: string, expected: string): boolean {
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/**
 * Verify the PAJ webhook shared secret.
 *
 *   • secret configured    → require a matching header or query param (fail CLOSED).
 *   • secret NOT configured → warn loudly and allow, preserving the existing live
 *     integration. Set PAJ_WEBHOOK_SECRET to activate enforcement.
 */
function verifyPajSecret(req: Request): boolean {
    const secret = getPajWebhookSecret();
    if (!secret) {
        if (process.env.NODE_ENV === "production") {
            console.error("[PAJ Webhook] PAJ_WEBHOOK_SECRET is not set in production — rejecting webhook (fail-closed).");
            return false;
        }
        console.warn("[PAJ Webhook] PAJ_WEBHOOK_SECRET not set — skipping verification in non-production.");
        return true;
    }
    const provided =
        (req.headers["x-paj-webhook-secret"] as string) ||
        (typeof req.query.secret === "string" ? req.query.secret : "") ||
        "";
    return secretsMatch(provided, secret);
}

/**
 * POST /webhook/paj-ramp
 * 
 * Unified webhook handler for both On-Ramp and Off-Ramp orders.
 * Path follows the official PAJ Ramp SDK example.
 */
router.post("/", async (req: Request, res: Response) => {
    // ── Authenticate ───────────────────────────────────────────────────────
    if (!verifyPajSecret(req)) {
        console.error("[PAJ Webhook] Invalid or missing webhook secret — rejecting.");
        return res.status(401).json({ error: "Unauthorized" });
    }

    const payload = req.body;
    const { id, status, transactionType } = payload ?? {};

    // ── Validate input ─────────────────────────────────────────────────────
    if (typeof id !== "string" || !id.trim() || typeof status !== "string" || !status.trim()) {
        console.warn("[PAJ Webhook] Missing or invalid id/status — ignoring.");
        return res.status(400).json({ error: "Invalid payload: id and status are required strings" });
    }

    if (!KNOWN_TRANSACTION_TYPES.has(transactionType)) {
        console.warn(`[PAJ Webhook] Unknown transactionType: ${transactionType} — ignoring payload.`);
        return res.status(200).json({ received: true });
    }

    const normalizedStatus = status.trim().toUpperCase();
    const amountNum = toFiniteNumber(payload.amount);
    const fiatAmountNum = toFiniteNumber(payload.fiatAmount);
    const rateNum = toFiniteNumber(payload.rate);
    const feeNum = toFiniteNumber(payload.fee);

    console.log(`[PAJ Webhook] Received ${transactionType} update for order ${id}: ${normalizedStatus}`);

    try {
        if (transactionType === "ON_RAMP") {
            // Handle On-Ramp update
            const upsertRes = await pool.query<{ privy_user_id: string | null; recipient: string | null; amount_usdc: string | null; amount_fiat: string | null }>(
                `INSERT INTO paj_onramp_orders
                 (id, account_number, account_name, bank, currency, amount_usdc, amount_fiat,
                  mint, recipient, chain, rate, fee, status, raw_payload, updated_at)
                 VALUES ($1, $2, $3, $4, $5, COALESCE($6::numeric, 0), $7, $8, $9, $10, $11, $12, $13, $14, NOW())
                 ON CONFLICT (id) DO UPDATE
                   SET status         = EXCLUDED.status,
                       amount_fiat    = COALESCE(EXCLUDED.amount_fiat,    paj_onramp_orders.amount_fiat),
                       amount_usdc    = COALESCE($6::numeric,             paj_onramp_orders.amount_usdc),
                       rate           = COALESCE(EXCLUDED.rate,           paj_onramp_orders.rate),
                       fee            = COALESCE(EXCLUDED.fee,            paj_onramp_orders.fee),
                       raw_payload    = EXCLUDED.raw_payload,
                       updated_at     = NOW()
                 WHERE UPPER(paj_onramp_orders.status) NOT IN ('COMPLETED', 'FAILED')
                 RETURNING privy_user_id, recipient, amount_usdc, amount_fiat`,
                [
                    id,
                    payload.accountNumber ?? "",
                    payload.accountName ?? "",
                    payload.bank ?? "",
                    payload.currency ?? "NGN",
                    amountNum,
                    fiatAmountNum,
                    payload.mint ?? "",
                    payload.recipient ?? "",
                    payload.chain ?? "SOLANA",
                    rateNum,
                    feeNum,
                    normalizedStatus,
                    payload,
                ],
            );
            console.log(`[PAJ Webhook] On-Ramp order ${id} updated to ${normalizedStatus}`);

            if (upsertRes.rows.length > 0 && (normalizedStatus === "COMPLETED" || normalizedStatus === "FAILED")) {
                let targetPrivyUserId = upsertRes.rows[0].privy_user_id;
                if (!targetPrivyUserId && upsertRes.rows[0].recipient) {
                    const ownerRes = await pool.query<{ privy_user_id: string }>(
                        `SELECT u.privy_user_id FROM users u JOIN wallets w ON w.user_id = u.id
                          WHERE LOWER(w.address) = LOWER($1) LIMIT 1`,
                        [upsertRes.rows[0].recipient],
                    );
                    targetPrivyUserId = ownerRes.rows[0]?.privy_user_id ?? null;
                }
                if (targetPrivyUserId) {
                    const usdcNum = toFiniteNumber(upsertRes.rows[0].amount_usdc) ?? amountNum ?? 0;
                    const fiatNum = toFiniteNumber(upsertRes.rows[0].amount_fiat) ?? fiatAmountNum ?? 0;
                    void sendNotification({
                        privyUserId: targetPrivyUserId,
                        type: normalizedStatus === "COMPLETED" ? "ramp_completed" : "ramp_failed",
                        title:
                            normalizedStatus === "COMPLETED"
                                ? `Naira deposit settled${usdcNum > 0 ? ` (+$${usdcNum.toFixed(2)})` : ""}`
                                : "Naira deposit could not be completed",
                        body:
                            normalizedStatus === "COMPLETED"
                                ? fiatNum > 0
                                    ? `Your ₦${fiatNum.toLocaleString()} transfer settled and USDC is now in your Corre wallet.`
                                    : "Your Naira transfer settled and USDC is now in your Corre wallet."
                                : `Your PAJ Ramp order (${id}) was marked as failed. Please check your transfer details or try again.`,
                        actionUrl: "/home",
                        metadata: { orderId: id, transactionType, status: normalizedStatus },
                        dedupeKey: `paj:ON_RAMP:${id}:${normalizedStatus}`,
                    });
                }
            }
        } else if (transactionType === "OFF_RAMP") {
            // Handle Off-Ramp update
            const upsertRes = await pool.query<{ privy_user_id: string | null; amount_usdc: string | null; amount_fiat: string | null }>(
                `INSERT INTO paj_offramp_orders
                 (id, account_number, bank, currency, amount_usdc, amount_fiat, rate, fee, status, raw_payload, updated_at)
                 VALUES ($1, $2, $3, $4, COALESCE($5::numeric, 0), $6, $7, $8, $9, $10, NOW())
                 ON CONFLICT (id) DO UPDATE
                   SET status      = EXCLUDED.status,
                       amount_fiat = COALESCE(EXCLUDED.amount_fiat, paj_offramp_orders.amount_fiat),
                       amount_usdc = COALESCE($5::numeric,          paj_offramp_orders.amount_usdc),
                       rate        = COALESCE(EXCLUDED.rate,        paj_offramp_orders.rate),
                       fee         = COALESCE(EXCLUDED.fee,         paj_offramp_orders.fee),
                       raw_payload = EXCLUDED.raw_payload,
                       updated_at  = NOW()
                 WHERE UPPER(paj_offramp_orders.status) NOT IN ('COMPLETED', 'FAILED')
                 RETURNING privy_user_id, amount_usdc, amount_fiat`,
                [
                    id,
                    payload.accountNumber ?? "",
                    payload.bank ?? "",
                    payload.currency ?? "NGN",
                    amountNum,
                    fiatAmountNum,
                    rateNum,
                    feeNum,
                    normalizedStatus,
                    payload,
                ],
            );
            console.log(`[PAJ Webhook] Off-Ramp order ${id} updated to ${normalizedStatus}`);

            if (upsertRes.rows.length > 0 && (normalizedStatus === "COMPLETED" || normalizedStatus === "FAILED")) {
                const targetPrivyUserId = upsertRes.rows[0].privy_user_id;
                if (targetPrivyUserId) {
                    const fiatNum = toFiniteNumber(upsertRes.rows[0].amount_fiat) ?? fiatAmountNum ?? 0;
                    void sendNotification({
                        privyUserId: targetPrivyUserId,
                        type: normalizedStatus === "COMPLETED" ? "ramp_completed" : "ramp_failed",
                        title:
                            normalizedStatus === "COMPLETED"
                                ? `Bank payout sent${fiatNum > 0 ? ` (₦${fiatNum.toLocaleString()})` : ""}`
                                : "Bank payout failed",
                        body:
                            normalizedStatus === "COMPLETED"
                                ? "Your Naira bank payout has been completed by PAJ Ramp."
                                : `Your Naira bank payout (${id}) failed. Please check your transaction history or contact support.`,
                        actionUrl: "/home",
                        metadata: { orderId: id, transactionType, status: normalizedStatus },
                        dedupeKey: `paj:OFF_RAMP:${id}:${normalizedStatus}`,
                    });
                }
            }
        }

        return res.status(200).json({ received: true });
    } catch (err) {
        console.error("[PAJ Webhook] DB error or schema mismatch:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

/**
 * GET /webhook/paj-ramp/:orderId
 * 
 * Polling endpoint for either On-Ramp or Off-Ramp status.
 * Checks both tables.
 */
router.get("/:orderId", async (req: Request, res: Response) => {
    const { orderId } = req.params;

    if (!orderId) {
        return res.status(400).json({ error: "orderId is required" });
    }

    try {
        // First try On-Ramp table
        const onrampResult = await pool.query(
            `SELECT id, status, updated_at, 'ON_RAMP' as type FROM paj_onramp_orders WHERE id = $1`,
            [orderId]
        );

        if (onrampResult.rows.length > 0) {
            return res.json(onrampResult.rows[0]);
        }

        // Then try Off-Ramp table
        const offrampResult = await pool.query(
            `SELECT id, status, updated_at, 'OFF_RAMP' as type FROM paj_offramp_orders WHERE id = $1`,
            [orderId]
        );

        if (offrampResult.rows.length > 0) {
            return res.json(offrampResult.rows[0]);
        }

        return res.status(404).json({ error: "Order not found in either table" });
    } catch (err) {
        console.error("[PAJ Webhook] Error fetching order:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

export default router;
