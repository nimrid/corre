import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";

const router = Router();

const rpcLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "RPC rate limit exceeded. Please slow down." },
});

router.use(rpcLimiter);

const ALLOWED_METHODS = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getBalance",
  "getTokenAccountBalance",
  "getTokenAccountsByOwner",
  "getParsedTokenAccountsByOwner",
  "getParsedAccountInfo",
  "getProgramAccounts",
  "getLatestBlockhash",
  "getRecentBlockhash",
  "getFeeForMessage",
  "getMinimumBalanceForRentExemption",
  "getSlot",
  "getBlockHeight",
  "getEpochInfo",
  "getVersion",
  "getHealth",
  "getSignatureStatuses",
  "getTransaction",
  "getParsedTransaction",
  "getSignaturesForAddress",
  "simulateTransaction",
  "sendTransaction",
  "isBlockhashValid",
  "getRecentPrioritizationFees",
  "getTokenSupply",
  "getTokenLargestAccounts",
  "getAssetsByOwner",
  "getAsset",
  "getAssetBatch",
]);

const CACHE_TTL_MS: Record<string, number> = {
  getParsedTokenAccountsByOwner: 15_000,
  getTokenAccountsByOwner: 15_000,
  getBalance: 15_000,
  getTokenAccountBalance: 15_000,
  getAccountInfo: 15_000,
  getMultipleAccounts: 15_000,
  getParsedAccountInfo: 15_000,
  getAssetsByOwner: 30_000,
  getAsset: 30_000,
  getAssetBatch: 30_000,
  getLatestBlockhash: 4_000,
  getSlot: 4_000,
  getBlockHeight: 4_000,
  getMinimumBalanceForRentExemption: 60_000,
  getVersion: 60_000,
  getEpochInfo: 30_000,
};

interface CacheEntry {
  result: unknown;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 500;
const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function cleanUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.replace(/^['"]|['"]$/g, "").trim();
  if (!trimmed || (!trimmed.startsWith("http://") && !trimmed.startsWith("https://"))) {
    return null;
  }
  return trimmed;
}

function getSolanaRpcCandidates(): string[] {
  const candidates = [
    cleanUrl(process.env.SOLANA_RPC_URL),
    cleanUrl(process.env.HELIUS_RPC_URL),
    cleanUrl(process.env.VITE_SOLANA_RPC),
    cleanUrl(process.env.VITE_HELIUS_RPC_URL),
    "https://api.mainnet-beta.solana.com",
  ].filter((u): u is string => Boolean(u));

  return Array.from(new Set(candidates));
}

function getDasRpcCandidates(): string[] {
  const candidates = [
    cleanUrl(process.env.HELIUS_DAS_URL),
    cleanUrl(process.env.HELIUS_RPC_URL),
    cleanUrl(process.env.SOLANA_RPC_URL),
    cleanUrl(process.env.VITE_HELIUS_DAS_URL),
    cleanUrl(process.env.VITE_HELIUS_RPC_URL),
    cleanUrl(process.env.VITE_SOLANA_RPC),
  ].filter((u): u is string => Boolean(u));

  return Array.from(new Set(candidates));
}

function setCache(key: string, result: unknown, ttlMs: number) {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, entry] of responseCache.entries()) {
      if (entry.expiresAt <= now) {
        responseCache.delete(k);
      }
    }
    if (responseCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = responseCache.keys().next().value;
      if (oldestKey !== undefined) {
        responseCache.delete(oldestKey);
      }
    }
  }
  responseCache.set(key, { result, expiresAt: Date.now() + ttlMs });
}

async function forwardWithFailover(
  payload: unknown,
  candidates: string[]
): Promise<{ status: number; data: unknown }> {
  let lastStatus = 502;
  let lastData: unknown = {
    jsonrpc: "2.0",
    id: (payload as any)?.id ?? null,
    error: { code: -32000, message: "All upstream Solana RPC endpoints failed" },
  };

  for (const upstreamUrl of candidates) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);

      const upstreamRes = await fetch(upstreamUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeout));

      const text = await upstreamRes.text();
      let parsed: any;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }

      const isRateLimitedOrUpstreamError =
        upstreamRes.status === 429 ||
        upstreamRes.status === 402 ||
        upstreamRes.status === 403 ||
        upstreamRes.status >= 500 ||
        parsed?.error?.code === 429;

      if (isRateLimitedOrUpstreamError) {
        lastStatus = upstreamRes.status;
        lastData = {
          jsonrpc: "2.0",
          id: (payload as any)?.id ?? null,
          error: {
            code: parsed?.error?.code ?? upstreamRes.status,
            message: "Upstream RPC rate limited or unavailable",
          },
        };
        continue;
      }

      return {
        status: upstreamRes.status,
        data: parsed ?? {
          jsonrpc: "2.0",
          id: (payload as any)?.id ?? null,
          error: { code: -32603, message: "Invalid JSON response from upstream RPC" },
        },
      };
    } catch {
      lastStatus = 504;
      continue;
    }
  }

  return { status: lastStatus, data: lastData };
}

function validatePayload(body: unknown): { ok: true } | { ok: false; reason: string } {
  if (!body || typeof body !== "object") {
    return { ok: false, reason: "Invalid JSON-RPC payload" };
  }

  const items = Array.isArray(body) ? body : [body];
  if (items.length === 0 || items.length > 20) {
    return { ok: false, reason: "Batch size out of bounds" };
  }

  for (const item of items) {
    if (!item || typeof item !== "object" || typeof (item as any).method !== "string") {
      return { ok: false, reason: "Missing JSON-RPC method" };
    }
    if (!ALLOWED_METHODS.has((item as any).method)) {
      return { ok: false, reason: `Method not allowed: ${(item as any).method}` };
    }
  }

  return { ok: true };
}

async function handleRpcProxy(
  req: Request,
  res: Response,
  candidates: string[],
  namespace: string
) {
  const validation = validatePayload(req.body);
  if (!validation.ok) {
    res.status(400).json({
      jsonrpc: "2.0",
      id: (req.body as any)?.id ?? null,
      error: { code: -32600, message: validation.reason },
    });
    return;
  }

  if (candidates.length === 0) {
    res.status(503).json({
      jsonrpc: "2.0",
      id: (req.body as any)?.id ?? null,
      error: { code: -32000, message: "No Solana RPC endpoint configured on server" },
    });
    return;
  }

  // Single cacheable read-only JSON-RPC call
  if (!Array.isArray(req.body)) {
    const { id, method, params } = req.body as {
      id?: string | number | null;
      method: string;
      params?: unknown;
    };
    const ttl = CACHE_TTL_MS[method];

    if (ttl) {
      const cacheKey = `${namespace}:${method}:${JSON.stringify(params ?? null)}`;
      const cached = responseCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.status(200).json({
          jsonrpc: "2.0",
          id: id ?? 1,
          result: cached.result,
        });
        return;
      }

      let pending = inFlightRequests.get(cacheKey);
      if (!pending) {
        pending = forwardWithFailover(
          { jsonrpc: "2.0", id: 1, method, params },
          candidates
        ).finally(() => {
          inFlightRequests.delete(cacheKey);
        });
        inFlightRequests.set(cacheKey, pending);
      }

      const upstream = (await pending) as { status: number; data: any };
      if (upstream.status === 200 && upstream.data && !upstream.data.error && "result" in upstream.data) {
        setCache(cacheKey, upstream.data.result, ttl);
        res.status(200).json({
          jsonrpc: "2.0",
          id: id ?? 1,
          result: upstream.data.result,
        });
        return;
      }

      res.status(upstream.status).json({
        ...(typeof upstream.data === "object" && upstream.data ? upstream.data : {}),
        id: id ?? 1,
      });
      return;
    }
  }

  const upstream = await forwardWithFailover(req.body, candidates);
  res.status(upstream.status).json(upstream.data);
}

const ALLOWED_EVM_METHODS = new Set([
  "eth_getBalance",
  "eth_call",
  "eth_chainId",
  "eth_blockNumber",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
  "eth_estimateGas",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_getTransactionByHash",
  "eth_getBlockByNumber",
  "eth_getCode",
  "eth_sendRawTransaction",
]);

function getArcRpcCandidates(): string[] {
  const candidates = [
    cleanUrl(process.env.ARC_RPC),
    cleanUrl(process.env.VITE_ARC_RPC),
    "https://rpc.mainnet.arc.io",
  ].filter((u): u is string => Boolean(u));

  return Array.from(new Set(candidates));
}

router.post("/solana", async (req, res) => {
  await handleRpcProxy(req, res, getSolanaRpcCandidates(), "solana");
});

router.post("/solana/das", async (req, res) => {
  await handleRpcProxy(req, res, getDasRpcCandidates(), "das");
});

router.post("/arc", async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== "object") {
    res.status(400).json({ error: "Invalid JSON-RPC payload" });
    return;
  }
  const items = Array.isArray(body) ? body : [body];
  if (items.length === 0 || items.length > 20) {
    res.status(400).json({
      jsonrpc: "2.0",
      id: (body as any)?.id ?? null,
      error: { code: -32600, message: "Batch size out of bounds" },
    });
    return;
  }
  for (const item of items) {
    if (!item || typeof item.method !== "string" || !ALLOWED_EVM_METHODS.has(item.method)) {
      res.status(403).json({
        jsonrpc: "2.0",
        id: item?.id ?? null,
        error: { code: -32601, message: `Method not allowed: ${String(item?.method ?? "")}` },
      });
      return;
    }
  }
  const upstream = await forwardWithFailover(body, getArcRpcCandidates());
  res.status(upstream.status).json(upstream.data);
});

export default router;

