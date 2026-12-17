import { AppShell } from "@/components/layout/AppShell";
import StockHeatmapWidget from "@/components/StockHeatmapWidget";
import StockAdvisor from "@/components/StockAdvisor";
import SunriseOrdersDialog from "@/components/SunriseOrdersDialog";
import {
  ArrowLeft,
  ChevronRight,
  ClipboardList,
  Grid3X3,
  Search,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  fetchSunriseStocks,
  formatCompactUsd,
  getUsMarketSession,
  type SunriseStockItem,
} from "@/services/sunriseService";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 30;

function StockLogo({ icon, symbol }: { icon: string | null; symbol: string }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (icon && !imgFailed) {
    return (
      <img
        src={icon}
        alt={symbol}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover"
      />
    );
  }

  return (
    <span className="font-mono text-[11px] font-medium text-foreground">
      {symbol.slice(0, 3).toUpperCase()}
    </span>
  );
}

const InvestUSStocks = () => {
  const { user } = usePrivy();
  const { wallets } = useSolanaWallets();

  const [tokens, setTokens] = useState<SunriseStockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [heatmapOpen, setHeatmapOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);

  const marketSession = useMemo(() => getUsMarketSession(), []);

  // Resolve user's Solana wallet address for the Orders dialog
  const solanaAddress = useMemo(() => {
    const active = wallets.find(
      (w: any) =>
        w.walletClientType === "solana" ||
        w.chainType === "solana" ||
        w.chain === "solana",
    ) as any;
    if (active?.address) return active.address as string;
    if ((wallets[0] as any)?.address) return (wallets[0] as any).address as string;

    const linked = (user?.linkedAccounts ?? []).find(
      (a: any) =>
        (a.type === "wallet" || a.type === "smart_wallet") &&
        (a.chainType === "solana" || a.chain === "solana"),
    ) as any;
    return linked?.address as string | undefined;
  }, [wallets, user]);

  const loadTokens = useCallback(async (forceRefresh = false) => {
    try {
      setLoading(true);
      setError(null);
      const items = await fetchSunriseStocks(forceRefresh);
      setTokens(items);
    } catch (err: any) {
      setError(err?.message ?? "Failed to load Sunrise US stocks");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const run = async () => {
      try {
        setLoading(true);
        setError(null);
        const items = await fetchSunriseStocks();
        if (mounted) {
          setTokens(items);
        }
      } catch (err: any) {
        if (mounted) {
          setError(err?.message ?? "Failed to load Sunrise US stocks");
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    void run();
    return () => {
      mounted = false;
    };
  }, []);

  const filteredTokens = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tokens;
    return tokens.filter(
      (t) =>
        t.symbol.toLowerCase().includes(q) ||
        t.displayName.toLowerCase().includes(q) ||
        t.address.toLowerCase() === q,
    );
  }, [tokens, search]);

  const displayedTokens = useMemo(
    () => (search.trim() ? filteredTokens : filteredTokens.slice(0, visibleCount)),
    [filteredTokens, search, visibleCount],
  );

  const formatPrice = (price: number | null) => {
    if (price == null || Number.isNaN(price)) return null;
    return `$${price.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  return (
    <AppShell subtitle="US Stocks" maxWidth="default">
      <div className="space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/invest"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Invest</span>
          </Link>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full border-border bg-card hover:bg-muted text-foreground text-xs sm:text-sm inline-flex items-center gap-1.5"
              onClick={() => setOrdersOpen(true)}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Orders</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full border-border bg-card hover:bg-muted text-foreground text-xs sm:text-sm inline-flex items-center gap-1.5"
              onClick={() => setHeatmapOpen(true)}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Market heatmap</span>
              <span className="sm:hidden">Heatmap</span>
            </Button>
          </div>
        </div>

        {/* Warm Editorial Header Band */}
        <header className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              US EQUITIES · 1:1 BACKED
            </p>

            {/* Live US Market Session Pill */}
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full shrink-0",
                  marketSession.isOpen
                    ? "bg-emerald-600 dark:bg-emerald-400"
                    : "bg-amber-600 dark:bg-amber-400",
                )}
                aria-hidden="true"
              />
              <span className="font-medium text-foreground">
                {marketSession.label}
              </span>
              <span className="text-muted-foreground">
                · {marketSession.sublabel}
              </span>
            </span>
          </div>

          <div className="space-y-2">
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              US Stocks
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              Own 190+ real US stocks backed 1:1 via Backpack Securities — buy or sell directly in USD.
            </p>
          </div>
        </header>

        {/* Collapsible AI Stock Advisor */}
        <StockAdvisor stocks={tokens} />

        {/* Directory Card */}
        <section
          aria-label="US Stocks directory"
          className="rounded-2xl border border-border bg-card overflow-hidden"
        >
          {/* Search & Sort Header */}
          {!loading && !error && tokens.length > 0 && (
            <div className="p-4 sm:p-5 border-b border-border space-y-3">
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by ticker or company..."
                  aria-label="Search US stocks by ticker or company"
                  className="h-10 pl-10 pr-9 rounded-xl bg-background border-border text-sm text-foreground placeholder:text-muted-foreground"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">
                  {search.trim()
                    ? `${filteredTokens.length} matching ${filteredTokens.length === 1 ? "stock" : "stocks"}`
                    : `Showing ${displayedTokens.length} of ${tokens.length} stocks`}
                </span>
                <span>Sorted by market cap</span>
              </div>
            </div>
          )}

          {/* Loading State */}
          {loading && (
            <div className="divide-y divide-border px-4 sm:px-5" aria-busy="true">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-4 py-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Skeleton className="h-10 w-10 rounded-full shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                  </div>
                  <Skeleton className="h-4 w-20 shrink-0" />
                </div>
              ))}
            </div>
          )}

          {/* Error State */}
          {error && !loading && (
            <div className="p-5 sm:p-6">
              <div className="rounded-xl border border-border bg-muted/50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    Could not load US stocks
                  </p>
                  <p className="text-xs text-destructive dark:text-red-400 break-words">{error}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="self-start sm:self-auto rounded-full border-border bg-card hover:bg-muted text-xs"
                  onClick={() => void loadTokens(true)}
                >
                  Try again
                </Button>
              </div>
            </div>
          )}

          {/* Empty / Rows */}
          {!loading && !error && (
            <>
              {displayedTokens.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-1.5">
                  <p className="text-sm font-medium text-foreground">
                    {search.trim()
                      ? `No stocks matched "${search.trim()}"`
                      : "No US stocks available"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {search.trim()
                      ? "Try another ticker symbol or company name."
                      : "Please check back shortly."}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {displayedTokens.map((token) => {
                    const priceLabel = formatPrice(token.usdPrice);
                    const mcapLabel = token.marketCap
                      ? formatCompactUsd(token.marketCap)
                      : null;

                    return (
                      <li key={token.address}>
                        <Link
                          to={`/invest/us-stocks/${token.address}`}
                          className="group flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="shrink-0 w-10 h-10 rounded-full overflow-hidden bg-muted border border-border flex items-center justify-center">
                              <StockLogo icon={token.icon} symbol={token.symbol} />
                            </div>

                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-foreground truncate">
                                {token.displayName}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
                                <span className="font-mono uppercase">
                                  {token.symbol}
                                </span>
                                {mcapLabel && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="hidden sm:inline"
                                    >
                                      ·
                                    </span>
                                    <span className="hidden sm:inline font-mono tabular-nums">
                                      Mkt cap {mcapLabel}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            {priceLabel ? (
                              <span className="font-mono tabular-nums text-base font-semibold text-foreground">
                                {priceLabel}
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-primary">
                                View
                              </span>
                            )}
                            <ChevronRight className="h-4 w-4 text-muted-foreground/60 group-hover:text-foreground transition-colors" />
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}

              {!search.trim() && visibleCount < filteredTokens.length && (
                <div className="border-t border-border px-4 py-4 sm:px-5 flex items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full border-border bg-card hover:bg-muted text-xs sm:text-sm"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  >
                    Load more ({filteredTokens.length - visibleCount} remaining)
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="rounded-full text-xs sm:text-sm text-muted-foreground hover:text-foreground"
                    onClick={() => setVisibleCount(filteredTokens.length)}
                  >
                    Show all
                  </Button>
                </div>
              )}
            </>
          )}
        </section>

        {/* Heatmap dialog */}
        <Dialog open={heatmapOpen} onOpenChange={setHeatmapOpen}>
          <DialogContent className="max-w-4xl w-full bg-card border-border">
            <DialogHeader>
              <DialogTitle className="font-serif text-2xl font-normal tracking-tight text-foreground">
                Global stock market heatmap
              </DialogTitle>
            </DialogHeader>
            <div className="mt-2 h-[60vh] sm:h-[70vh] w-full">
              <StockHeatmapWidget />
            </div>
          </DialogContent>
        </Dialog>

        {/* Sunrise RFQ Orders dialog */}
        <SunriseOrdersDialog
          open={ordersOpen}
          onOpenChange={setOrdersOpen}
          walletAddress={solanaAddress}
          privyUserId={user?.id}
        />
      </div>
    </AppShell>
  );
};

export default InvestUSStocks;
