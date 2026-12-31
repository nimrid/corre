import path from "node:path";
import { Router, type Request, type Response } from "express";
import { cacheResponse } from "../lib/responseCache.js";
import { requirePrivyAuth } from "../middleware/privyAuth.js";

const router = Router();

const JUP_BASE_URL = "https://api.jup.ag";
const TOKENS_BASE_URL = "https://api.tokens.xyz";
const FETCH_TIMEOUT_MS = 15_000;

function getJupApiKey(): string {
  return (process.env.JUP_API_KEY || process.env.VITE_JUP_API_KEY || "").trim();
}

function getTokensApiKey(): string {
  return (process.env.TOKENS_API_KEY || process.env.VITE_TOKENS_API_KEY || "").trim();
}

async function forwardJson(
  url: string,
  init: RequestInit,
  res: Response,
  label: string,
): Promise<void> {
  try {
    const upstream = await fetch(url, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const text = await upstream.text();
    // Never forward third-party upstream 401/403 as 401 to the browser —
    // otherwise the frontend interprets it as an expired user Privy session.
    const clientStatus =
      upstream.status === 401 || upstream.status === 403 ? 502 : upstream.status;
    res.status(clientStatus);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
    res.send(text);
  } catch (err) {
    console.error(`[${label}] Upstream request failed:`, err);
    res.status(502).json({ error: `Failed to reach ${label}` });
  }
}

function buildJupHeaders(withJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {};
  const apiKey = getJupApiKey();
  if (apiKey) headers["x-api-key"] = apiKey;
  if (withJsonBody) headers["Content-Type"] = "application/json";
  return headers;
}

// ── Jupiter Proxy ────────────────────────────────────────────────────────────

router.get("/jup/tokens/search", cacheResponse(30_000), async (req: Request, res: Response) => {
  const query = typeof req.query.query === "string" ? req.query.query.trim() : "";
  if (!query) {
    res.status(400).json({ error: "query parameter is required" });
    return;
  }
  await forwardJson(
    `${JUP_BASE_URL}/tokens/v2/search?query=${encodeURIComponent(query)}`,
    { method: "GET", headers: buildJupHeaders() },
    res,
    "JupiterProxy",
  );
});

router.get("/jup/quote", requirePrivyAuth, async (req: Request, res: Response) => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query)) {
    if (typeof v === "string") qs.set(k, v);
  }
  await forwardJson(
    `${JUP_BASE_URL}/swap/v1/quote?${qs.toString()}`,
    { method: "GET", headers: buildJupHeaders() },
    res,
    "JupiterProxy",
  );
});

router.post("/jup/swap-instructions", requirePrivyAuth, async (req: Request, res: Response) => {
  await forwardJson(
    `${JUP_BASE_URL}/swap/v1/swap-instructions`,
    {
      method: "POST",
      headers: buildJupHeaders(true),
      body: JSON.stringify(req.body ?? {}),
    },
    res,
    "JupiterProxy",
  );
});

router.get("/jup/ultra/order", requirePrivyAuth, async (req: Request, res: Response) => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query)) {
    if (typeof v === "string") qs.set(k, v);
  }
  await forwardJson(
    `${JUP_BASE_URL}/swap/v2/order?${qs.toString()}`,
    { method: "GET", headers: buildJupHeaders() },
    res,
    "JupiterProxy",
  );
});

router.post("/jup/ultra/execute", requirePrivyAuth, async (req: Request, res: Response) => {
  await forwardJson(
    `${JUP_BASE_URL}/swap/v2/execute`,
    {
      method: "POST",
      headers: buildJupHeaders(true),
      body: JSON.stringify(req.body ?? {}),
    },
    res,
    "JupiterProxy",
  );
});

// ── Tokens.xyz Proxy ─────────────────────────────────────────────────────────

router.get("/tokens/*", cacheResponse(15_000), async (req: Request, res: Response) => {
  const rawSubPath = (req.params as Record<string, string>)[0] || "";
  if (
    !rawSubPath ||
    rawSubPath.includes("..") ||
    rawSubPath.includes("\\") ||
    /%2e/i.test(rawSubPath) ||
    rawSubPath.startsWith("//")
  ) {
    res.status(400).json({ error: "Invalid tokens.xyz path" });
    return;
  }

  let decodedSubPath: string;
  try {
    decodedSubPath = decodeURIComponent(rawSubPath);
  } catch {
    res.status(400).json({ error: "Invalid tokens.xyz path" });
    return;
  }

  if (
    decodedSubPath.includes("..") ||
    decodedSubPath.includes("\\") ||
    /%2e/i.test(decodedSubPath) ||
    decodedSubPath.startsWith("//")
  ) {
    res.status(400).json({ error: "Invalid tokens.xyz path" });
    return;
  }

  const normalizedPath = path.posix.normalize(decodedSubPath).replace(/^\/+/, "");
  if (
    !normalizedPath ||
    normalizedPath === "." ||
    normalizedPath.includes("..") ||
    normalizedPath.includes("\\") ||
    normalizedPath.startsWith("//")
  ) {
    res.status(400).json({ error: "Invalid tokens.xyz path" });
    return;
  }

  const qsIndex = req.originalUrl.indexOf("?");
  const qs = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : "";
  const target = `${TOKENS_BASE_URL}/${normalizedPath}${qs}`;

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(target);
  } catch {
    res.status(400).json({ error: "Invalid tokens.xyz path" });
    return;
  }

  if (parsedTarget.origin !== TOKENS_BASE_URL) {
    res.status(400).json({ error: "Invalid tokens.xyz path" });
    return;
  }

  const apiKey = getTokensApiKey();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers["x-api-key"] = apiKey;

  await forwardJson(
    parsedTarget.toString(),
    { method: "GET", headers },
    res,
    "TokensXyzProxy",
  );
});

// ── LogoKit Stock Logo Proxy ─────────────────────────────────────────────────

const TICKER_RE = /^[A-Za-z0-9.-]{1,12}$/;

router.get("/logo/:ticker", cacheResponse(3_600_000), async (req: Request, res: Response) => {
  const ticker = req.params.ticker?.trim() || "";
  if (!TICKER_RE.test(ticker)) {
    res.status(400).json({ error: "Invalid ticker" });
    return;
  }

  const token = (process.env.LOGOKIT_API_KEY || process.env.VITE_LOGOKIT_API_KEY || "").trim();
  const url = `https://img.logokit.com/ticker/${encodeURIComponent(ticker)}${
    token ? `?token=${encodeURIComponent(token)}` : ""
  }`;

  try {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!upstream.ok) {
      res.status(upstream.status).end();
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "image/png");
    res.setHeader("Cache-Control", "public, max-age=86400, immutable");
    res.send(buf);
  } catch {
    res.status(502).end();
  }
});

export default router;

