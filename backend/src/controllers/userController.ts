import crypto from "crypto";
import type { Request, Response } from "express";
import { pool } from "../db.js";
import { setUserIdCache } from "../lib/userCache.js";
import { recordReferralAction, REFERRAL_POINTS } from "../lib/referral.js";
import type { UserInput, WalletInput } from "../models/user.js";

/**
 * Generate a unique referral code (capped at 10 attempts using CSPRNG).
 */
async function generateReferralCode(): Promise<string> {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  for (let attempt = 0; attempt < 10; attempt++) {
    const code = Array.from({ length: 8 }, () =>
      chars.charAt(crypto.randomInt(chars.length))
    ).join("");
    const { rows } = await pool.query("SELECT 1 FROM users WHERE referral_code = $1", [code]);
    if (rows.length === 0) return code;
  }

  throw new Error("Failed to generate a unique referral code after 10 attempts");
}

/**
 * Build a single bulk INSERT statement for wallets.
 * Replaces the N sequential INSERTs with one round-trip.
 */
function buildWalletInsert(
  userId: number,
  wallets: WalletInput[],
  existingPrivyIds?: Map<string, string>,
): { text: string; values: unknown[] } | null {
  const valid = wallets.filter((w) => w.address && w.chainType);
  if (!valid.length) return null;

  const values: unknown[] = [];
  const placeholders = valid.map((w, i) => {
    const base = i * 5;
    const lookupKey =
      w.chainType === "ethereum" ? w.address.toLowerCase() : w.address;
    const privyWalletId =
      w.privyWalletId?.trim() || existingPrivyIds?.get(lookupKey) || null;
    values.push(userId, w.chainType, w.address, w.isLinked ?? true, privyWalletId);
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`;
  });

  return {
    text: `INSERT INTO wallets (user_id, chain_type, address, is_linked, privy_wallet_id) VALUES ${placeholders.join(", ")}`,
    values,
  };
}

/**
 * POST /users/upsert
 * Upsert user + wallets in a single transaction.
 *
 * Performance improvements:
 *  - Warms the in-process userId cache on every upsert.
 *  - Replaces per-wallet INSERTs with one bulk statement.
 *  - Referrer lookup is only done when referredByCode is present.
 */
export async function upsertUser(req: Request, res: Response) {
  const body = req.body as UserInput;
  const wallets: WalletInput[] = body.wallets ?? [];

  let client;
  try {
    client = await pool.connect();
  } catch (err) {
    console.error("Error acquiring DB connection for upsertUser", err);
    return res.status(503).json({ error: "Database temporarily unavailable, please retry" });
  }

  try {
    await client.query("BEGIN");

    let referredById: number | null = null;
    if (body.referredByCode) {
      const { rows } = await client.query(
        "SELECT id FROM users WHERE referral_code = $1",
        [body.referredByCode]
      );
      if (rows.length > 0) referredById = rows[0].id;
    }

    // Check for an existing referral code in the same query we need anyway
    const existing = await client.query(
      "SELECT id, referral_code FROM users WHERE privy_user_id = $1",
      [body.privyUserId]
    );

    let referralCode: string = existing.rows[0]?.referral_code;
    if (!referralCode) referralCode = await generateReferralCode();

    const userResult = await client.query(
      `INSERT INTO users (privy_user_id, email, name, referral_code, referred_by_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (privy_user_id)
       DO UPDATE SET
         email         = COALESCE(EXCLUDED.email, users.email),
         name          = COALESCE(EXCLUDED.name, users.name),
         referral_code = COALESCE(users.referral_code, EXCLUDED.referral_code)
       RETURNING id`,
      [body.privyUserId, body.email ?? null, body.name ?? null, referralCode, referredById]
    );

    const userId: number = userResult.rows[0].id;

    // Warm the cache so subsequent writes skip the SELECT entirely
    setUserIdCache(body.privyUserId, userId);

    // Only replace wallets when a non-empty list is supplied (never wipe existing wallets on empty hydration)
    if (wallets.length > 0) {
      await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
      const prevWallets = await client.query<{
        address: string;
        chain_type: string;
        privy_wallet_id: string | null;
      }>(
        "SELECT address, chain_type, privy_wallet_id FROM wallets WHERE user_id = $1 AND privy_wallet_id IS NOT NULL",
        [userId],
      );
      const existingPrivyIds = new Map<string, string>();
      for (const row of prevWallets.rows) {
        if (row.privy_wallet_id) {
          const key =
            row.chain_type === "ethereum" ? row.address.toLowerCase() : row.address;
          existingPrivyIds.set(key, row.privy_wallet_id);
        }
      }
      await client.query("DELETE FROM wallets WHERE user_id = $1", [userId]);
      const walletInsert = buildWalletInsert(userId, wallets, existingPrivyIds);
      if (walletInsert) {
        await client.query(walletInsert.text, walletInsert.values);
      }
    }

    await client.query("COMMIT");

    // Award 1 point for SIGNUP if this is a new user and they were referred
    if (existing.rows.length === 0) {
      await recordReferralAction(userId, "SIGNUP", REFERRAL_POINTS.SIGNUP);
    }

    return res.json({ success: true, userId });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Error upserting user", err);
    return res.status(500).json({ error: "Internal server error" });
  } finally {
    client.release();
  }
}

/**
 * GET /users/:privyUserId/referral
 * Returns custom slug, total points, and a list of referred friends with their actions.
 */
export async function getUserReferral(req: Request, res: Response) {
  const { privyUserId } = req.params;

  try {
    const userResult = await pool.query(
      "SELECT id, referral_code FROM users WHERE privy_user_id = $1",
      [privyUserId]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const { id, referral_code } = userResult.rows[0];

    // Fetch all referrals for this user, ordered by join date (created_at)
    const referralsResult = await pool.query(
      `SELECT id, created_at
       FROM users
       WHERE referred_by_id = $1
       ORDER BY created_at ASC`,
      [id]
    );

    const referredUsers = referralsResult.rows;
    let totalPoints = 0;
    const frens: any[] = [];

    if (referredUsers.length > 0) {
      // Fetch all actions for these referred users
      const actionsResult = await pool.query(
        `SELECT referred_id, action_type, points
         FROM referral_actions
         WHERE referrer_id = $1`,
        [id]
      );

      const actionsByReferredId = actionsResult.rows.reduce((acc, row) => {
        if (!acc[row.referred_id]) acc[row.referred_id] = [];
        acc[row.referred_id].push({ actionType: row.action_type, points: row.points });
        totalPoints += row.points;
        return acc;
      }, {} as Record<number, { actionType: string; points: number }[]>);

      const toRoman = (num: number) => {
        const roman = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
        return roman[num - 1] || num.toString(); // simplistic, enough for display
      };

      referredUsers.forEach((u, index) => {
        frens.push({
          name: `Fren ${toRoman(index + 1)}`,
          joinDate: u.created_at,
          actions: actionsByReferredId[u.id] || [],
        });
      });
    }

    return res.json({
      referralCode: referral_code,
      totalPoints,
      frens,
    });
  } catch (err) {
    console.error("Error fetching referral data:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}

/**
 * PUT /users/:privyUserId/referral
 * Update the custom referral slug.
 */
export async function updateUserReferralCode(req: Request, res: Response) {
  const { privyUserId } = req.params;
  const { referralCode } = req.body;

  if (
    !referralCode ||
    typeof referralCode !== "string" ||
    referralCode.length < 3 ||
    referralCode.length > 20
  ) {
    return res
      .status(400)
      .json({ error: "Invalid referral code. Must be between 3 and 20 characters." });
  }

  // Basic slug validation (alphanumeric and dashes)
  if (!/^[a-zA-Z0-9-]+$/.test(referralCode)) {
    return res.status(400).json({ error: "Referral code can only contain letters, numbers, and hyphens." });
  }

  try {
    // Check if it's already taken
    const existing = await pool.query("SELECT id FROM users WHERE referral_code = $1", [referralCode]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "This referral code is already taken." });
    }

    const updateResult = await pool.query(
      "UPDATE users SET referral_code = $1 WHERE privy_user_id = $2 RETURNING id",
      [referralCode, privyUserId]
    );

    if (updateResult.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.json({ success: true, referralCode });
  } catch (err: any) {
    if (err?.code === "23505") {
      return res.status(409).json({ error: "This referral code is already taken." });
    }
    console.error("Error updating referral code:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}
