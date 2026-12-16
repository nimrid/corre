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
    <div className="flex items-start sm:items-center gap-3.5 sm:gap-4">
      <div className="w-12 h-12 rounded-full overflow-hidden bg-muted flex items-center justify-center text-sm font-semibold shrink-0 border border-border/50">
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

      <div className="flex-1 min-w-0">
        <h1 className="text-xl sm:text-2xl font-bold truncate">{token.name}</h1>

        <div className="text-xs sm:text-sm text-muted-foreground uppercase tracking-wide flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
          <span className="font-semibold text-foreground/80">{token.symbol}</span>
          {exchangeShort && (
            <span className="text-[11px] font-medium px-1.5 py-0.25 rounded bg-secondary text-muted-foreground">
              {exchangeShort}
            </span>
          )}
          <span className="text-[10px] sm:text-xs font-mono truncate max-w-[9rem] sm:max-w-[12rem]">
            {token.address.slice(0, 4)}...{token.address.slice(-4)}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            title="Copy Solana mint address"
            className="p-1 rounded hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-primary"
          >
            {copied ? (
              <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
          {sunriseToken && (
            <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
              <ShieldCheck className="w-3 h-3" />
              1:1 Backed • Sunrise
            </span>
          )}
          {tokensAsset?.category && (
            <span className="inline-block text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
              {tokensAsset.category}
            </span>
          )}
        </div>
      </div>

      <div className="text-right shrink-0">
        <p className="text-lg sm:text-2xl font-bold">
          {displayPrice != null ? formatUsd(displayPrice) : "-"}
        </p>
        {sunriseToken?.priceSource === "estimated" && displayPrice != null && (
          <p className="text-[10px] text-muted-foreground">Est. share price</p>
        )}
        {/* 24h change from Tokens API (legacy tokens) */}
        {tokensAsset?.priceChange24hPercent != null && (
          <p
            className={`text-xs font-semibold flex items-center justify-end gap-1 ${
              tokensAsset.priceChange24hPercent >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"
            }`}
          >
            {tokensAsset.priceChange24hPercent >= 0 ? (
              <TrendingUp className="w-3 h-3" />
            ) : (
              <TrendingDown className="w-3 h-3" />
            )}
            {formatPercent(tokensAsset.priceChange24hPercent)}
          </p>
        )}
        {typeof mcap === "number" && (
          <p className="text-xs text-muted-foreground">Mcap {formatCompactUsd(mcap)}</p>
        )}
      </div>
    </div>
  );
}
