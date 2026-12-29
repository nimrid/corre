import { Router, type Request, type Response } from "express";
import net from "node:net";
import { pool } from "../db.js";
import { requirePrivyAuth } from "../middleware/privyAuth.js";
import { getVapidPublicKey } from "../services/notificationService.js";

const router = Router();

function isValidPushEndpoint(rawEndpoint: string): boolean {
  if (!rawEndpoint || rawEndpoint.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawEndpoint);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!hostname || !hostname.includes(".")) return false;

  // Reject any IPv4/IPv6 literal (covers 127.*, 10.*, 192.168.*, 169.254.*, 172.16-31.*, ::1, etc.)
  if (net.isIP(hostname) !== 0) return false;

  // Reject loopback/local/internal hostnames
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    return false;
  }

  return true;
}

/**
 * GET /notifications/vapid-public-key
 * Returns the public VAPID key so browsers can register native Web Push subscriptions.
 */
router.get("/vapid-public-key", (_req: Request, res: Response) => {
  const publicKey = getVapidPublicKey();
  res.json({
    publicKey,
    pushEnabled: Boolean(publicKey),
  });
});

/**
 * GET /notifications
 * Returns the authenticated user's latest actionable notifications + unread count.
 */
router.get("/", requirePrivyAuth, async (req: Request, res: Response) => {
  const privyUserId = req.privyUserId;
  if (!privyUserId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const [itemsRes, unreadRes] = await Promise.all([
      pool.query(
        `SELECT id, type, title, body, action_url AS "actionUrl", metadata,
                read_at AS "readAt", created_at AS "createdAt"
           FROM notifications
          WHERE privy_user_id = $1 AND visible = TRUE
          ORDER BY created_at DESC
          LIMIT 30`,
        [privyUserId],
      ),
      pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
           FROM notifications
          WHERE privy_user_id = $1 AND visible = TRUE AND read_at IS NULL`,
        [privyUserId],
      ),
    ]);

    res.json({
      notifications: itemsRes.rows,
      unreadCount: Number(unreadRes.rows[0]?.count ?? 0),
    });
  } catch (err) {
    console.error("[Notifications] Failed to list notifications:", err);
    res.status(500).json({ error: "Failed to load notifications" });
  }
});

/**
 * POST /notifications/read
 * Marks a single notification (`id`) or all notifications (`all: true`) as read.
 */
router.post("/read", requirePrivyAuth, async (req: Request, res: Response) => {
  const privyUserId = req.privyUserId;
  if (!privyUserId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const { id, all } = req.body ?? {};
  try {
    if (all === true) {
      await pool.query(
        `UPDATE notifications
            SET read_at = NOW()
          WHERE privy_user_id = $1 AND visible = TRUE AND read_at IS NULL`,
        [privyUserId],
      );
      res.json({ ok: true });
      return;
    }

    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      res.status(400).json({ error: "Provide a valid notification id or all: true" });
      return;
    }

    await pool.query(
      `UPDATE notifications
          SET read_at = COALESCE(read_at, NOW())
        WHERE id = $1 AND privy_user_id = $2 AND visible = TRUE`,
      [numericId, privyUserId],
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("[Notifications] Failed to mark notifications read:", err);
    res.status(500).json({ error: "Failed to update notification status" });
  }
});

/**
 * POST /notifications/push/subscribe
 * Stores a browser Web Push subscription for the authenticated user.
 */
router.post("/push/subscribe", requirePrivyAuth, async (req: Request, res: Response) => {
  const privyUserId = req.privyUserId;
  if (!privyUserId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint.trim() : "";
  const p256dh = typeof req.body?.keys?.p256dh === "string" ? req.body.keys.p256dh.trim() : "";
  const auth = typeof req.body?.keys?.auth === "string" ? req.body.keys.auth.trim() : "";

  if (
    !isValidPushEndpoint(endpoint) ||
    !p256dh ||
    p256dh.length > 256 ||
    !auth ||
    auth.length > 256
  ) {
    res.status(400).json({ error: "Invalid push subscription payload" });
    return;
  }

  const userAgent =
    typeof req.headers["user-agent"] === "string"
      ? req.headers["user-agent"].slice(0, 250)
      : null;

  try {
    await pool.query(
      `INSERT INTO push_subscriptions
         (privy_user_id, endpoint, p256dh, auth, user_agent, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (endpoint) DO UPDATE SET
         privy_user_id = EXCLUDED.privy_user_id,
         p256dh        = EXCLUDED.p256dh,
         auth          = EXCLUDED.auth,
         user_agent    = EXCLUDED.user_agent,
         updated_at    = NOW()`,
      [privyUserId, endpoint, p256dh, auth, userAgent],
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("[Notifications] Failed to save push subscription:", err);
    res.status(500).json({ error: "Failed to save push subscription" });
  }
});

/**
 * POST /notifications/push/unsubscribe
 * Removes a browser Web Push subscription for the authenticated user.
 */
router.post("/push/unsubscribe", requirePrivyAuth, async (req: Request, res: Response) => {
  const privyUserId = req.privyUserId;
  if (!privyUserId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint.trim() : "";
  if (!endpoint) {
    res.status(400).json({ error: "endpoint is required" });
    return;
  }

  try {
    await pool.query(
      `DELETE FROM push_subscriptions
        WHERE privy_user_id = $1 AND endpoint = $2`,
      [privyUserId, endpoint],
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("[Notifications] Failed to delete push subscription:", err);
    res.status(500).json({ error: "Failed to remove push subscription" });
  }
});

export default router;

