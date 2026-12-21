import { Router, type Request, type Response } from "express";
import { pool } from "../db.js";
import { cacheResponse, invalidateCache } from "../lib/responseCache.js";
import {
  requirePrivyAuth,
  requireMatchingBodyUser,
  requireMatchingParamUser,
} from "../middleware/privyAuth.js";

const router = Router();

// Public aggregate stats for a venture (cached 30s)
router.get("/:investmentId/stats", cacheResponse(30_000), async (req: Request, res: Response) => {
  const investmentId = req.params.investmentId?.trim();
  if (!investmentId) {
    res.status(400).json({ error: "investmentId is required" });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT COALESCE(SUM(amount), 0) AS total_invested, COUNT(*) AS investor_count
       FROM private_market_purchases
       WHERE investment_id = $1 AND status != 'REJECTED'`,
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
         ORDER BY p.created_at DESC`,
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
  requireMatchingBodyUser("privyUserId"),
  async (req: Request, res: Response) => {
    const { privyUserId, investmentId, amount, receiptImageUrl, expectedShares } = req.body ?? {};
    const numericAmount = Number(amount);

    if (
      !privyUserId ||
      typeof investmentId !== "string" ||
      !investmentId.trim() ||
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      typeof receiptImageUrl !== "string" ||
      !receiptImageUrl.startsWith("https://")
    ) {
      res.status(400).json({
        error: "Valid privyUserId, investmentId, positive amount, and https receiptImageUrl are required",
      });
      return;
    }

    try {
      const userRes = await pool.query(`SELECT id FROM users WHERE privy_user_id = $1`, [privyUserId]);
      const userId = userRes.rows[0]?.id;
      if (!userId) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      const insertRes = await pool.query(
        `INSERT INTO private_market_purchases
         (user_id, investment_id, amount, receipt_image_url, expected_shares, status)
         VALUES ($1, $2, $3, $4, $5, 'PENDING')
         RETURNING id, investment_id, amount, receipt_image_url, status, expected_shares, created_at`,
        [
          userId,
          investmentId.trim(),
          numericAmount,
          receiptImageUrl.trim(),
          expectedShares != null && Number.isFinite(Number(expectedShares)) ? Number(expectedShares) : null,
        ],
      );

      invalidateCache(`/investments/private-market/${investmentId.trim()}/stats`);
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

