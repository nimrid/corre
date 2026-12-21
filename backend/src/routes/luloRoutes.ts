import { Router, type Request, type Response } from "express";
import { cacheResponse } from "../lib/responseCache.js";
import { requirePrivyAuth } from "../middleware/privyAuth.js";

const router = Router();

const LULO_BASE_URL = "https://api.lulo.fi";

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

    const upstream = await fetch(url, { ...init, headers });
    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
    res.send(text);
  } catch (err) {
    console.error("[LuloProxy] Upstream request failed:", err);
    res.status(502).json({ error: "Failed to reach Lulo API" });
  }
}

// Public pool APYs (cached 60s)
router.get("/pools", cacheResponse(60_000), async (_req: Request, res: Response) => {
  await proxyLulo(`${LULO_BASE_URL}/v1/pool.getPools`, { method: "GET" }, res);
});

// User account summary
router.get("/account", requirePrivyAuth, async (req: Request, res: Response) => {
  const owner = typeof req.query.owner === "string" ? req.query.owner.trim() : "";
  if (!owner) {
    res.status(400).json({ error: "owner query parameter is required" });
    return;
  }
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

  const priorityFee =
    typeof req.query.priorityFee === "string" && req.query.priorityFee.trim()
      ? `?priorityFee=${encodeURIComponent(req.query.priorityFee.trim())}`
      : "";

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

