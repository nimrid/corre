import bs58 from "bs58";
import {
  createKeyPairSignerFromBytes,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getTransactionDecoder,
  partiallySignTransaction,
  type KeyPairSigner,
} from "@solana/kit";

const SUNRISE_API_BASE = "https://api.sunrise.xyz";
const JUP_PRICE_V3_BASE = "https://api.jup.ag/price/v3";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface SunriseTokenRaw {
  chain: string;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  platform: string;
  assetClass: string;
  issuer: string | null;
  icon: string | null;
  tokenProgram: string | null;
}

export interface SunriseStockExchange {
  marketIdentifierCode: string;
  name: string;
}

export interface SunriseEarningsEps {
  reported: number | null;
  estimated: number | null;
  surpriseAmount: number | null;
  surprisePercent: number | null;
}

export interface SunriseEarningsEntry {
  fiscalPeriodEndDate: string;
  reportDate: string;
  reportSession: "pre-market" | "post-market" | "during-market" | "unknown" | string;
  eps: SunriseEarningsEps;
}

export interface SunriseDividendEntry {
  exDividendDate: string;
  declarationDate?: string | null;
  recordDate?: string | null;
  paymentDate?: string | null;
  amountPerShare: number;
}

export interface SunriseSharesOutstanding {
  date: string;
  basic: number | null;
  diluted: number | null;
}

export interface SunriseStockFundamentals {
  ticker: string;
  currency: string | null;
  exchange: SunriseStockExchange | null;
  marketCap?: number | null;
  earnings?: SunriseEarningsEntry[] | null;
  dividends?: SunriseDividendEntry[] | null;
  shares?: {
    outstanding?: SunriseSharesOutstanding | null;
  } | null;
}

export interface EnrichedSunriseToken extends SunriseTokenRaw {
  displayName: string;
  usdPrice: number | null;
  priceSource: "backpack" | "estimated" | "dex" | null;
  marketCap: number | null;
  priceUpdatedAt: string | null;
}

export interface EnrichedSunriseTokenDetail extends EnrichedSunriseToken {
  stock: SunriseStockFundamentals | null;
}

export interface SunriseQuoteRequest {
  fromToken: string;
  toToken: string;
  fromAmount: string;
  fromAddress?: string;
  toAddress?: string;
  sponsorGas?: boolean;
}

export interface SunriseUnavailableRoute {
  routeName: string;
  code: string;
  message: string;
}

export interface SunriseIntegratorFee {
  recipient: string;
  bps: number;
}

export interface SunriseQuoteItem {
  quoteId: string;
  routeName: string;
  fromToken: string;
  toToken: string;
  fromAmount: string;
  toAmount: string;
  providerRequestId?: string;
  unsignedTransaction?: string;
  estimatedDurationMs?: number;
  expiresAt?: string;
  integratorFee?: SunriseIntegratorFee;
  [key: string]: unknown;
}

export interface SunriseQuoteResponseData {
  quote: (SunriseQuoteItem & {
    transactionToSign?: string;
    signedBySponsor: boolean;
    sponsorAddress?: string;
  }) | null;
  quotes: SunriseQuoteItem[];
  unavailableRoutes: SunriseUnavailableRoute[];
  integratorFeeApplied: boolean;
  requestId?: string;
}

export interface SunriseExecuteRequest {
  quoteId: string;
  routeName: string;
  providerRequestId?: string;
  signedTransaction: string;
}

export class SunriseApiError extends Error {
  status: number;
  code: string;
  requestId?: string;
  details?: unknown;

  constructor(
    message: string,
    status: number,
    code = "sunrise_error",
    requestId?: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "SunriseApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

// ── Helpers & Caches ──────────────────────────────────────────────────────────

function getApiKey(): string {
  const key = process.env.SUNRISE_API_KEY?.trim();
  if (!key) {
    throw new SunriseApiError(
      "SUNRISE_API_KEY is not configured on the server",
      500,
      "missing_api_key",
    );
  }
  return key;
}

function getHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${getApiKey()}`,
    "Content-Type": "application/json",
  };
}

let warnedFeeBpsFormat = false;
function getIntegratorFeeConfig(): { wallet: string; bps: number } | null {
  const wallet = process.env.SUNRISE_FEE_WALLET?.trim();
  const rawBps = process.env.SUNRISE_FEE_BPS?.trim();
  if (!wallet || !rawBps) return null;

  const parsed = Number(rawBps);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;

  // Sunrise expects integer basis points (0..100, e.g. 50 = 0.50%).
  // If configured as a decimal fraction < 1 (e.g. 0.5 meaning 0.5%), convert to bps.
  let bps: number;
  if (parsed > 0 && parsed < 1) {
    bps = Math.round(parsed * 100);
    if (!warnedFeeBpsFormat) {
      warnedFeeBpsFormat = true;
      console.warn(
        `[Sunrise] SUNRISE_FEE_BPS="${rawBps}" looks like a percentage; converting to ${bps} bps (integer). Update SUNRISE_FEE_BPS=${bps} in backend/.env.`,
      );
    }
  } else {
    bps = Math.round(parsed);
  }

  bps = Math.max(0, Math.min(100, bps));
  if (bps === 0) return null;

  return { wallet, bps };
}

// Cache whether integrator fees returned integrator_fee_unavailable (retry every 5 min)
let integratorFeeDisabledUntil = 0;

// Lazy sponsor KeyPairSigner (reuses FEE_PAYER_PRIVATE_KEY from backend/.env)
let sponsorSignerPromise: Promise<KeyPairSigner | null> | null = null;

export async function getSponsorSigner(): Promise<KeyPairSigner | null> {
  if (sponsorSignerPromise) return sponsorSignerPromise;

  sponsorSignerPromise = (async () => {
    const rawKey = process.env.FEE_PAYER_PRIVATE_KEY?.trim();
    if (!rawKey) return null;
    try {
      const secretBytes = bs58.decode(rawKey);
      return await createKeyPairSignerFromBytes(secretBytes);
    } catch (err) {
      console.error("[Sunrise] Failed to initialize sponsor signer from FEE_PAYER_PRIVATE_KEY:", err);
      return null;
    }
  })();

  return sponsorSignerPromise;
}

async function partiallySignWithSponsor(
  unsignedTransactionBase64: string,
  sponsor: KeyPairSigner,
): Promise<string> {
  const txBytes = getBase64Encoder().encode(unsignedTransactionBase64);
  const transaction = getTransactionDecoder().decode(txBytes);

  const [feePayer] = Object.keys(transaction.signatures);
  if (feePayer !== sponsor.address) {
    throw new SunriseApiError(
      "Quote transaction does not name the configured sponsor wallet as its fee payer",
      500,
      "sponsor_mismatch",
    );
  }

  const sponsored = await partiallySignTransaction([sponsor.keyPair], transaction);
  return getBase64EncodedWireTransaction(sponsored);
}

export function cleanBackpackStockName(rawName: string): string {
  return rawName
    .replace(/\s*[-–—]\s*Backpack Securities\s*$/i, "")
    .trim();
}

// ── Price Enrichment via Jupiter Price V3 ─────────────────────────────────────

interface JupPriceEntry {
  usdPrice?: number;
  liquidity?: number;
  stockData?: {
    id?: string;
    price?: number;
    mcap?: number;
    updatedAt?: string;
  };
}

async function fetchJupPrices(mints: string[]): Promise<Record<string, JupPriceEntry>> {
  const jupKey = process.env.JUP_API_KEY?.trim() || process.env.VITE_JUP_API_KEY?.trim();
  if (!jupKey || mints.length === 0) return {};

  const chunks: string[][] = [];
  for (let i = 0; i < mints.length; i += 50) {
    chunks.push(mints.slice(i, i + 50));
  }

  const results = await Promise.allSettled(
    chunks.map(async (chunk) => {
      const res = await fetch(`${JUP_PRICE_V3_BASE}?ids=${encodeURIComponent(chunk.join(","))}`, {
        headers: { "x-api-key": jupKey },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return {};
      return (await res.json()) as Record<string, JupPriceEntry>;
    }),
  );

  const merged: Record<string, JupPriceEntry> = {};
  for (const r of results) {
    if (r.status === "fulfilled" && r.value && typeof r.value === "object") {
      Object.assign(merged, r.value);
    }
  }
  return merged;
}

// ── In-memory caches ──────────────────────────────────────────────────────────

let cachedTokenList: { data: EnrichedSunriseToken[]; expiresAt: number } | null = null;
const tokenDetailCache = new Map<string, { data: EnrichedSunriseTokenDetail; expiresAt: number }>();

const LIST_CACHE_TTL_MS = 60_000;
const DETAIL_CACHE_TTL_MS = 60_000;

// ── Public API Methods ────────────────────────────────────────────────────────

/**
 * Fetches all Backpack Securities tokens listed on Sunrise (handling pagination),
 * enriches them with real-time Backpack equity prices & market caps via Jupiter Price V3,
 * and sorts major priced stocks first.
 */
export async function listSunriseStocks(forceRefresh = false): Promise<EnrichedSunriseToken[]> {
  if (!forceRefresh && cachedTokenList && Date.now() < cachedTokenList.expiresAt) {
    return cachedTokenList.data;
  }

  const headers = getHeaders();
  const allTokens: SunriseTokenRaw[] = [];
  let cursor: string | null = null;

  do {
    const url = new URL(`${SUNRISE_API_BASE}/v1/tokens`);
    url.searchParams.set("issuer", "backpack_securities");
    if (cursor) url.searchParams.set("cursor", cursor);

    const res = await fetch(url.toString(), {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    const payload: any = await res.json().catch(() => null);

    if (!res.ok || !payload?.success) {
      throw new SunriseApiError(
        payload?.error?.message ?? `Failed to load Sunrise tokens (${res.status})`,
        res.status,
        payload?.error?.code ?? "sunrise_tokens_failed",
        payload?.requestId,
        payload?.error?.details,
      );
    }

    const pageTokens: SunriseTokenRaw[] = Array.isArray(payload.data?.tokens)
      ? payload.data.tokens
      : [];
    allTokens.push(...pageTokens);
    cursor = payload.data?.pagination?.nextCursor ?? null;
  } while (cursor);

  const mints = allTokens.map((t) => t.address);
  const priceMap = await fetchJupPrices(mints);

  const enriched: EnrichedSunriseToken[] = allTokens.map((t) => {
    const p = priceMap[t.address];
    const stockPrice =
      typeof p?.stockData?.price === "number" && Number.isFinite(p.stockData.price)
        ? p.stockData.price
        : null;
    // Only trust DEX usdPrice if liquidity is meaningful (>= $1,000) to avoid distorted thin pools
    const dexPrice =
      typeof p?.usdPrice === "number" &&
      Number.isFinite(p.usdPrice) &&
      (p.liquidity ?? 0) >= 1000
        ? p.usdPrice
        : null;

    const usdPrice = stockPrice ?? dexPrice;
    const priceSource: EnrichedSunriseToken["priceSource"] =
      stockPrice != null ? "backpack" : dexPrice != null ? "dex" : null;

    const marketCap =
      typeof p?.stockData?.mcap === "number" && Number.isFinite(p.stockData.mcap)
        ? p.stockData.mcap
        : null;

    return {
      ...t,
      displayName: cleanBackpackStockName(t.name),
      usdPrice,
      priceSource,
      marketCap,
      priceUpdatedAt: p?.stockData?.updatedAt ?? null,
    };
  });

  // Sort: highest market cap first, then priced stocks, then alphabetical by symbol
  enriched.sort((a, b) => {
    const mcapA = a.marketCap ?? -1;
    const mcapB = b.marketCap ?? -1;
    if (mcapA !== mcapB) return mcapB - mcapA;
    if ((a.usdPrice != null) !== (b.usdPrice != null)) {
      return a.usdPrice != null ? -1 : 1;
    }
    return a.symbol.localeCompare(b.symbol);
  });

  cachedTokenList = {
    data: enriched,
    expiresAt: Date.now() + LIST_CACHE_TTL_MS,
  };

  return enriched;
}

/**
 * Fetches full Sunrise token metadata + stock fundamentals (marketCap, earnings,
 * dividends, shares outstanding, exchange) for a single mint address.
 */
export async function getSunriseStockByMint(
  mint: string,
  forceRefresh = false,
): Promise<EnrichedSunriseTokenDetail> {
  const cached = tokenDetailCache.get(mint);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const headers = getHeaders();
  const [tokenRes, priceMap] = await Promise.all([
    fetch(`${SUNRISE_API_BASE}/v1/tokens/${encodeURIComponent(mint)}`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    }),
    fetchJupPrices([mint]),
  ]);

  const payload: any = await tokenRes.json().catch(() => null);
  if (!tokenRes.ok || !payload?.success || !payload?.data?.token) {
    throw new SunriseApiError(
      payload?.error?.message ?? `Failed to fetch token ${mint} (${tokenRes.status})`,
      tokenRes.status,
      payload?.error?.code ?? "sunrise_token_not_found",
      payload?.requestId,
      payload?.error?.details,
    );
  }

  const raw = payload.data.token as SunriseTokenRaw & { stock?: SunriseStockFundamentals | null };
  const stock = raw.stock ?? null;
  const p = priceMap[mint];

  const stockPrice =
    typeof p?.stockData?.price === "number" && Number.isFinite(p.stockData.price)
      ? p.stockData.price
      : null;

  const marketCap =
    typeof stock?.marketCap === "number" && Number.isFinite(stock.marketCap)
      ? stock.marketCap
      : typeof p?.stockData?.mcap === "number" && Number.isFinite(p.stockData.mcap)
        ? p.stockData.mcap
        : null;

  // Fallback implied share price = marketCap / basic shares outstanding when live quote price absent
  const basicShares = stock?.shares?.outstanding?.basic ?? stock?.shares?.outstanding?.diluted ?? null;
  const impliedPrice =
    marketCap != null && basicShares != null && basicShares > 0
      ? marketCap / basicShares
      : null;

  const dexPrice =
    typeof p?.usdPrice === "number" &&
    Number.isFinite(p.usdPrice) &&
    (p.liquidity ?? 0) >= 1000
      ? p.usdPrice
      : null;

  const usdPrice = stockPrice ?? impliedPrice ?? dexPrice;
  const priceSource: EnrichedSunriseToken["priceSource"] =
    stockPrice != null
      ? "backpack"
      : impliedPrice != null
        ? "estimated"
        : dexPrice != null
          ? "dex"
          : null;

  const detail: EnrichedSunriseTokenDetail = {
    chain: raw.chain,
    address: raw.address,
    symbol: raw.symbol,
    name: raw.name,
    displayName: cleanBackpackStockName(raw.name),
    decimals: raw.decimals,
    platform: raw.platform,
    assetClass: raw.assetClass,
    issuer: raw.issuer,
    icon: raw.icon,
    tokenProgram: raw.tokenProgram,
    usdPrice,
    priceSource,
    marketCap,
    priceUpdatedAt: p?.stockData?.updatedAt ?? null,
    stock,
  };

  tokenDetailCache.set(mint, {
    data: detail,
    expiresAt: Date.now() + DETAIL_CACHE_TTL_MS,
  });

  return detail;
}

/**
 * Requests a Sunrise quote. Applies configured integrator fee (with automatic fallback
 * if integrator fees aren't yet activated on the API key) and server-side gas sponsorship
 * (partially signing the quote's unsignedTransaction with the sponsor keypair).
 */
export async function getSunriseQuote(
  req: SunriseQuoteRequest,
): Promise<SunriseQuoteResponseData> {
  const headers = getHeaders();
  const feeConfig = getIntegratorFeeConfig();
  const sponsor = req.sponsorGas ? await getSponsorSigner() : null;
  const canSponsor = Boolean(sponsor && req.fromAddress && sponsor.address !== req.fromAddress);

  const buildBody = (includeFee: boolean, includeSponsor: boolean) => {
    const body: Record<string, unknown> = {
      fromToken: req.fromToken,
      toToken: req.toToken,
      fromAmount: req.fromAmount,
    };
    if (req.fromAddress) body.fromAddress = req.fromAddress;
    if (req.toAddress) body.toAddress = req.toAddress;
    if (includeSponsor && sponsor) {
      body.feePayerAddress = sponsor.address;
    }
    if (includeFee && feeConfig) {
      body.integratorFeeBps = feeConfig.bps;
      body.integratorFeeRecipientAddress = feeConfig.wallet;
    }
    return body;
  };

  let tryFee = Boolean(feeConfig && Date.now() >= integratorFeeDisabledUntil);
  let res = await fetch(`${SUNRISE_API_BASE}/v1/quotes`, {
    method: "POST",
    headers,
    body: JSON.stringify(buildBody(tryFee, canSponsor)),
    signal: AbortSignal.timeout(15_000),
  });
  let payload: any = await res.json().catch(() => null);

  // Automatic fallback if integrator fees aren't enabled yet on this API key
  if (
    tryFee &&
    (!res.ok || !payload?.success) &&
    payload?.error?.code === "integrator_fee_unavailable"
  ) {
    console.warn("[Sunrise] Integrator fees unavailable on API key; retrying quote without fee.");
    integratorFeeDisabledUntil = Date.now() + 5 * 60_000;
    tryFee = false;
    res = await fetch(`${SUNRISE_API_BASE}/v1/quotes`, {
      method: "POST",
      headers,
      body: JSON.stringify(buildBody(false, canSponsor)),
      signal: AbortSignal.timeout(15_000),
    });
    payload = await res.json().catch(() => null);
  }

  if (!res.ok || !payload?.success) {
    throw new SunriseApiError(
      payload?.error?.message ?? `Failed to get Sunrise quote (${res.status})`,
      res.status,
      payload?.error?.code ?? "sunrise_quote_failed",
      payload?.requestId,
      payload?.error?.details,
    );
  }

  const quotes: SunriseQuoteItem[] = Array.isArray(payload.data?.quotes)
    ? payload.data.quotes
    : [];
  const unavailableRoutes: SunriseUnavailableRoute[] = Array.isArray(
    payload.data?.unavailableRoutes,
  )
    ? payload.data.unavailableRoutes
    : [];

  // Prefer rfq-fill route for tokenized stocks, otherwise best quote returned
  const selected =
    quotes.find((q) => q.routeName === "rfq-fill") ?? quotes[0] ?? null;

  if (!selected) {
    return {
      quote: null,
      quotes,
      unavailableRoutes,
      integratorFeeApplied: false,
      requestId: payload.requestId,
    };
  }

  let transactionToSign = selected.unsignedTransaction;
  let signedBySponsor = false;
  let sponsorAddress: string | undefined;

  if (canSponsor && sponsor && selected.unsignedTransaction && selected.routeName === "rfq-fill") {
    transactionToSign = await partiallySignWithSponsor(selected.unsignedTransaction, sponsor);
    signedBySponsor = true;
    sponsorAddress = sponsor.address;
  }

  return {
    quote: {
      ...selected,
      transactionToSign,
      signedBySponsor,
      sponsorAddress,
    },
    quotes,
    unavailableRoutes,
    integratorFeeApplied: Boolean(selected.integratorFee && selected.integratorFee.bps > 0),
    requestId: payload.requestId,
  };
}

/**
 * Proxies POST /v1/execute to Sunrise.
 * Preserves Sunrise HTTP status & error code so clients can handle 409 (requote),
 * 410 (execution_expired -> check /orders), and 429/5xx (retry same signed tx).
 */
export async function executeSunriseQuote(req: SunriseExecuteRequest): Promise<{
  statusCode: number;
  retryAfter?: string | null;
  payload: any;
}> {
  const headers = getHeaders();
  const body: Record<string, unknown> = {
    quoteId: req.quoteId,
    routeName: req.routeName,
    signedTransaction: req.signedTransaction,
  };
  if (req.providerRequestId) {
    body.providerRequestId = req.providerRequestId;
  }

  const res = await fetch(`${SUNRISE_API_BASE}/v1/execute`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const payload: any = await res.json().catch(() => ({
    success: false,
    error: { code: "bad_gateway", message: `Upstream returned HTTP ${res.status}` },
  }));

  return {
    statusCode: res.status,
    retryAfter: res.headers.get("Retry-After"),
    payload,
  };
}

/**
 * Lists RFQ order history for a Solana wallet.
 */
export async function listSunriseOrders(params: {
  walletAddress: string;
  status?: string;
  cursor?: string;
}): Promise<any> {
  const headers = getHeaders();
  const url = new URL(`${SUNRISE_API_BASE}/v1/orders`);
  url.searchParams.set("walletAddress", params.walletAddress);
  if (params.status) url.searchParams.set("status", params.status);
  if (params.cursor) url.searchParams.set("cursor", params.cursor);

  const res = await fetch(url.toString(), {
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  const payload: any = await res.json().catch(() => null);

  if (!res.ok || !payload?.success) {
    throw new SunriseApiError(
      payload?.error?.message ?? `Failed to list Sunrise orders (${res.status})`,
      res.status,
      payload?.error?.code ?? "sunrise_orders_failed",
      payload?.requestId,
      payload?.error?.details,
    );
  }

  return payload.data;
}

/**
 * Looks up a single RFQ order by its open/fill/cancel transaction signature.
 */
export async function getSunriseOrderByTx(txHash: string): Promise<any> {
  const headers = getHeaders();
  const res = await fetch(`${SUNRISE_API_BASE}/v1/orders/${encodeURIComponent(txHash)}`, {
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  const payload: any = await res.json().catch(() => null);

  if (!res.ok || !payload?.success) {
    throw new SunriseApiError(
      payload?.error?.message ?? `Failed to get Sunrise order (${res.status})`,
      res.status,
      payload?.error?.code ?? "sunrise_order_not_found",
      payload?.requestId,
      payload?.error?.details,
    );
  }

  return payload.data;
}

