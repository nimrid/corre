import { useEffect, useState } from "react";
import { apiFetch } from "@/services/apiClient";
import {
  fetchTokensAsset,
  fetchTokensPriceChart,
  type TokensEnrichedAsset,
  type PriceChartResponse,
} from "@/services/tokensService";
import {
  fetchSunriseStockByMint,
  type SunriseStockDetail,
} from "@/services/sunriseService";
import { buildTokenUrl, type TokenDetails } from "./stockDetailsUtils";

interface LegacyJupiterTokenRecord {
  id?: string;
  address?: string;
  name: string;
  symbol: string;
  icon?: string | null;
  circSupply?: number | null;
  totalSupply?: number | null;
  mcap?: number | null;
  fdv?: number | null;
  liquidity?: number | null;
  usdPrice?: number | null;
  decimals?: number | null;
  stats5m?: TokenDetails["stats5m"];
  stats1h?: TokenDetails["stats1h"];
  stats6h?: TokenDetails["stats6h"];
  stats24h?: TokenDetails["stats24h"];
  stats7d?: TokenDetails["stats7d"];
  stats30d?: TokenDetails["stats30d"];
}

/**
 * Loads stock details for a given Solana mint.
 *
 * Primary path: Sunrise API (via backend `/sunrise/tokens/:mint`) with Backpack
 * Securities fundamentals (marketCap, exchange, earnings, dividends, shares).
 *
 * Legacy fallback: If Sunrise does not list the mint (e.g. a user opening an older
 * xStock / Ondo position from their Home portfolio), falls back to Jupiter + Tokens.xyz
 * so existing holders can still view and sell legacy positions seamlessly.
 */
export function useTokenDetails(mint: string | undefined) {
  const [token, setToken] = useState<TokenDetails | null>(null);
  const [sunriseToken, setSunriseToken] = useState<SunriseStockDetail | null>(null);
  const [isSunriseToken, setIsSunriseToken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tokens.xyz enriched data (used for legacy fallback tokens)
  const [tokensAsset, setTokensAsset] = useState<TokensEnrichedAsset | null>(null);
  const [tokensPriceChart, setTokensPriceChart] = useState<PriceChartResponse | null>(null);
  const [tokensLoading, setTokensLoading] = useState(false);
  const [chartLastUpdated, setChartLastUpdated] = useState<Date | null>(null);
  const [chartRefreshing, setChartRefreshing] = useState(false);

  const latestChartPrice = tokensPriceChart?.candles?.length
    ? tokensPriceChart.candles[tokensPriceChart.candles.length - 1].close
    : null;

  // ── Primary Sunrise lookup with legacy Jupiter fallback ───────────────────
  useEffect(() => {
    if (!mint) {
      setError("No stock selected");
      setLoading(false);
      return;
    }

    let cancelled = false;

    const loadLegacyJupiter = async (isInitial: boolean) => {
      const url = buildTokenUrl(mint);
      const res = await apiFetch(url, {
        method: "GET",
      });
      if (!res.ok) {
        throw new Error(`Failed to fetch token: ${res.status}`);
      }
      const data: unknown = await res.json();
      const first =
        Array.isArray(data) && data.length > 0
          ? (data[0] as LegacyJupiterTokenRecord)
          : null;
      if (!first) {
        if (isInitial && !cancelled) {
          setError("Could not find this stock");
        }
        return;
      }

      if (cancelled) return;
      setIsSunriseToken(false);
      setSunriseToken(null);
      setToken({
        id: first.id ?? first.address ?? mint,
        address: first.address ?? mint,
        name: first.name,
        symbol: first.symbol,
        icon: first.icon ?? null,
        circSupply: typeof first.circSupply === "number" ? first.circSupply : null,
        totalSupply: typeof first.totalSupply === "number" ? first.totalSupply : null,
        mcap: typeof first.mcap === "number" ? first.mcap : null,
        fdv: typeof first.fdv === "number" ? first.fdv : null,
        liquidity: typeof first.liquidity === "number" ? first.liquidity : null,
        usdPrice: typeof first.usdPrice === "number" ? first.usdPrice : null,
        decimals: typeof first.decimals === "number" ? first.decimals : null,
        stats5m: first.stats5m,
        stats1h: first.stats1h,
        stats6h: first.stats6h,
        stats24h: first.stats24h,
        stats7d: first.stats7d,
        stats30d: first.stats30d,
      });
    };

    const fetchToken = async (isInitial = true) => {
      try {
        if (isInitial) {
          setLoading(true);
          setError(null);
        }

        try {
          const detail = await fetchSunriseStockByMint(mint, !isInitial);
          if (cancelled) return;

          setIsSunriseToken(true);
          setSunriseToken(detail);
          setToken({
            id: detail.address,
            address: detail.address,
            name: detail.displayName,
            symbol: detail.symbol,
            icon: detail.icon,
            circSupply: detail.stock?.shares?.outstanding?.basic ?? null,
            totalSupply: detail.stock?.shares?.outstanding?.diluted ?? null,
            mcap: detail.stock?.marketCap ?? detail.marketCap ?? null,
            fdv: null,
            liquidity: null,
            usdPrice: detail.usdPrice,
            decimals: detail.decimals,
          });
          return;
        } catch (sunriseErr: unknown) {
          // Only fall back to legacy Jupiter lookup if Sunrise doesn't list this mint
          const msg =
            sunriseErr instanceof Error
              ? sunriseErr.message
              : String(sunriseErr ?? "");
          const isNotFound = /404|not found|doesn't list/i.test(msg);
          if (isNotFound) {
            await loadLegacyJupiter(isInitial);
            return;
          }
          throw sunriseErr;
        }
      } catch (err: unknown) {
        if (isInitial && !cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load stock details"
          );
        }
      } finally {
        if (isInitial && !cancelled) {
          setLoading(false);
        }
      }
    };

    void fetchToken(true);

    const interval = setInterval(() => {
      void fetchToken(false);
    }, 30_000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mint]);

  // ── Tokens.xyz enrichment (legacy non-Sunrise tokens only) ────────────────
  useEffect(() => {
    if (!mint || isSunriseToken || loading) return;

    let cancelled = false;
    setTokensLoading(true);
    setTokensAsset(null);
    setTokensPriceChart(null);
    setChartLastUpdated(null);

    const initialLoad = async () => {
      try {
        const [assetData, chartData] = await Promise.allSettled([
          fetchTokensAsset(mint),
          fetchTokensPriceChart(mint, { interval: "1m" }),
        ]);

        if (cancelled) return;

        if (assetData.status === "fulfilled" && assetData.value) {
          setTokensAsset(assetData.value);
        }
        if (chartData.status === "fulfilled" && chartData.value) {
          setTokensPriceChart(chartData.value);
          setChartLastUpdated(new Date());
        }
      } finally {
        if (!cancelled) setTokensLoading(false);
      }
    };

    void initialLoad();

    const refreshInterval = setInterval(async () => {
      if (cancelled) return;
      setChartRefreshing(true);
      try {
        const [assetData, chartData] = await Promise.allSettled([
          fetchTokensAsset(mint),
          fetchTokensPriceChart(mint, { interval: "1m" }),
        ]);
        if (cancelled) return;
        if (assetData.status === "fulfilled" && assetData.value) {
          setTokensAsset(assetData.value);
        }
        if (chartData.status === "fulfilled" && chartData.value) {
          setTokensPriceChart(chartData.value);
          setChartLastUpdated(new Date());
        }
      } finally {
        if (!cancelled) setChartRefreshing(false);
      }
    }, 60_000);

    return () => {
      cancelled = true;
      clearInterval(refreshInterval);
    };
  }, [mint, isSunriseToken, loading]);

  return {
    token,
    sunriseToken,
    isSunriseToken,
    loading,
    error,
    tokensAsset,
    tokensPriceChart,
    tokensLoading,
    chartLastUpdated,
    chartRefreshing,
    latestChartPrice,
  };
}
