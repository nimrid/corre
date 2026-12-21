import type { Request, Response, NextFunction } from "express";
import { PrivyClient } from "@privy-io/server-auth";

declare global {
  namespace Express {
    interface Request {
      privyUserId?: string;
    }
  }
}

let cachedPrivyClient: PrivyClient | null = null;

function getPrivyClient(): PrivyClient | null {
  if (cachedPrivyClient) return cachedPrivyClient;
  const appId = process.env.PRIVY_APP_ID?.trim();
  const appSecret = process.env.PRIVY_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  cachedPrivyClient = new PrivyClient(appId, appSecret);
  return cachedPrivyClient;
}

/**
 * Verifies the Privy JWT sent in `Authorization: Bearer <token>` and attaches
 * `req.privyUserId` (verified DID). Fails closed when credentials are missing
 * in production or when the token is absent/invalid.
 */
export async function requirePrivyAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const client = getPrivyClient();
  if (!client) {
    if (process.env.NODE_ENV === "production") {
      console.error("[Auth] PRIVY_APP_ID / PRIVY_APP_SECRET not configured in production.");
      res.status(503).json({ error: "Authentication service unavailable" });
      return;
    }
    console.warn("[Auth] PRIVY_APP_ID / PRIVY_APP_SECRET not set — skipping JWT verification in non-production.");
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const claims = await client.verifyAuthToken(token);
    if (!claims?.userId) {
      res.status(401).json({ error: "Invalid authentication token" });
      return;
    }
    req.privyUserId = claims.userId;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired session token" });
  }
}

/**
 * Prevents IDOR by ensuring `req.params[paramName]` matches the verified
 * `req.privyUserId` attached by `requirePrivyAuth`.
 */
export function requireMatchingParamUser(paramName = "privyUserId") {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.privyUserId) {
      // Non-production fallback when Privy server credentials aren't configured
      next();
      return;
    }
    const target = req.params[paramName];
    if (!target || target !== req.privyUserId) {
      res.status(403).json({ error: "Forbidden: cannot access another user's resources" });
      return;
    }
    next();
  };
}

/**
 * Prevents IDOR on write routes by ensuring `req.body[fieldName]` (when present)
 * matches the verified `req.privyUserId` attached by `requirePrivyAuth`.
 */
export function requireMatchingBodyUser(fieldName = "privyUserId", required = true) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.privyUserId) {
      next();
      return;
    }
    const target = req.body?.[fieldName];
    if (!target) {
      if (required) {
        res.status(403).json({ error: "Forbidden: missing user identifier" });
        return;
      }
      next();
      return;
    }
    if (target !== req.privyUserId) {
      res.status(403).json({ error: "Forbidden: cannot act on behalf of another user" });
      return;
    }
    next();
  };
}

