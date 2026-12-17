import { useState } from "react";
import { Copy, Check, TrendingUp, TrendingDown, ShieldCheck } from "lucide-react";
import type { TokensEnrichedAsset } from "@/services/tokensService";
import {
  formatCompactUsd,
  formatExchangeShort,
  type SunriseStockDetail,
} from "@/services/sunriseService";
import { formatUsd, formatPercent, type TokenDetails } from "./stockDetailsUtils";

interface StockHeaderProps {
  token: TokenDetails;
  sunriseToken?: SunriseStockDetail | null;
  tokensAsset: TokensEnrichedAsset | null;
  latestChartPrice: number | null;
}

export default function StockHeader({
  token,
  sunriseToken,
  tokensAsset,
  latestChartPrice,
}: StockHeaderProps) {
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const imageSrc = tokensAsset?.imageUrl ?? token.icon;
  const exchangeShort = formatExchangeShort(sunriseToken?.stock?.exchange);
  const displayPrice = tokensAsset?.price ?? latestChartPrice ?? token.usdPrice;
  const mcap = sunriseToken?.stock?.marketCap ?? sunriseToken?.marketCap ?? token.mcap;

  const handleCopy = () => {
    navigator.clipboard
      .writeText(token.address)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {});
  };

  return (
    <div className="rounded-2xl border border-border bg-brand-bg p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden bg-card flex items-center justify-center text-sm font-mono font-semibold shrink-0 border border-border text-foreground">
            {imageSrc && !imgFailed ? (
              <img
                src={imageSrc}
                alt={token.symbol}
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span>{token.symbol.slice(0, 3).toUpperCase()}</span>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground truncate">
              {token.name}
            </h1>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs sm:text-sm font-bold tracking-wide text-foreground uppercase">
                {token.symbol}
              </span>

              {exchangeShort && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-card border border-border text-muted-foreground">
                  {exchangeShort}
                </span>
              )}

              {sunriseToken && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-primary/10 text-primary border border-primary/20">
                  <ShieldCheck className="w-3 h-3" />
                  1:1 Backed
                </span>
              )}

              {tokensAsset?.category && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-primary/10 text-primary border border-primary/20 uppercase tracking-wider">
                  {tokensAsset.category}
                </span>
              )}

              <button
                type="button"
                onClick={handleCopy}
                title="Copy asset contract address"
                aria-label="Copy asset contract address"
                className="inline-flex items-center justify-center w-6 h-6 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="sm:text-right shrink-0 space-y-1">
          <p className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold text-foreground tracking-tight">
            {displayPrice != null ? formatUsd(displayPrice) : "-"}
          </p>

          {sunriseToken?.priceSource === "estimated" && displayPrice != null && (
            <p className="text-[11px] text-muted-foreground">Est. share price</p>
          )}

          {tokensAsset?.priceChange24hPercent != null && (
            <p
              className={`font-mono tabular-nums text-xs font-semibold flex items-center sm:justify-end gap-1 ${
                tokensAsset.priceChange24hPercent >= 0
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-destructive dark:text-red-400"
              }`}
            >
              {tokensAsset.priceChange24hPercent >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              <span>{formatPercent(tokensAsset.priceChange24hPercent)} (24h)</span>
            </p>
          )}

          {typeof mcap === "number" && (
            <p className="font-mono tabular-nums text-xs text-muted-foreground">
              Mcap {formatCompactUsd(mcap)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
