import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { PrivyClient } from "@privy-io/server-auth";

function getAdminApiKey(): string {
  return (process.env.ADMIN_API_KEY || "").trim();
}

function getAdminPrivyUserIds(): Set<string> {
  return new Set(
    (process.env.ADMIN_PRIVY_USER_IDS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

let adminPrivyClient: PrivyClient | null = null;
function getAdminPrivyClient(): PrivyClient | null {
  if (adminPrivyClient) return adminPrivyClient;
  const appId = process.env.PRIVY_APP_ID?.trim();
  const appSecret = process.env.PRIVY_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  adminPrivyClient = new PrivyClient(appId, appSecret);
  return adminPrivyClient;
}

/**
 * Guards admin endpoints (emails, wallets, platform financials).
 * Accepts either:
 *   1. `Authorization: Bearer <Privy JWT>` for a userId in `ADMIN_PRIVY_USER_IDS`, OR
 *   2. `x-admin-key: <ADMIN_API_KEY>` (constant-time comparison).
 * Fails closed in production if neither auth mechanism is configured.
 */
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const adminPrivyUserIds = getAdminPrivyUserIds();
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ") && adminPrivyUserIds.size > 0) {
    const client = getAdminPrivyClient();
    if (client) {
      try {
        const claims = await client.verifyAuthToken(authHeader.slice(7).trim());
        if (claims?.userId && adminPrivyUserIds.has(claims.userId)) {
          req.privyUserId = claims.userId;
          return next();
        }
        return res.status(403).json({ error: "Forbidden: not an authorized admin" });
      } catch {
        return res.status(401).json({ error: "Invalid or expired admin token" });
      }
    }
  }

  const adminApiKey = getAdminApiKey();
  if (!adminApiKey) {
    if (process.env.NODE_ENV === "production") {
      console.error("[Admin] Neither ADMIN_API_KEY nor ADMIN_PRIVY_USER_IDS is configured — refusing admin access in production.");
      return res.status(503).json({ error: "Admin access not configured" });
    }
    console.warn("[Admin] ADMIN_API_KEY not set — allowing admin access (non-production only).");
    return next();
  }

  const provided = (req.headers["x-admin-key"] as string) || "";
  const a = Buffer.from(provided);
  const b = Buffer.from(adminApiKey);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  return next();
}
