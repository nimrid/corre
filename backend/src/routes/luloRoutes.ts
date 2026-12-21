import { Router, type Request, type Response } from "express";
import { cacheResponse } from "../lib/responseCache.js";
import { requirePrivyAuth } from "../middleware/privyAuth.js";
import { assertWalletOwnedByUser } from "../controllers/withdrawalController.js";

const router = Router();

const LULO_BASE_URL = "https://api.lulo.fi";
const LULO_TIMEOUT_MS = 10_000;
const MAX_PRIORITY_FEE = 5_000_000;

async function ensureWalletOwned(
  req: Request,
  res: Response,
  owner: string,
): Promise<boolean> {
  try {
    const owned = await assertWalletOwnedByUser(req.privyUserId, owner);
    if (!owned) {
      res.status(403).json({ error: "Forbidden: wallet does not belong to authenticated user" });
      return false;
    }
    return true;
  } catch (err) {
    console.error("[LuloProxy] Ownership check failed:", err);
    res.status(500).json({ error: "Internal server error" });
    return false;
  }
}

let lastKnownPoolsJson: string | null = null;
let lastKnownPoolsAt = 0;

const ALLOWED_GENERATE_ACTIONS = new Set([
  "deposit",
  "withdrawProtected",
  "initiateRegularWithdraw",
  "completeRegularWithdrawal",
]);

function getLuloApiKey(): string {
  return (process.env.LULO_API_KEY || process.env.VITE_LULO_API_KEY || "").trim();
}

async function proxyLulo(
  url: string,
  init: RequestInit,
  res: Response,
): Promise<void> {
  const apiKey = getLuloApiKey();
  if (!apiKey) {
    res.status(503).json({ error: "Lulo API key is not configured on the server." });
    return;
  }

  try {
    const headers = new Headers(init.headers);
    headers.set("x-api-key", apiKey);
    if (!headers.has("Content-Type") && init.body) {
      headers.set("Content-Type", "application/json");
    }

    const upstream = await fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(LULO_TIMEOUT_MS),
    });
    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
    res.send(text);
  } catch (err) {
    console.error("[LuloProxy] Upstream request failed:", err);
    res.status(502).json({ error: "Failed to reach Lulo API" });
  }
}

// Public pool APYs (cached 60s, with last-known-good fallback on upstream timeout)
router.get("/pools", cacheResponse(60_000), async (_req: Request, res: Response) => {
  const apiKey = getLuloApiKey();
  if (!apiKey) {
    res.status(503).json({ error: "Lulo API key is not configured on the server." });
    return;
  }

  try {
    const upstream = await fetch(`${LULO_BASE_URL}/v1/pool.getPools`, {
      method: "GET",
      headers: { "x-api-key": apiKey },
      signal: AbortSignal.timeout(LULO_TIMEOUT_MS),
    });
    const text = await upstream.text();
    if (upstream.ok) {
      lastKnownPoolsJson = text;
      lastKnownPoolsAt = Date.now();
    }
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
    res.send(text);
  } catch (err) {
    console.error("[LuloProxy] /pools upstream request failed:", err);
    if (lastKnownPoolsJson && Date.now() - lastKnownPoolsAt < 6 * 60 * 60 * 1000) {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("X-Lulo-Cache", "stale");
      res.status(200).send(lastKnownPoolsJson);
      return;
    }
    res.status(502).json({ error: "Lulo API is temporarily unreachable" });
  }
});

// User account summary
router.get("/account", requirePrivyAuth, async (req: Request, res: Response) => {
  const owner = typeof req.query.owner === "string" ? req.query.owner.trim() : "";
  if (!owner) {
    res.status(400).json({ error: "owner query parameter is required" });
    return;
  }
  if (!(await ensureWalletOwned(req, res, owner))) return;
  await proxyLulo(
    `${LULO_BASE_URL}/v1/account.getAccount?owner=${encodeURIComponent(owner)}`,
    { method: "GET" },
    res,
  );
});

// User pending regular withdrawals
router.get("/pending-withdrawals", requirePrivyAuth, async (req: Request, res: Response) => {
  const owner = typeof req.query.owner === "string" ? req.query.owner.trim() : "";
  if (!owner) {
    res.status(400).json({ error: "owner query parameter is required" });
    return;
  }
  if (!(await ensureWalletOwned(req, res, owner))) return;
  await proxyLulo(
    `${LULO_BASE_URL}/v1/account.withdrawals.listPendingWithdrawals?owner=${encodeURIComponent(owner)}`,
    { method: "GET" },
    res,
  );
});

// Generate unsigned Lulo transactions (deposit / withdraw / complete)
router.post("/generate/:action", requirePrivyAuth, async (req: Request, res: Response) => {
  const action = req.params.action;
  if (!ALLOWED_GENERATE_ACTIONS.has(action)) {
    res.status(400).json({ error: `Unsupported Lulo action: ${action}` });
    return;
  }

  const owner = typeof req.body?.owner === "string" ? req.body.owner.trim() : "";
  if (!owner) {
    res.status(400).json({ error: "owner is required in request body" });
    return;
  }
  if (!(await ensureWalletOwned(req, res, owner))) return;

  let priorityFee = "";
  if (req.query.priorityFee !== undefined) {
    const rawFee =
      typeof req.query.priorityFee === "string" ? req.query.priorityFee.trim() : "";
    if (!/^\d+$/.test(rawFee)) {
      res.status(400).json({ error: `priorityFee must be an integer between 0 and ${MAX_PRIORITY_FEE}` });
      return;
    }
    const parsedFee = Number(rawFee);
    if (!Number.isSafeInteger(parsedFee) || parsedFee < 0 || parsedFee > MAX_PRIORITY_FEE) {
      res.status(400).json({ error: `priorityFee must be an integer between 0 and ${MAX_PRIORITY_FEE}` });
      return;
    }
    priorityFee = `?priorityFee=${parsedFee}`;
  }

  await proxyLulo(
    `${LULO_BASE_URL}/v1/generate.transactions.${action}${priorityFee}`,
    {
      method: "POST",
      body: JSON.stringify(req.body ?? {}),
    },
    res,
  );
});

export default router;

