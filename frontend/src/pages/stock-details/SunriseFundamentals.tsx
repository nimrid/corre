import { ReactNode } from "react";
import {
  Building2,
  CalendarClock,
  Coins,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Layers,
} from "lucide-react";
import TradingViewWidget from "@/components/TradingViewWidget";
import {
  formatCompactCount,
  formatCompactUsd,
  formatExchangeShort,
  getTradingViewSymbol,
  type SunriseStockDetail,
} from "@/services/sunriseService";

interface SunriseFundamentalsProps {
  detail: SunriseStockDetail;
  children?: ReactNode;
}

function formatFiscalQuarter(isoDate: string): string {
  const [year, monthStr] = isoDate.split("-");
  const month = Number(monthStr);
  if (!year || !month) return isoDate;
  const q = Math.ceil(month / 3);
  return `Q${q} ${year}`;
}

function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "-";
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatSessionLabel(session: string | null | undefined): string {
  if (!session || session === "unknown") return "Time TBD";
  if (session === "pre-market") return "Before Market Open";
  if (session === "post-market") return "After Market Close";
  if (session === "during-market") return "During Market Hours";
  return session;
}

export default function SunriseFundamentals({
  detail,
  children,
}: SunriseFundamentalsProps) {
  const stock = detail.stock;
  const ticker = stock?.ticker || detail.symbol;
  const exchangeShort = formatExchangeShort(stock?.exchange);
  const exchangeFull = stock?.exchange?.name ?? exchangeShort;

  const marketCap = stock?.marketCap ?? detail.marketCap ?? null;
  const sharesBasic = stock?.shares?.outstanding?.basic ?? null;
  const sharesDiluted = stock?.shares?.outstanding?.diluted ?? null;
  const sharesDate = stock?.shares?.outstanding?.date ?? null;

  const allEarnings = Array.isArray(stock?.earnings) ? stock.earnings : [];
  const nextScheduled =
    allEarnings.length > 0 && allEarnings[allEarnings.length - 1].eps.reported === null
      ? allEarnings[allEarnings.length - 1]
      : null;
  const reportedEarnings = allEarnings
    .filter((e) => e.eps.reported !== null)
    .slice()
    .reverse(); // newest reported quarter first

  const dividends = Array.isArray(stock?.dividends) ? stock.dividends : [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const annualDivTotal = dividends
    .filter((d) => d.exDividendDate <= todayIso)
    .reduce((sum, d) => sum + (Number(d.amountPerShare) || 0), 0);

  return (
    <div className="space-y-6">
      {/* Live Equity Chart via TradingView */}
      {ticker && (
        <div className="rounded-2xl overflow-hidden border border-border/60 bg-background/60">
          <div className="h-[340px] sm:h-[400px] w-full">
            <TradingViewWidget symbol={getTradingViewSymbol(ticker, stock?.exchange)} />
          </div>
        </div>
      )}

      {/* User Holdings & Buy/Sell Actions Slot */}
      {children}

      {/* Key Fundamentals Grid */}
      <div className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Company Fundamentals
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <div className="rounded-xl bg-secondary/40 border border-border/60 p-3 flex flex-col">
            <span className="text-xs text-muted-foreground">Market Cap</span>
            <span className="mt-1 font-semibold">
              {marketCap != null ? formatCompactUsd(marketCap) : "Not available"}
            </span>
          </div>

          <div className="rounded-xl bg-secondary/40 border border-border/60 p-3 flex flex-col">
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Building2 className="w-3 h-3" />
              Exchange
            </span>
            <span className="mt-1 font-semibold truncate" title={exchangeFull ?? undefined}>
              {exchangeShort ?? "US Equity"}
            </span>
          </div>

          <div className="rounded-xl bg-secondary/40 border border-border/60 p-3 flex flex-col">
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Layers className="w-3 h-3" />
              Shares Out.
            </span>
            <span className="mt-1 font-semibold">
              {sharesBasic != null
                ? formatCompactCount(sharesBasic)
                : sharesDiluted != null
                ? formatCompactCount(sharesDiluted)
                : "Not available"}
            </span>
            {sharesDate && (
              <span className="text-[10px] text-muted-foreground mt-0.5">
                As of {formatShortDate(sharesDate)}
              </span>
            )}
          </div>

          <div className="rounded-xl bg-secondary/40 border border-border/60 p-3 flex flex-col">
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-primary" />
              Custody
            </span>
            <span className="mt-1 font-semibold">1:1 Backed</span>
            <span className="text-[10px] text-muted-foreground mt-0.5">
              Backpack Securities
            </span>
          </div>
        </div>
      </div>

      {/* Earnings Section */}
      {(nextScheduled || reportedEarnings.length > 0) && (
        <div className="rounded-2xl bg-secondary/30 border border-border/60 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-primary" />
              <span>Quarterly Earnings (EPS)</span>
            </h2>
            {stock?.currency && (
              <span className="text-[11px] text-muted-foreground uppercase">
                Currency: {stock.currency}
              </span>
            )}
          </div>

          {/* Upcoming Scheduled Report Callout */}
          {nextScheduled && (
            <div className="rounded-xl bg-primary/10 border border-primary/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-primary uppercase tracking-wide">
                  Next Scheduled Earnings • {formatFiscalQuarter(nextScheduled.fiscalPeriodEndDate)}
                </p>
                <p className="text-sm font-medium">
                  {formatShortDate(nextScheduled.reportDate)}{" "}
                  <span className="text-xs text-muted-foreground font-normal">
                    ({formatSessionLabel(nextScheduled.reportSession)})
                  </span>
                </p>
              </div>
              {nextScheduled.eps.estimated != null && (
                <div className="text-left sm:text-right">
                  <p className="text-[11px] text-muted-foreground">Consensus Est. EPS</p>
                  <p className="text-sm font-bold">
                    {nextScheduled.eps.estimated < 0 ? "-" : ""}$
                    {Math.abs(nextScheduled.eps.estimated).toFixed(2)}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Reported Quarters */}
          {reportedEarnings.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {reportedEarnings.map((entry) => {
                const reported = entry.eps.reported;
                const estimated = entry.eps.estimated;
                const surprisePct = entry.eps.surprisePercent;
                const surpriseAmt = entry.eps.surpriseAmount;
                const isBeat =
                  surpriseAmt != null
                    ? surpriseAmt > 0
                    : surprisePct != null
                    ? surprisePct > 0
                    : null;
                const isMiss =
                  surpriseAmt != null
                    ? surpriseAmt < 0
                    : surprisePct != null
                    ? surprisePct < 0
                    : null;

                return (
                  <div
                    key={entry.fiscalPeriodEndDate}
                    className="rounded-xl bg-background/60 border border-border/50 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold">
                          {formatFiscalQuarter(entry.fiscalPeriodEndDate)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Reported {formatShortDate(entry.reportDate)}
                        </p>
                      </div>

                      {surprisePct != null ? (
                        <span
                          className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            isBeat
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                              : isMiss
                              ? "bg-red-500/15 text-red-700 dark:text-red-400"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {isBeat ? (
                            <TrendingUp className="w-3 h-3" />
                          ) : isMiss ? (
                            <TrendingDown className="w-3 h-3" />
                          ) : null}
                          {surprisePct > 0 ? "+" : ""}
                          {surprisePct.toFixed(1)}%
                        </span>
                      ) : surpriseAmt != null ? (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            isBeat
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                              : isMiss
                              ? "bg-red-500/15 text-red-700 dark:text-red-400"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {surpriseAmt > 0 ? "+" : "-"}${Math.abs(surpriseAmt).toFixed(2)}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1 border-t border-border/40">
                      <span className="text-muted-foreground">
                        Actual:{" "}
                        <strong className="text-foreground">
                          {reported != null
                            ? `${reported < 0 ? "-" : ""}$${Math.abs(reported).toFixed(2)}`
                            : "-"}
                        </strong>
                      </span>
                      <span className="text-muted-foreground">
                        Est:{" "}
                        <strong className="text-foreground">
                          {estimated != null
                            ? `${estimated < 0 ? "-" : ""}$${Math.abs(estimated).toFixed(2)}`
                            : "-"}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Dividends Section */}
      {dividends.length > 0 && (
        <div className="rounded-2xl bg-secondary/30 border border-border/60 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-primary" />
              <span>Dividends (Last 12 Months)</span>
            </h2>
            {annualDivTotal > 0 && (
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                ${annualDivTotal.toFixed(2)} / share TTM
              </span>
            )}
          </div>

          <div className="space-y-2">
            {dividends.slice(0, 6).map((div, idx) => {
              const isUpcoming = div.exDividendDate > todayIso;
              return (
                <div
                  key={`${div.exDividendDate}-${idx}`}
                  className="rounded-xl bg-background/60 border border-border/50 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">
                        Ex-Date: {formatShortDate(div.exDividendDate)}
                      </span>
                      {isUpcoming && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-primary/15 text-primary">
                          Upcoming
                        </span>
                      )}
                    </div>
                    {div.paymentDate && (
                      <p className="text-[11px] text-muted-foreground">
                        Pay Date: {formatShortDate(div.paymentDate)}
                      </p>
                    )}
                  </div>
                  <span className="font-semibold text-sm">
                    ${Number(div.amountPerShare).toFixed(2)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Backpack / Sunrise Info Note */}
      <div className="rounded-xl bg-secondary/20 border border-border/40 p-3.5 text-xs text-muted-foreground leading-relaxed">
        <strong className="text-foreground">About Sunrise Tokenized Equities:</strong> Each{" "}
        <span className="font-medium text-foreground">{ticker}</span> token is backed 1:1 by a real
        underlying share held via Backpack Securities on Solana (Token-2022). RFQ trades execute
        Sunday 8:00 PM – Friday 8:00 PM ET across overnight, pre-market, regular, and after-hours
        sessions.
      </div>
    </div>
  );
}

