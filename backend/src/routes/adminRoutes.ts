import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { PrivyClient } from "@privy-io/server-auth";
import { getDashboardStats, getUsersList } from "../controllers/adminController.js";
import { cacheResponse } from "../lib/responseCache.js";

const router = Router();

const ADMIN_API_KEY = (process.env.ADMIN_API_KEY || "").trim();
const ADMIN_PRIVY_USER_IDS = new Set(
  (process.env.ADMIN_PRIVY_USER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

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
async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ") && ADMIN_PRIVY_USER_IDS.size > 0) {
    const client = getAdminPrivyClient();
    if (client) {
      try {
        const claims = await client.verifyAuthToken(authHeader.slice(7).trim());
        if (claims?.userId && ADMIN_PRIVY_USER_IDS.has(claims.userId)) {
          req.privyUserId = claims.userId;
          return next();
        }
        return res.status(403).json({ error: "Forbidden: not an authorized admin" });
      } catch {
        return res.status(401).json({ error: "Invalid or expired admin token" });
      }
    }
  }

  if (!ADMIN_API_KEY) {
    if (process.env.NODE_ENV === "production") {
      console.error("[Admin] Neither ADMIN_API_KEY nor ADMIN_PRIVY_USER_IDS is configured — refusing admin access in production.");
      return res.status(503).json({ error: "Admin access not configured" });
    }
    console.warn("[Admin] ADMIN_API_KEY not set — allowing admin access (non-production only).");
    return next();
  }

  const provided = (req.headers["x-admin-key"] as string) || "";
  const a = Buffer.from(provided);
  const b = Buffer.from(ADMIN_API_KEY);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  return next();
}

router.use(requireAdmin);

router.get("/stats", cacheResponse(30_000), getDashboardStats);
router.get("/users", cacheResponse(30_000), getUsersList);

export default router;
