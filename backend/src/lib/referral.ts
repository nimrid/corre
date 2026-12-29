import { pool } from "../db.js";
import { sendNotification } from "../services/notificationService.js";

export const REFERRAL_POINTS = {
  SIGNUP: 1,
  DEPOSIT_SHIELDED: 2,
  DEPOSIT_STANDARD: 3,
  BUY_US_STOCK: 4,
  BUY_PRIVATE_MARKET: 5,
};

const ACTION_LABELS: Record<string, string> = {
  SIGNUP: "signed up with your link",
  DEPOSIT_SHIELDED: "made a Shielded savings deposit",
  DEPOSIT_STANDARD: "made a Standard savings deposit",
  BUY_US_STOCK: "invested in US stocks",
  BUY_PRIVATE_MARKET: "invested in African private markets",
};

/**
 * Records a completed action for a referred user and awards points to the referrer.
 * Uses ON CONFLICT to ensure each action is only rewarded once per referred user.
 */
export async function recordReferralAction(userId: number, actionType: string, points: number) {
  try {
    const { rows } = await pool.query<{ referred_by_id: number | null; referrer_privy_id: string | null }>(
      `SELECT u.referred_by_id, r.privy_user_id AS referrer_privy_id
         FROM users u
         LEFT JOIN users r ON r.id = u.referred_by_id
        WHERE u.id = $1`,
      [userId],
    );
    const referredById = rows[0]?.referred_by_id;
    const referrerPrivyId = rows[0]?.referrer_privy_id;
    if (referredById) {
      const insertRes = await pool.query<{ id: number }>(
        `INSERT INTO referral_actions (referrer_id, referred_id, action_type, points)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (referred_id, action_type) DO NOTHING
         RETURNING id`,
        [referredById, userId, actionType, points],
      );
      if (insertRes.rows.length > 0 && referrerPrivyId) {
        const label = ACTION_LABELS[actionType] ?? "completed a referral milestone";
        void sendNotification({
          privyUserId: referrerPrivyId,
          type: "referral_reward",
          title: `+${points} referral ${points === 1 ? "point" : "points"} earned`,
          body: `A friend you invited ${label}.`,
          actionUrl: "/referrals",
          metadata: { actionType, points },
          dedupeKey: `referral:${userId}:${actionType}`,
          emailFallback: false,
        });
      }
    }
  } catch (err) {
    console.error(`Error recording referral action ${actionType} for user ${userId}:`, err);
  }
}
