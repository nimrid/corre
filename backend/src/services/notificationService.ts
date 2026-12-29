import * as webpush from "web-push";
import { pool } from "../db.js";
import { getResendClient } from "../lib/resend.js";

export type NotificationType =
  | "deposit_received"
  | "ramp_completed"
  | "ramp_failed"
  | "withdrawal_claimed"
  | "referral_reward"
  | "kyc_verified"
  | "security_alert"
  | "promotion";

export interface NotificationChannels {
  inApp?: boolean;
  push?: boolean;
  /** When true, always send email (even if push succeeded). When omitted, falls back to emailFallback. */
  email?: boolean;
}

export interface SendNotificationInput {
  privyUserId: string;
  type: NotificationType;
  title: string;
  body: string;
  actionUrl?: string;
  metadata?: Record<string, unknown>;
  /** Unique idempotency key so webhook retries never create duplicate alerts. */
  dedupeKey?: string;
  /** Send a Resend email if the user has no active push subscription (default true). */
  emailFallback?: boolean;
  /** Explicit per-channel overrides (used by admin broadcasts). */
  channels?: NotificationChannels;
}

export interface NotificationDispatchResult {
  inAppSaved: boolean;
  pushDelivered: number;
  emailSent: boolean;
  emailFailed: boolean;
  skippedDuplicate: boolean;
}

let vapidConfigured = false;
let vapidCheckDone = false;

export function getVapidPublicKey(): string | null {
  const pub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  if (!pub || !priv) return null;
  return pub;
}

function ensureVapidConfigured(): boolean {
  if (vapidCheckDone) return vapidConfigured;
  vapidCheckDone = true;

  const pub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "mailto:support@corre.bond").trim();

  if (!pub || !priv) {
    vapidConfigured = false;
    return false;
  }

  try {
    webpush.setVapidDetails(subject, pub, priv);
    vapidConfigured = true;
  } catch (err) {
    console.error("[Notifications] Invalid VAPID keys — Web Push disabled:", err);
    vapidConfigured = false;
  }
  return vapidConfigured;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildNotificationEmailHtml(title: string, body: string, actionUrl?: string): string {
  const appBase = (
    process.env.FRONTEND_URL ||
    process.env.APP_URL ||
    "https://corre.bond"
  ).trim().replace(/\/+$/, "");
  const fullUrl = actionUrl
    ? actionUrl.startsWith("http")
      ? actionUrl
      : `${appBase}${actionUrl.startsWith("/") ? actionUrl : `/${actionUrl}`}`
    : `${appBase}/home`;

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#FAF8F5;color:#15100E;font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;">
    <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E2DDD5;border-radius:16px;padding:28px;">
      <div style="font-family:Georgia,serif;font-size:22px;color:#15100E;margin-bottom:16px;">Corre</div>
      <h1 style="margin:0 0 10px;font-size:18px;font-weight:600;color:#15100E;">${escapeHtml(title)}</h1>
      <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#574D47;">${escapeHtml(body)}</p>
      <a href="${escapeHtml(fullUrl)}" style="display:inline-block;padding:10px 20px;background:#402E25;color:#FAF8F5;text-decoration:none;border-radius:9999px;font-size:13px;font-weight:500;">Open Corre</a>
    </div>
  </body>
</html>`;
}

/**
 * Multi-channel notification dispatcher:
 *  1. Persists in Postgres `notifications` (in-app bell feed, deduplicated by `dedupeKey`).
 *  2. Dispatches native Web Push to all active browser subscriptions for the user.
 *  3. Falls back to Resend transactional email when no push subscription received it.
 *
 * Never throws — safe to invoke from webhooks and background workers.
 */
export async function sendNotification(
  input: SendNotificationInput,
): Promise<NotificationDispatchResult> {
  const {
    privyUserId,
    type,
    title,
    body,
    actionUrl = "/home",
    metadata,
    dedupeKey,
    emailFallback = true,
    channels,
  } = input;

  const result: NotificationDispatchResult = {
    inAppSaved: false,
    pushDelivered: 0,
    emailSent: false,
    emailFailed: false,
    skippedDuplicate: false,
  };

  if (!privyUserId || !title || !body) return result;

  const allowInApp = channels?.inApp ?? true;
  const allowPush = channels?.push ?? true;
  const explicitEmail = channels?.email;

  try {
    // 1. Persist notification row (always when dedupeKey is set so push/email-only
    //    broadcasts still deduplicate without showing up in the in-app bell).
    if (allowInApp || dedupeKey) {
      const insertRes = await pool.query<{ id: number }>(
        `INSERT INTO notifications
           (privy_user_id, type, title, body, action_url, metadata, dedupe_key, visible)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (dedupe_key) DO NOTHING
         RETURNING id`,
        [
          privyUserId,
          type,
          title,
          body,
          actionUrl,
          metadata ? JSON.stringify(metadata) : null,
          dedupeKey ?? null,
          allowInApp,
        ],
      );

      if (insertRes.rows.length === 0) {
        // Duplicate event (e.g. webhook retry or repeated campaignId) — already delivered
        result.skippedDuplicate = true;
        return result;
      }
      if (allowInApp) {
        result.inAppSaved = true;
      }
    }

    // 2. Native Web Push delivery
    let pushDeliveredCount = 0;
    if (allowPush && ensureVapidConfigured()) {
      const subsRes = await pool.query<{
        id: number;
        endpoint: string;
        p256dh: string;
        auth: string;
      }>(
        `SELECT id, endpoint, p256dh, auth
           FROM push_subscriptions
          WHERE privy_user_id = $1`,
        [privyUserId],
      );

      if (subsRes.rows.length > 0) {
        const payload = JSON.stringify({
          title,
          body,
          url: actionUrl,
          tag: dedupeKey || type,
          icon: "/corre_logo_192.png",
          badge: "/corre_logo_192.png",
        });

        await Promise.all(
          subsRes.rows.map(async (sub) => {
            try {
              await webpush.sendNotification(
                {
                  endpoint: sub.endpoint,
                  keys: { p256dh: sub.p256dh, auth: sub.auth },
                },
                payload,
                { TTL: 86_400, timeout: 10_000 },
              );
              pushDeliveredCount += 1;
            } catch (err: any) {
              const statusCode = err?.statusCode;
              if (statusCode === 404 || statusCode === 410) {
                await pool
                  .query(`DELETE FROM push_subscriptions WHERE id = $1`, [sub.id])
                  .catch(() => {});
              } else {
                console.warn("[Notifications] Web Push send failed:", err?.message ?? err);
              }
            }
          }),
        );
      }
    }
    result.pushDelivered = pushDeliveredCount;

    // 3. Resend email delivery (explicit opt-in for promos, or fallback when push didn't deliver)
    const shouldSendEmail =
      explicitEmail !== undefined
        ? explicitEmail
        : emailFallback && pushDeliveredCount === 0;

    const resendClient = shouldSendEmail ? getResendClient() : null;
    if (shouldSendEmail && resendClient) {
      const userRes = await pool.query<{ email: string | null }>(
        `SELECT email FROM users WHERE privy_user_id = $1 LIMIT 1`,
        [privyUserId],
      );
      const email = userRes.rows[0]?.email?.trim();
      if (email) {
        const from = (
          process.env.RESEND_FROM_EMAIL || "Corre <noreply@notification.corre.bond>"
        ).trim();
        const sendRes = await resendClient.emails
          .send({
            from,
            to: email,
            subject: title,
            html: buildNotificationEmailHtml(title, body, actionUrl),
          })
          .catch((err) => {
            console.warn("[Notifications] Resend delivery failed:", err?.message ?? err);
            result.emailFailed = true;
            return null;
          });
        if (sendRes) {
          if (sendRes.error) {
            console.warn("[Notifications] Resend returned error:", sendRes.error);
            result.emailFailed = true;
          } else {
            result.emailSent = true;
          }
        }
      }
    }
  } catch (err) {
    console.error("[Notifications] Failed to dispatch notification:", err);
  }

  return result;
}

export interface BroadcastInput {
  title: string;
  body: string;
  actionUrl?: string;
  campaignId: string;
  channels: {
    inApp: boolean;
    push: boolean;
    email: boolean;
  };
  /** Optional single email or privyUserId for a safe pre-flight test send. */
  testRecipient?: string;
}

export interface BroadcastSummary {
  campaignId: string;
  targetUsers: number;
  inAppSaved: number;
  pushDelivered: number;
  emailsSent: number;
  emailsFailed: number;
  skippedDuplicates: number;
}

/**
 * Broadcasts an admin announcement or promotion across selected channels in batches.
 * Uses `promo:<campaignId>:<privyUserId>` as dedupeKey so retries never double-send.
 */
export async function broadcastNotification(
  input: BroadcastInput,
): Promise<BroadcastSummary> {
  const { title, body, actionUrl = "/home", campaignId, channels, testRecipient } = input;

  let userRows: { privy_user_id: string }[] = [];
  if (testRecipient && testRecipient.trim()) {
    const trimmed = testRecipient.trim();
    const res = await pool.query<{ privy_user_id: string }>(
      `SELECT privy_user_id FROM users
        WHERE privy_user_id = $1 OR LOWER(email) = LOWER($1)
        LIMIT 1`,
      [trimmed],
    );
    userRows = res.rows;
  } else {
    const res = await pool.query<{ privy_user_id: string }>(
      `SELECT privy_user_id FROM users ORDER BY created_at DESC`,
    );
    userRows = res.rows;
  }

  const summary: BroadcastSummary = {
    campaignId,
    targetUsers: userRows.length,
    inAppSaved: 0,
    pushDelivered: 0,
    emailsSent: 0,
    emailsFailed: 0,
    skippedDuplicates: 0,
  };

  const BATCH_SIZE = 10;
  for (let i = 0; i < userRows.length; i += BATCH_SIZE) {
    const batch = userRows.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map((u) =>
        sendNotification({
          privyUserId: u.privy_user_id,
          type: "promotion",
          title,
          body,
          actionUrl,
          metadata: { campaignId },
          dedupeKey: `promo:${campaignId}:${u.privy_user_id}`,
          channels,
        }),
      ),
    );

    for (const r of results) {
      if (r.skippedDuplicate) {
        summary.skippedDuplicates += 1;
      } else {
        if (r.inAppSaved) summary.inAppSaved += 1;
        summary.pushDelivered += r.pushDelivered;
        if (r.emailSent) summary.emailsSent += 1;
        if (r.emailFailed) summary.emailsFailed += 1;
      }
    }

    if (channels.email && i + BATCH_SIZE < userRows.length) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  return summary;
}

