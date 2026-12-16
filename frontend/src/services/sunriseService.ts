import { apiFetch } from "@/services/apiClient";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// ── Types ─────────────────────────────────────────────────────────────────────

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

export interface SunriseStockItem {
  chain: string;
  address: string;
  symbol: string;
  name: string;
  displayName: string;
  decimals: number;
  platform: string;
  assetClass: string;
  issuer: string | null;
  icon: string | null;
  tokenProgram: string | null;
  usdPrice: number | null;
  priceSource: "backpack" | "estimated" | "dex" | null;
  marketCap: number | null;
  priceUpdatedAt: string | null;
}

export interface SunriseStockDetail extends SunriseStockItem {
  stock: SunriseStockFundamentals | null;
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
  transactionToSign?: string;
  signedBySponsor: boolean;
  sponsorAddress?: string;
  estimatedDurationMs?: number;
  expiresAt?: string;
  integratorFee?: SunriseIntegratorFee;
}

export interface SunriseQuoteResponse {
  quote: SunriseQuoteItem | null;
  quotes: SunriseQuoteItem[];
  unavailableRoutes: SunriseUnavailableRoute[];
  integratorFeeApplied: boolean;
  sponsorshipReason?: string;
  requestId?: string;
}

export type SunriseOrderStatus =
  | "PENDING"
  | "OPEN"
  | "FILLED"
  | "PARTIALLY_FILLED"
  | "CANCELLED"
  | "REFUNDED"
  | "FAILED";

export interface SunriseOrderDetails {
  openTxHash?: string;
  fillTxHash?: string;
  cancelTxHash?: string;
  refundTxHash?: string;
  deliveredAmountRaw?: string;
  returnedAmountRaw?: string;
}

export interface SunriseOrderItem {
  orderId: string;
  type: string;
  status: SunriseOrderStatus;
  details: SunriseOrderDetails;
}

export interface SunriseExecuteResponse {
  status: "SUBMITTED" | "CONFIRMED" | string;
  done: boolean;
  txHash?: string;
  orders?: SunriseOrderItem[];
}

export interface MarketSessionInfo {
  isOpen: boolean;
  session: "regular" | "pre-market" | "post-market" | "overnight" | "closed";
  label: string;
  sublabel: string;
}

// ── In-memory client cache ────────────────────────────────────────────────────

let clientTokensCache: { data: SunriseStockItem[]; expiresAt: number } | null = null;
const CLIENT_CACHE_TTL_MS = 60_000;

// ── API Calls ─────────────────────────────────────────────────────────────────

export async function fetchSunriseStocks(forceRefresh = false): Promise<SunriseStockItem[]> {
  if (!forceRefresh && clientTokensCache && Date.now() < clientTokensCache.expiresAt) {
    return clientTokensCache.data;
  }

  const path = forceRefresh ? "/sunrise/tokens?refresh=true" : "/sunrise/tokens";
  const res = await apiFetch(path, { method: "GET" });
  const payload = await res.json().catch(() => null);

  if (!res.ok || !payload?.success) {
    throw new Error(payload?.error?.message ?? `Failed to load Sunrise stocks (${res.status})`);
  }

  const tokens: SunriseStockItem[] = Array.isArray(payload.data?.tokens)
    ? payload.data.tokens
    : [];

  clientTokensCache = {
    data: tokens,
    expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
  };

  return tokens;
}

export async function fetchSunriseStockByMint(
  mint: string,
  forceRefresh = false,
): Promise<SunriseStockDetail> {
  const path = `/sunrise/tokens/${encodeURIComponent(mint)}${forceRefresh ? "?refresh=true" : ""}`;
  const res = await apiFetch(path, { method: "GET" });
  const payload = await res.json().catch(() => null);

  if (!res.ok || !payload?.success || !payload?.data?.token) {
    throw new Error(payload?.error?.message ?? `Failed to load stock details (${res.status})`);
  }

  return payload.data.token as SunriseStockDetail;
}

export class SunriseClientError extends Error {
  status: number;
  code?: string;
  details?: { txHash?: string; fields?: string[]; [key: string]: unknown };

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: { txHash?: string; fields?: string[]; [key: string]: unknown },
  ) {
    super(message);
    this.name = "SunriseClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function requestSunriseQuote(params: {
  fromToken: string;
  toToken: string;
  fromAmount: string;
  fromAddress?: string;
  toAddress?: string;
  privyUserId?: string;
  amountUSD?: number;
  sponsorGas?: boolean;
}): Promise<SunriseQuoteResponse> {
  const res = await apiFetch("/sunrise/quotes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const payload = await res.json().catch(() => null);

  if (!res.ok || !payload?.success) {
    throw new SunriseClientError(
      payload?.error?.message ?? `Failed to get quote (${res.status})`,
      res.status,
      payload?.error?.code,
      payload?.error?.details,
    );
  }

  return payload.data as SunriseQuoteResponse;
}

export async function executeSunriseOrder(params: {
  quoteId: string;
  routeName: string;
  providerRequestId?: string;
  signedTransaction: string;
}): Promise<{
  httpStatus: number;
  retryAfterSeconds: number | null;
  success: boolean;
  data?: SunriseExecuteResponse;
  error?: {
    code?: string;
    message?: string;
    details?: { txHash?: string; fields?: string[]; [key: string]: unknown };
  };
}> {
  const res = await apiFetch("/sunrise/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const retryHeader = res.headers.get("Retry-After");
  const retryAfterSeconds = retryHeader && Number.isFinite(Number(retryHeader))
    ? Number(retryHeader)
    : null;

  const payload = await res.json().catch(() => null);
  return {
    httpStatus: res.status,
    retryAfterSeconds,
    success: Boolean(res.ok && payload?.success),
    data: payload?.data,
    error: payload?.error,
  };
}

export async function fetchSunriseOrders(params: {
  walletAddress: string;
  status?: string;
  cursor?: string;
}): Promise<{ count: number; orders: SunriseOrderItem[]; pagination: { nextCursor: string | null } }> {
  const query = new URLSearchParams({ walletAddress: params.walletAddress });
  if (params.status) query.set("status", params.status);
  if (params.cursor) query.set("cursor", params.cursor);

  const res = await apiFetch(`/sunrise/orders?${query.toString()}`, { method: "GET" });
  const payload = await res.json().catch(() => null);

  if (!res.ok || !payload?.success) {
    throw new Error(payload?.error?.message ?? `Failed to load orders (${res.status})`);
  }

  return payload.data;
}

export async function fetchSunriseOrderByTx(
  txHash: string,
): Promise<{ count: number; orders: SunriseOrderItem[] }> {
  const res = await apiFetch(`/sunrise/orders/${encodeURIComponent(txHash)}`, { method: "GET" });
  const payload = await res.json().catch(() => null);

  if (!res.ok || !payload?.success) {
    throw new Error(payload?.error?.message ?? `Failed to check order status (${res.status})`);
  }

  return payload.data;
}

// ── UI & Formatting Helpers ───────────────────────────────────────────────────

/**
 * Computes current US equities trading session for Sunrise `rfq-fill` in Eastern Time.
 * Open Sun 8:00 PM ET through Fri 8:00 PM ET (Overnight, Pre-market, Regular, Post-market).
 */
export function getUsMarketSession(now = new Date()): MarketSessionInfo {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const totalMin = hour * 60 + minute;

  // Saturday: always closed
  if (weekday === "Sat") {
    return {
      isOpen: false,
      session: "closed",
      label: "Market Closed",
      sublabel: "Opens Sun 8:00 PM ET",
    };
  }

  // Sunday: closed until 8:00 PM ET (20:00 = 1200 min)
  if (weekday === "Sun") {
    if (totalMin < 20 * 60) {
      return {
        isOpen: false,
        session: "closed",
        label: "Market Closed",
        sublabel: "Opens Sun 8:00 PM ET",
      };
    }
    return {
      isOpen: true,
      session: "overnight",
      label: "Overnight Session",
      sublabel: "24/5 RFQ trading live",
    };
  }

  // Friday after 8:00 PM ET: closed for weekend
  if (weekday === "Fri" && totalMin >= 20 * 60) {
    return {
      isOpen: false,
      session: "closed",
      label: "Market Closed",
      sublabel: "Opens Sun 8:00 PM ET",
    };
  }

  // Mon-Fri trading windows
  if (totalMin < 4 * 60) {
    return {
      isOpen: true,
      session: "overnight",
      label: "Overnight Session",
      sublabel: "8:00 PM – 4:00 AM ET",
    };
  }
  if (totalMin < 9 * 60 + 30) {
    return {
      isOpen: true,
      session: "pre-market",
      label: "Pre-Market",
      sublabel: "4:00 AM – 9:30 AM ET",
    };
  }
  if (totalMin < 16 * 60) {
    return {
      isOpen: true,
      session: "regular",
      label: "Market Open",
      sublabel: "Regular hours • 9:30 AM – 4:00 PM ET",
    };
  }
  if (totalMin < 20 * 60) {
    return {
      isOpen: true,
      session: "post-market",
      label: "After-Hours",
      sublabel: "4:00 PM – 8:00 PM ET",
    };
  }

  // Mon-Thu >= 8:00 PM ET -> Overnight
  return {
    isOpen: true,
    session: "overnight",
    label: "Overnight Session",
    sublabel: "24/5 RFQ trading live",
  };
}

export function formatExchangeShort(exchange: SunriseStockExchange | null | undefined): string | null {
  if (!exchange) return null;
  const mic = exchange.marketIdentifierCode?.toUpperCase();
  if (mic === "XNAS" || mic === "XNGS" || mic === "XNCM" || mic === "XNMS") return "NASDAQ";
  if (mic === "XNYS") return "NYSE";
  if (mic === "ARCX") return "NYSE Arca";
  if (mic === "XASE") return "NYSE American";
  if (mic === "BATS") return "CBOE BZX";
  return exchange.name || mic || null;
}

export function getTradingViewSymbol(
  ticker: string,
  exchange?: SunriseStockExchange | null,
): string {
  const cleanTicker = ticker.trim().toUpperCase();
  const mic = exchange?.marketIdentifierCode?.toUpperCase();
  let prefix = "";
  if (mic === "XNAS" || mic === "XNGS" || mic === "XNCM" || mic === "XNMS") {
    prefix = "NASDAQ:";
  } else if (mic === "XNYS") {
    prefix = "NYSE:";
  } else if (mic === "ARCX" || mic === "XASE") {
    prefix = "AMEX:";
  } else if (mic === "BATS") {
    prefix = "CBOE:";
  }
  return `${prefix}${cleanTicker}|1D`;
}

export function formatCompactUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "-";
  const abs = Math.abs(value);
  if (abs >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatCompactCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "-";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toLocaleString();
}

