import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { getRedis, isRedisAvailable } from "../lib/redis.js";
import { requirePrivyAuth } from "../middleware/privyAuth.js";

const OAUTH_CODE_TTL_SEC = 120;
const OAUTH_CODE_TTL_MS = OAUTH_CODE_TTL_SEC * 1000;
const REDIS_CODE_PREFIX = "oauth_code:";

const ALLOWED_HTTPS_ORIGINS = new Set<string>([
  "https://chatgpt.com",
  "https://chat.openai.com",
  "https://claude.ai",
  "https://corre.bond",
  "https://www.corre.bond",
  "https://app.corre.bond",
]);

interface OAuthCodeRecord {
  privyToken: string;
  privyUserId: string;
  redirectUri: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  clientId?: string;
  expiresAt: number;
}

const codeMemoryStore = new Map<string, OAuthCodeRecord>();

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [code, record] of codeMemoryStore) {
    if (now >= record.expiresAt) {
      codeMemoryStore.delete(code);
    }
  }
}, 60_000);
cleanupTimer.unref();

/**
 * Validates OAuth redirect URIs against an explicit allowlist of HTTPS origins
 * and RFC 8252 loopback callbacks (`http://localhost` / `http://127.0.0.1`).
 */
export function isAllowedOAuthRedirectUri(rawUri: unknown): rawUri is string {
  if (typeof rawUri !== "string" || !rawUri.trim()) {
    return false;
  }
  try {
    const parsed = new URL(rawUri);
    if (parsed.username || parsed.password) {
      return false;
    }
    if (parsed.protocol === "https:") {
      return ALLOWED_HTTPS_ORIGINS.has(parsed.origin);
    }
    if (parsed.protocol === "http:") {
      return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    }
    return false;
  } catch {
    return false;
  }
}

function getFrontendOrigin(): string {
  const configured =
    process.env.FRONTEND_URL ||
    process.env.APP_URL ||
    process.env.VITE_APP_URL;
  if (configured) {
    return configured.trim().replace(/\/+$/, "");
  }
  return process.env.NODE_ENV === "production"
    ? "https://corre.bond"
    : "http://localhost:8080";
}

async function storeAuthCode(code: string, record: OAuthCodeRecord): Promise<void> {
  const redis = getRedis();
  if (isRedisAvailable() && redis) {
    try {
      await redis.set(
        `${REDIS_CODE_PREFIX}${code}`,
        JSON.stringify(record),
        "EX",
        OAUTH_CODE_TTL_SEC,
      );
      return;
    } catch (err) {
      console.error("[OAuth] Redis store failed, falling back to memory:", err);
    }
  }
  codeMemoryStore.set(code, record);
}

async function consumeAuthCode(code: string): Promise<OAuthCodeRecord | null> {
  const redis = getRedis();
  if (isRedisAvailable() && redis) {
    try {
      const key = `${REDIS_CODE_PREFIX}${code}`;
      const results = await redis.multi().get(key).del(key).exec();
      const raw = results?.[0]?.[1];
      if (typeof raw === "string") {
        const parsed = JSON.parse(raw) as OAuthCodeRecord;
        return Date.now() <= parsed.expiresAt ? parsed : null;
      }
    } catch (err) {
      console.error("[OAuth] Redis consume failed, checking memory fallback:", err);
    }
  }

  const memRecord = codeMemoryStore.get(code);
  if (!memRecord) {
    return null;
  }
  codeMemoryStore.delete(code);
  return Date.now() <= memRecord.expiresAt ? memRecord : null;
}

/**
 * RFC 7591 Dynamic Client Registration handler for MCP hosts (Claude / ChatGPT).
 * Validates all requested redirect_uris against the explicit OAuth allowlist.
 */
export function handleOAuthRegister(req: Request, res: Response): void {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawRedirectUris = body.redirect_uris;

  if (
    !Array.isArray(rawRedirectUris) ||
    rawRedirectUris.length === 0 ||
    !rawRedirectUris.every((uri) => isAllowedOAuthRedirectUri(uri))
  ) {
    res.status(400).json({
      error: "invalid_redirect_uri",
      error_description: "redirect_uris must be a non-empty array of allowed callback URIs",
    });
    return;
  }

  const clientId = `mcp_${randomUUID().replace(/-/g, "")}`;
  const nowSeconds = Math.floor(Date.now() / 1000);

  res.status(201).json({
    client_id: clientId,
    client_id_issued_at: nowSeconds,
    redirect_uris: rawRedirectUris,
    grant_types: Array.isArray(body.grant_types) ? body.grant_types : ["authorization_code"],
    response_types: Array.isArray(body.response_types) ? body.response_types : ["code"],
    token_endpoint_auth_method: "none",
    client_name: typeof body.client_name === "string" ? body.client_name : "MCP Client",
    scope: typeof body.scope === "string" ? body.scope : "openid profile email",
  });
}

const router = Router();

// GET /oauth/authorize — validates redirect_uri and forwards OAuth + PKCE params to /login
router.get("/authorize", (req: Request, res: Response) => {
  const redirectUri = req.query.redirect_uri;
  if (!isAllowedOAuthRedirectUri(redirectUri)) {
    res.status(400).json({
      error: "invalid_request",
      error_description: "Invalid or disallowed redirect_uri",
    });
    return;
  }

  const loginUrl = new URL(`${getFrontendOrigin()}/login`);
  const forwardedParams = [
    "redirect_uri",
    "state",
    "code_challenge",
    "code_challenge_method",
    "client_id",
  ] as const;

  for (const key of forwardedParams) {
    const val = req.query[key];
    if (typeof val === "string" && val.length > 0) {
      loginUrl.searchParams.set(key, val);
    }
  }

  res.redirect(302, loginUrl.toString());
});

// POST /oauth/register & /oauth/register/mcp — Dynamic Client Registration (RFC 7591)
router.post(["/register", "/register/mcp"], handleOAuthRegister);

// POST /oauth/code — mints a short-lived, single-use opaque authorization code for a verified Privy session
router.post("/code", requirePrivyAuth, async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const privyToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (!privyToken) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const redirectUri = body.redirectUri;
  if (!isAllowedOAuthRedirectUri(redirectUri)) {
    res.status(400).json({
      error: "invalid_request",
      error_description: "Invalid or disallowed redirectUri",
    });
    return;
  }

  const rawCodeChallenge = body.codeChallenge;
  const codeChallenge =
    typeof rawCodeChallenge === "string" && rawCodeChallenge.trim().length > 0
      ? rawCodeChallenge.trim()
      : undefined;

  const rawMethod = body.codeChallengeMethod;
  let codeChallengeMethod: string | undefined;
  if (rawMethod !== undefined && rawMethod !== null && rawMethod !== "") {
    if (rawMethod !== "S256" && rawMethod !== "plain") {
      res.status(400).json({
        error: "invalid_request",
        error_description: "Unsupported code_challenge_method",
      });
      return;
    }
    codeChallengeMethod = rawMethod;
  } else if (codeChallenge) {
    codeChallengeMethod = "S256";
  }

  const clientId =
    typeof body.clientId === "string" && body.clientId.trim().length > 0
      ? body.clientId.trim()
      : undefined;

  const code = randomBytes(32).toString("base64url");
  const record: OAuthCodeRecord = {
    privyToken,
    privyUserId: req.privyUserId ?? "dev-user",
    redirectUri,
    codeChallenge,
    codeChallengeMethod,
    clientId,
    expiresAt: Date.now() + OAUTH_CODE_TTL_MS,
  };

  await storeAuthCode(code, record);
  res.status(201).json({ code });
});

// POST /oauth/token — atomically exchanges single-use authorization code (+ PKCE verifier) for access token
router.post("/token", async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const grantType = body.grant_type;
  if (grantType !== undefined && grantType !== "authorization_code") {
    res.status(400).json({
      error: "unsupported_grant_type",
      error_description: "Only authorization_code grant_type is supported",
    });
    return;
  }

  const code = body.code;
  if (typeof code !== "string" || !code.trim()) {
    res.status(400).json({
      error: "invalid_request",
      error_description: "Missing authorization code",
    });
    return;
  }

  const record = await consumeAuthCode(code.trim());
  if (!record) {
    res.status(400).json({
      error: "invalid_grant",
      error_description: "Authorization code is invalid or expired",
    });
    return;
  }

  const redirectUri = body.redirect_uri;
  if (redirectUri !== undefined && redirectUri !== record.redirectUri) {
    res.status(400).json({
      error: "invalid_grant",
      error_description: "redirect_uri mismatch",
    });
    return;
  }

  const clientId = body.client_id;
  if (
    record.clientId &&
    typeof clientId === "string" &&
    clientId.length > 0 &&
    clientId !== record.clientId
  ) {
    res.status(400).json({
      error: "invalid_grant",
      error_description: "client_id mismatch",
    });
    return;
  }

  if (record.codeChallenge) {
    const codeVerifier = body.code_verifier;
    if (typeof codeVerifier !== "string" || !codeVerifier) {
      res.status(400).json({
        error: "invalid_grant",
        error_description: "PKCE verification failed",
      });
      return;
    }

    const computed =
      record.codeChallengeMethod === "plain"
        ? codeVerifier
        : createHash("sha256").update(codeVerifier).digest("base64url");

    if (computed !== record.codeChallenge) {
      res.status(400).json({
        error: "invalid_grant",
        error_description: "PKCE verification failed",
      });
      return;
    }
  }

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.json({
    access_token: record.privyToken,
    token_type: "Bearer",
    expires_in: 3600,
  });
});

export default router;
