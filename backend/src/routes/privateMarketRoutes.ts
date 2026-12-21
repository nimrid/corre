import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import { validateBody } from "../lib/validate.js";
import { cacheResponse, invalidateCache } from "../lib/responseCache.js";
import {
  requirePrivyAuth,
  requireMatchingBodyUser,
  requireMatchingParamUser,
} from "../middleware/privyAuth.js";

const router = Router();

const CreatePrivateMarketPurchaseSchema = z.object({
  privyUserId: z.string().trim().min(1, "privyUserId is required"),
  investmentId: z
    .string()
    .trim()
    .min(1, "investmentId is required")
    .max(100, "investmentId must be at most 100 characters"),
  amount: z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
    z
      .number({ message: "amount must be a number" })
      .finite("amount must be finite")
      .gt(0, "amount must be greater than 0")
      .lte(100_000_000, "amount must be at most 100,000,000"),
  ),
  receiptImageUrl: z
    .string()
    .trim()
    .min(1, "receiptImageUrl is required")
    .max(2048, "receiptImageUrl must be at most 2048 characters")
    .refine((val) => {
      try {
        return new URL(val).protocol === "https:";
      } catch {
        return false;
      }
    }, "receiptImageUrl must be a valid https:// URL"),
  expectedShares: z.preprocess(
    (v) =>
      v === null || v === undefined || v === ""
        ? undefined
        : typeof v === "string"
          ? Number(v)
          : v,
    z
      .number({ message: "expectedShares must be a number" })
      .finite("expectedShares must be finite")
      .min(0, "expectedShares must be non-negative")
      .optional(),
  ),
});

// Public aggregate stats for a venture (cached 30s)
router.get("/:investmentId/stats", cacheResponse(30_000), async (req: Request, res: Response) => {
  const investmentId = req.params.investmentId?.trim();
  if (!investmentId) {
    res.status(400).json({ error: "investmentId is required" });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT COALESCE(SUM(amount), 0) AS total_invested, COUNT(DISTINCT user_id) AS investor_count
       FROM private_market_purchases
       WHERE investment_id = $1 AND status = 'CONFIRMED'`,
      [investmentId],
    );
    const row = result.rows[0];
    res.json({
      investmentId,
      totalInvested: Number(row?.total_invested ?? 0),
      investorCount: Number(row?.investor_count ?? 0),
    });
  } catch (err) {
    console.error("[PrivateMarket] Failed to load stats:", err);
    res.status(500).json({ error: "Failed to fetch venture stats" });
  }
});

// Authenticated user investment history
router.get(
  "/history/:privyUserId",
  requirePrivyAuth,
  requireMatchingParamUser("privyUserId"),
  cacheResponse(30_000),
  async (req: Request, res: Response) => {
    const privyUserId = req.params.privyUserId;
    try {
      const result = await pool.query(
        `SELECT p.id, p.investment_id, p.amount, p.receipt_image_url, p.status,
                p.expected_shares, p.created_at
         FROM private_market_purchases p
         JOIN users u ON u.id = p.user_id
         WHERE u.privy_user_id = $1
         ORDER BY p.created_at DESC
         LIMIT 100`,
        [privyUserId],
      );
      res.json(
        result.rows.map((r) => ({
          id: r.id,
          investmentId: r.investment_id,
          amount: Number(r.amount),
          receiptImageUrl: r.receipt_image_url,
          status: r.status,
          expectedShares: r.expected_shares != null ? Number(r.expected_shares) : null,
          createdAt: r.created_at,
        })),
      );
    } catch (err) {
      console.error("[PrivateMarket] Failed to load history:", err);
      res.status(500).json({ error: "Failed to fetch private market history" });
    }
  },
);

// Authenticated private market investment submission
router.post(
  "/",
  requirePrivyAuth,
  validateBody(CreatePrivateMarketPurchaseSchema),
  requireMatchingBodyUser("privyUserId"),
  async (req: Request, res: Response) => {
    const { privyUserId, investmentId, amount, receiptImageUrl, expectedShares } = req.body as z.infer<
      typeof CreatePrivateMarketPurchaseSchema
    >;

    try {
      const userRes = await pool.query(`SELECT id FROM users WHERE privy_user_id = $1`, [privyUserId]);
      const userId = userRes.rows[0]?.id;
      if (!userId) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      const duplicateRes = await pool.query(
        `SELECT id FROM private_market_purchases WHERE receipt_image_url = $1 LIMIT 1`,
        [receiptImageUrl],
      );
      if (duplicateRes.rows.length > 0) {
        res.status(409).json({ error: "Receipt image URL has already been submitted" });
        return;
      }

      const insertRes = await pool.query(
        `INSERT INTO private_market_purchases
         (user_id, investment_id, amount, receipt_image_url, expected_shares, status)
         VALUES ($1, $2, $3, $4, $5, 'PENDING')
         RETURNING id, investment_id, amount, receipt_image_url, status, expected_shares, created_at`,
        [
          userId,
          investmentId,
          amount,
          receiptImageUrl,
          expectedShares ?? null,
        ],
      );

      invalidateCache(`/investments/private-market/${investmentId}/stats`);
      invalidateCache(`/investments/private-market/history/${privyUserId}`);

      const row = insertRes.rows[0];
      res.status(201).json({
        id: row.id,
        investmentId: row.investment_id,
        amount: Number(row.amount),
        receiptImageUrl: row.receipt_image_url,
        status: row.status,
        expectedShares: row.expected_shares != null ? Number(row.expected_shares) : null,
        createdAt: row.created_at,
      });
    } catch (err) {
      console.error("[PrivateMarket] Failed to create purchase:", err);
      res.status(500).json({ error: "Failed to submit private market investment" });
    }
  },
);

export default router;

