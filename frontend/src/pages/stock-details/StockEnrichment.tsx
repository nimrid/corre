import { BarChart2, Shield, Globe, Twitter, Droplets, Users, Activity } from "lucide-react";
import type { TokensEnrichedAsset, PriceChartResponse } from "@/services/tokensService";
import {
  formatUsd,
  formatNumber,
  formatPercent,
  type TokenDetails,
  type StatBlock,
} from "./stockDetailsUtils";

interface StockEnrichmentProps {
  token: TokenDetails;
  tokensAsset: TokensEnrichedAsset | null;
  tokensLoading: boolean;
  tokensPriceChart: PriceChartResponse | null;
  statBlocks: StatBlock[];
}

export default function StockEnrichment({
  token,
  tokensAsset,
  tokensLoading,
  tokensPriceChart,
  statBlocks,
}: StockEnrichmentProps) {
  return (
    <div className="space-y-6">
      {tokensLoading && (
        <div className="rounded-2xl border border-border bg-card p-6">
          <p className="text-xs text-muted-foreground animate-pulse">Loading enriched data…</p>
        </div>
      )}

      {tokensAsset && (
        <>
          {/* Company description */}
          {tokensAsset.assetDescription && (
            <section className="rounded-2xl border border-border bg-card p-6 space-y-2.5">
              <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
                About {token.name}
              </h2>
              <p className="text-sm leading-relaxed text-foreground/90">
                {tokensAsset.assetDescription}
              </p>
            </section>
          )}

          {/* Key market metrics */}
          <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
              Market metrics
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
              {(token.stats24h?.buyVolume != null || tokensAsset.volume24hUSD != null) && (
                <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col">
                  <span className="text-xs text-muted-foreground flex items-center gap-1">
                    <BarChart2 className="w-3 h-3" /> 24h Volume
                  </span>
                  <span className="mt-1.5 font-mono tabular-nums font-semibold text-foreground">
                    {formatUsd(
                      (token.stats24h?.buyVolume || 0) + (token.stats24h?.sellVolume || 0) ||
                        tokensAsset.volume24hUSD ||
                        0,
                    )}
                  </span>
                </div>
              )}

              {(token.mcap != null || tokensAsset.marketCap != null) && (
                <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col">
                  <span className="text-xs text-muted-foreground">Market Cap</span>
                  <span className="mt-1.5 font-mono tabular-nums font-semibold text-foreground">
                    {formatUsd(token.mcap ?? tokensAsset.marketCap)}
                  </span>
                </div>
              )}

              {(token.fdv != null || tokensAsset.fdv != null) && (
                <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col">
                  <span className="text-xs text-muted-foreground">FDV</span>
                  <span className="mt-1.5 font-mono tabular-nums font-semibold text-foreground">
                    {formatUsd(token.fdv ?? tokensAsset.fdv)}
                  </span>
                </div>
              )}

              {(token.liquidity != null || tokensAsset.liquidity != null) && (
                <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col">
                  <span className="text-xs text-muted-foreground">Liquidity</span>
                  <span className="mt-1.5 font-mono tabular-nums font-semibold text-foreground">
                    {formatUsd(token.liquidity ?? tokensAsset.liquidity)}
                  </span>
                </div>
              )}

              {tokensAsset.allTimeHigh != null &&
                (() => {
                  const lastClose =
                    tokensPriceChart && tokensPriceChart.candles.length > 0
                      ? tokensPriceChart.candles[tokensPriceChart.candles.length - 1].close
                      : null;
                  const scaledAth =
                    typeof lastClose === "number" &&
                    Number.isFinite(lastClose) &&
                    lastClose > 0 &&
                    tokensAsset.price
                      ? tokensAsset.allTimeHigh * (tokensAsset.price / lastClose)
                      : tokensAsset.allTimeHigh;
                  return (
                    <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col">
                      <span className="text-xs text-muted-foreground">All-Time High</span>
                      <span className="mt-1.5 font-mono tabular-nums font-semibold text-foreground">
                        {formatUsd(scaledAth)}
                      </span>
                    </div>
                  );
                })()}

              {(token.circSupply != null || tokensAsset.circulatingSupply != null) && (
                <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col">
                  <span className="text-xs text-muted-foreground">Circ. Supply</span>
                  <span className="mt-1.5 font-mono tabular-nums font-semibold text-foreground">
                    {formatNumber(token.circSupply ?? tokensAsset.circulatingSupply, {
                      maximumFractionDigits: 0,
                    })}
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* OHLCV latest bar */}
          {tokensAsset.ohlcv &&
            tokensAsset.ohlcv.length > 0 &&
            (() => {
              const lastBar = tokensAsset.ohlcv![tokensAsset.ohlcv!.length - 1];
              const bar = { ...lastBar, close: tokensAsset.price ?? lastBar.close };
              return (
                <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
                  <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
                    Latest OHLCV
                  </h2>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 text-sm">
                    {(["open", "high", "low", "close", "volume"] as const).map((k) => (
                      <div
                        key={k}
                        className="rounded-xl bg-muted/35 border border-border/60 p-3 flex flex-col"
                      >
                        <span className="text-[11px] text-muted-foreground uppercase">{k}</span>
                        <span className="mt-1 font-mono tabular-nums font-semibold text-xs text-foreground">
                          {k === "volume"
                            ? formatNumber((bar as any)[k], { maximumFractionDigits: 0 })
                            : formatUsd((bar as any)[k])}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })()}

          {/* Markets (DEX pools) */}
          {tokensAsset.markets && tokensAsset.markets.length > 0 && (
            <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
                DEX markets
              </h2>
              <div className="space-y-2">
                {tokensAsset.markets.slice(0, 5).map((m, i) => (
                  <div
                    key={i}
                    className="rounded-xl bg-muted/30 border border-border/60 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">{m.source ?? "—"}</span>
                      {m.name && <span className="text-muted-foreground">{m.name}</span>}
                    </div>
                    <div className="flex items-center gap-4 font-mono tabular-nums">
                      {m.price != null && (
                        <span className="font-medium text-foreground">{formatUsd(m.price)}</span>
                      )}
                      {m.volume24h != null && (
                        <span className="text-muted-foreground">{formatUsd(m.volume24h)} vol</span>
                      )}
                      {m.liquidity != null && (
                        <span className="text-muted-foreground">{formatUsd(m.liquidity)} liq</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* Supply details */}
      <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
          Supply details
        </h2>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col">
            <span className="text-xs text-muted-foreground">Circulating supply</span>
            <span className="mt-1.5 font-mono tabular-nums font-semibold text-foreground">
              {formatNumber(token.circSupply, { maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col">
            <span className="text-xs text-muted-foreground">Total supply</span>
            <span className="mt-1.5 font-mono tabular-nums font-semibold text-foreground">
              {formatNumber(token.totalSupply, { maximumFractionDigits: 0 })}
            </span>
          </div>
        </div>
      </section>

      {/* Performance & Risk */}
      <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
          Performance
        </h2>

        {/* Live price changes from tokens.xyz */}
        {(tokensAsset?.priceChange1hPercent != null ||
          tokensAsset?.priceChange24hPercent != null) && (
          <div className="grid grid-cols-2 gap-3">
            {tokensAsset?.priceChange1hPercent != null && (
              <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col gap-1">
                <span className="text-xs text-muted-foreground uppercase tracking-wide">
                  1h Change
                </span>
                <span
                  className={`text-sm font-bold font-mono tabular-nums ${
                    tokensAsset.priceChange1hPercent >= 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-destructive dark:text-red-400"
                  }`}
                >
                  {tokensAsset.priceChange1hPercent >= 0 ? "▲" : "▼"}{" "}
                  {Math.abs(tokensAsset.priceChange1hPercent).toFixed(3)}%
                </span>
              </div>
            )}
            {tokensAsset?.priceChange24hPercent != null && (
              <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col gap-1">
                <span className="text-xs text-muted-foreground uppercase tracking-wide">
                  24h Change
                </span>
                <span
                  className={`text-sm font-bold font-mono tabular-nums ${
                    tokensAsset.priceChange24hPercent >= 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-destructive dark:text-red-400"
                  }`}
                >
                  {tokensAsset.priceChange24hPercent >= 0 ? "▲" : "▼"}{" "}
                  {Math.abs(tokensAsset.priceChange24hPercent).toFixed(3)}%
                </span>
              </div>
            )}
          </div>
        )}

        {/* Jupiter on-chain window stats */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {statBlocks.map(({ label, key }) => {
            const windowStats = token[key];
            const change = windowStats?.priceChange ?? null;
            const buyVolume = windowStats?.buyVolume ?? null;

            const isPositive = typeof change === "number" && change > 0;
            const isNegative = typeof change === "number" && change < 0;

            return (
              <div
                key={key}
                className="rounded-xl bg-muted/35 border border-border/60 p-3.5 flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground uppercase tracking-wide">
                    {label}
                  </span>
                  <span
                    className={`text-xs font-semibold font-mono tabular-nums ${
                      isPositive
                        ? "text-emerald-700 dark:text-emerald-400"
                        : isNegative
                        ? "text-destructive dark:text-red-400"
                        : "text-muted-foreground"
                    }`}
                  >
                    {formatPercent(change)}
                  </span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                  Buy vol: {formatUsd(buyVolume ?? null)}
                </span>
              </div>
            );
          })}
        </div>

        {/* Risk score */}
        {tokensAsset?.riskScore != null && (
          <div className="rounded-xl bg-muted/30 border border-border/60 p-4 space-y-4">
            <div className="flex flex-col gap-1.5">
              <p className="text-xs text-muted-foreground font-semibold uppercase tracking-wide flex items-center gap-1">
                <Shield className="w-3.5 h-3.5" /> Risk Assessment
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <div
                  className={`text-sm font-mono tabular-nums font-bold px-3 py-1 rounded-full ${
                    tokensAsset.riskScore <= 30
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : tokensAsset.riskScore <= 60
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                      : "bg-destructive/15 text-destructive dark:text-red-400"
                  }`}
                >
                  Score: {tokensAsset.riskScore}
                  {tokensAsset.riskGrade ? ` (${tokensAsset.riskGrade})` : ""}
                </div>
                {tokensAsset.riskLabel && (
                  <span className="text-sm font-medium text-muted-foreground">
                    {tokensAsset.riskLabel}
                  </span>
                )}
              </div>
            </div>

            {tokensAsset.riskComponents && (
              <div className="grid grid-cols-3 gap-3">
                {(
                  [
                    {
                      key: "liquidityHealth" as const,
                      label: "Liquidity",
                      icon: <Droplets className="w-3 h-3" />,
                    },
                    {
                      key: "holderDistribution" as const,
                      label: "Holders",
                      icon: <Users className="w-3 h-3" />,
                    },
                    {
                      key: "tradingActivity" as const,
                      label: "Trading",
                      icon: <Activity className="w-3 h-3" />,
                    },
                  ] as const
                ).map(({ key, label, icon }) => {
                  const comp = tokensAsset.riskComponents?.[key];
                  if (!comp?.hasData) return null;
                  const score = comp.score ?? 0;
                  const status = comp.status ?? "info";
                  const color =
                    status === "safe"
                      ? "bg-emerald-500"
                      : status === "warning"
                      ? "bg-amber-500"
                      : status === "danger"
                      ? "bg-destructive"
                      : "bg-muted-foreground/40";
                  const textColor =
                    status === "safe"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : status === "warning"
                      ? "text-amber-700 dark:text-amber-400"
                      : status === "danger"
                      ? "text-destructive dark:text-red-400"
                      : "text-muted-foreground";
                  return (
                    <div key={key} className="flex flex-col gap-1.5">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wide flex items-center gap-1 ${textColor}`}
                      >
                        {icon} {label}
                      </span>
                      <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                        <div className={`h-full rounded-full ${color}`} style={{ width: `${score}%` }} />
                      </div>
                      <span className="text-[11px] font-mono tabular-nums font-medium text-muted-foreground">
                        {Number(score).toFixed(2)}/100
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* About xStocks */}
      {tokensAsset?.description && (
        <section className="rounded-2xl border border-border bg-card p-6 space-y-3">
          <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
            About xStocks
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {tokensAsset.description}
          </p>
          {(tokensAsset.website || tokensAsset.twitter) && (
            <div className="flex items-center gap-4 pt-1">
              {tokensAsset.website && (
                <a
                  href={tokensAsset.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <Globe className="w-3.5 h-3.5" /> Website
                </a>
              )}
              {tokensAsset.twitter && (
                <a
                  href={
                    tokensAsset.twitter.startsWith("http")
                      ? tokensAsset.twitter
                      : `https://x.com/${tokensAsset.twitter.replace(/^@/, "")}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <Twitter className="w-3.5 h-3.5" /> Twitter / X
                </a>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
