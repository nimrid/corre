import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  ChevronRight,
  Search,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RWA_TOKENS, type RwaTokenConfig } from "@/config/rwaTokens";
import {
  fetchSunriseStocks,
  formatCompactUsd,
  getUsMarketSession,
  type SunriseStockItem,
} from "@/services/sunriseService";
import { cn } from "@/lib/utils";

const MAX_FEATURED_STOCKS = 8;

const FEATURED_TICKER_ORDER = [
  "NVDA",
  "AAPL",
  "MSFT",
  "TSLA",
  "AMZN",
  "GOOGL",
  "META",
  "SPY",
  "QQQ",
  "NFLX",
  "PLTR",
  "COIN",
];

function formatSharePrice(price: number | null): string {
  if (price == null || !Number.isFinite(price)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: price < 1 ? 4 : 2,
  }).format(price);
}

function formatRwaMinEntry(token: RwaTokenConfig): string {
  if (token.minBuyCostPayout != null) {
    const prefix = token.payoutSymbol === "cNGN" ? "₦" : "$";
    return `Min. ${prefix}${token.minBuyCostPayout.toLocaleString("en-US")}`;
  }
  return "Open allocation";
}

const Invest = () => {
  const [stocks, setStocks] = useState<SunriseStockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const marketSession = useMemo(() => getUsMarketSession(), []);

  const loadStocks = useCallback(async (forceRefresh = false) => {
    try {
      setLoading(true);
      setError(null);
      const items = await fetchSunriseStocks(forceRefresh);
      setStocks(items);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load US stocks.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const run = async () => {
      try {
        setLoading(true);
        setError(null);
        const items = await fetchSunriseStocks();
        if (active) {
          setStocks(items);
        }
      } catch (err: unknown) {
        if (active) {
          const message =
            err instanceof Error ? err.message : "Failed to load US stocks.";
          setError(message);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, []);

  const { displayedStocks, totalMatches } = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (query) {
      const matches = stocks.filter(
        (stock) =>
          stock.symbol.toLowerCase().includes(query) ||
          stock.displayName.toLowerCase().includes(query) ||
          stock.name.toLowerCase().includes(query) ||
          stock.address.toLowerCase() === query,
      );
      return {
        displayedStocks: matches.slice(0, MAX_FEATURED_STOCKS),
        totalMatches: matches.length,
      };
    }

    const prioritized: SunriseStockItem[] = [];
    const usedAddresses = new Set<string>();

    for (const ticker of FEATURED_TICKER_ORDER) {
      if (prioritized.length >= MAX_FEATURED_STOCKS) break;
      const match = stocks.find(
        (s) =>
          s.symbol.toUpperCase() === ticker ||
          s.symbol.toUpperCase() === `${ticker}X`,
      );
      if (match && !usedAddresses.has(match.address)) {
        prioritized.push(match);
        usedAddresses.add(match.address);
      }
    }

    if (prioritized.length < MAX_FEATURED_STOCKS) {
      const remaining = stocks
        .filter((s) => !usedAddresses.has(s.address))
        .sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0));

      for (const stock of remaining) {
        if (prioritized.length >= MAX_FEATURED_STOCKS) break;
        prioritized.push(stock);
      }
    }

    return {
      displayedStocks: prioritized,
      totalMatches: stocks.length,
    };
  }, [stocks, search]);

  return (
    <AppShell subtitle="Global & African markets">
      <div className="space-y-6">
        {/* Editorial Page Header */}
        <header className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            MARKETS
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
            Invest
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
            Own fractional US equities and African private markets from your Corre balance.
          </p>
        </header>

        {/* Market Tabs */}
        <Tabs defaultValue="us-stocks" className="w-full space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList className="inline-flex h-auto rounded-full border border-border bg-muted p-1">
              <TabsTrigger
                value="us-stocks"
                className="rounded-full px-4 py-1.5 text-xs sm:text-sm font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
              >
                US Stocks
              </TabsTrigger>
              <TabsTrigger
                value="african-markets"
                className="rounded-full px-4 py-1.5 text-xs sm:text-sm font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
              >
                African Markets
              </TabsTrigger>
            </TabsList>

            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full shrink-0",
                  marketSession.isOpen
                    ? "bg-emerald-600 dark:bg-emerald-400"
                    : "bg-muted-foreground/50",
                )}
                aria-hidden="true"
              />
              <span className="font-medium text-foreground">
                {marketSession.label}
              </span>
              <span className="hidden sm:inline text-muted-foreground">
                · {marketSession.sublabel}
              </span>
            </span>
          </div>

          {/* US Stocks Tab */}
          <TabsContent value="us-stocks" className="mt-0 space-y-4">
            <section
              aria-label="Featured US stocks"
              className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-5"
            >
              {/* Search Bar + Counter */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search ticker or company (e.g. NVDA, Apple)"
                    aria-label="Search US stocks"
                    className="h-10 rounded-xl border-border bg-background pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {!loading && !error && (
                  <p className="text-xs text-muted-foreground font-mono tabular-nums">
                    {search.trim()
                      ? `${totalMatches} ${totalMatches === 1 ? "match" : "matches"}`
                      : `Showing ${displayedStocks.length} of ${stocks.length} equities`}
                  </p>
                )}
              </div>

              {/* Loading State */}
              {loading ? (
                <div className="divide-y divide-border" aria-busy="true">
                  {Array.from({ length: MAX_FEATURED_STOCKS }).map((_, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-4 py-3.5"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Skeleton className="h-9 w-9 rounded-full shrink-0" />
                        <div className="space-y-1.5 flex-1">
                          <Skeleton className="h-4 w-36" />
                          <Skeleton className="h-3 w-16" />
                        </div>
                      </div>
                      <Skeleton className="h-4 w-20 shrink-0" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="rounded-xl border border-border bg-muted/50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      Could not load live US stock prices
                    </p>
                    <p className="text-xs text-destructive">{error}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadStocks(true)}
                    className="self-start sm:self-auto rounded-full border border-border bg-card px-4 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                  >
                    Try again
                  </button>
                </div>
              ) : displayedStocks.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-sm font-medium text-foreground">
                    No matching US stocks
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Try another ticker or browse the full catalog below.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {displayedStocks.map((stock) => (
                    <li key={stock.address}>
                      <Link
                        to={`/invest/us-stocks/${stock.address}`}
                        className="group flex items-center justify-between gap-3 -mx-2 rounded-xl px-2 py-3.5 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <Avatar className="h-9 w-9 shrink-0 rounded-full border border-border bg-muted">
                            {stock.icon && (
                              <AvatarImage
                                src={stock.icon}
                                alt={stock.displayName}
                                className="object-cover"
                              />
                            )}
                            <AvatarFallback className="bg-muted font-mono text-[11px] font-medium text-foreground">
                              {stock.symbol.slice(0, 3).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">
                              {stock.displayName}
                            </p>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span className="font-mono uppercase">
                                {stock.symbol}
                              </span>
                              {stock.marketCap != null && (
                                <>
                                  <span
                                    aria-hidden="true"
                                    className="hidden sm:inline"
                                  >
                                    ·
                                  </span>
                                  <span className="hidden sm:inline font-mono tabular-nums">
                                    Mkt cap {formatCompactUsd(stock.marketCap)}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono tabular-nums text-sm font-semibold text-foreground">
                            {formatSharePrice(stock.usdPrice)}
                          </span>
                          <ChevronRight className="h-4 w-4 text-muted-foreground/60 group-hover:text-foreground transition-colors" />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              {/* Footer CTA */}
              <div className="border-t border-border pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  1:1 backed US equities available 24/5 via Sunrise &amp; Backpack Securities.
                </p>
                <Link
                  to="/invest/us-stocks"
                  className="inline-flex items-center justify-center gap-1.5 self-start sm:self-auto rounded-full bg-primary px-5 py-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                >
                  <span>Browse all 190+ US stocks</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>
          </TabsContent>

          {/* African Markets Tab */}
          <TabsContent value="african-markets" className="mt-0 space-y-4">
            <section
              aria-label="African markets"
              className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-5"
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {RWA_TOKENS.map((token) => (
                  <Link
                    key={token.id}
                    to={`/invest/private-market/${token.id}`}
                    className="group flex flex-col justify-between rounded-2xl border border-border bg-background p-5 transition-colors hover:border-foreground/25 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <Avatar className="h-10 w-10 shrink-0 rounded-xl border border-border bg-muted">
                          {token.icon && (
                            <AvatarImage
                              src={token.icon}
                              alt={token.name}
                              className="object-cover"
                            />
                          )}
                          <AvatarFallback className="rounded-xl bg-muted font-mono text-xs font-medium text-foreground">
                            {token.symbol.slice(0, 3).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>

                        <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {token.category}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <h2 className="text-base font-medium text-foreground leading-snug">
                            {token.name}
                          </h2>
                        </div>
                        <p className="font-mono text-xs text-muted-foreground">
                          {token.symbol}
                        </p>
                        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                          {token.description}
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 border-t border-border pt-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Building2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{token.issuer}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono tabular-nums text-xs font-medium text-foreground">
                          {formatRwaMinEntry(token)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                          <span>Inspect</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>

              <div className="border-t border-border pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Tokenized African equities and treasury bills settled directly to your wallet.
                </p>
                <Link
                  to="/invest/private-market"
                  className="inline-flex items-center justify-center gap-1.5 self-start sm:self-auto rounded-full bg-primary px-5 py-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                >
                  <span>View all African markets</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
};

export default Invest;
