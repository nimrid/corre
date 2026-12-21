import { AppShell } from "@/components/layout/AppShell";
import StockHeatmapWidget from "@/components/StockHeatmapWidget";
import SunriseOrdersDialog from "@/components/SunriseOrdersDialog";
import {
  ArrowLeft,
  ChevronLeft,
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
import {
  STOCK_CATEGORIES,
  classifyStockCategory,
  filterAndSortStocks,
  paginateItems,
  type StockCategoryKey,
  type StockSortKey,
} from "@/utils/investingHelpers";
import { getErrorMessage } from "@/services/solanaSponsorship";
import { cn } from "@/lib/utils";

interface WalletMetadataFields {
  address?: string;
  walletClientType?: string;
  chainType?: string;
  chain?: string;
}

interface LinkedAccountFields {
  type?: string;
  chainType?: string;
  chain?: string;
  address?: string;
}

const PAGE_SIZE = 12;

const SORT_OPTIONS: { key: StockSortKey; label: string }[] = [
  { key: "marketCap", label: "Market cap" },
  { key: "priceDesc", label: "Price ↓" },
  { key: "priceAsc", label: "Price ↑" },
  { key: "alpha", label: "A–Z" },
];

function getPaginationWindow(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }

  const pages = new Set<number>([1, totalPages]);
  for (let p = currentPage - 1; p <= currentPage + 1; p += 1) {
    if (p > 1 && p < totalPages) {
      pages.add(p);
    }
  }

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result: Array<number | "ellipsis"> = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const page = sorted[i];
    const prev = sorted[i - 1];
    if (prev !== undefined) {
      if (page - prev === 2) {
        result.push(prev + 1);
      } else if (page - prev > 2) {
        result.push("ellipsis");
      }
    }
    result.push(page);
  }

  return result;
}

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
  const [category, setCategory] = useState<StockCategoryKey>("all");
  const [sort, setSort] = useState<StockSortKey>("marketCap");
  const [page, setPage] = useState(1);
  const [heatmapOpen, setHeatmapOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);

  const marketSession = useMemo(() => getUsMarketSession(), []);

  // Resolve user's Solana wallet address for the Orders dialog
  const solanaAddress = useMemo(() => {
    const active = wallets.find((w) => {
      const meta = w as WalletMetadataFields;
      return (
        meta.walletClientType === "solana" ||
        meta.chainType === "solana" ||
        meta.chain === "solana"
      );
    });
    if (active?.address) return active.address;
    if (wallets[0]?.address) return wallets[0].address;

    const linked = (user?.linkedAccounts ?? []).find((a) => {
      const acc = a as LinkedAccountFields;
      return (
        (acc.type === "wallet" || acc.type === "smart_wallet") &&
        (acc.chainType === "solana" || acc.chain === "solana")
      );
    }) as LinkedAccountFields | undefined;
    return linked?.address;
  }, [wallets, user]);

  const loadTokens = useCallback(async (forceRefresh = false) => {
    try {
      setLoading(true);
      setError(null);
      const items = await fetchSunriseStocks(forceRefresh);
      setTokens(items);
    } catch (err: unknown) {
      setError(getErrorMessage(err) || "Failed to load Sunrise US stocks");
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
      } catch (err: unknown) {
        if (mounted) {
          setError(getErrorMessage(err) || "Failed to load Sunrise US stocks");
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

  const isSearching = search.trim().length > 0;

  const categoryCounts = useMemo(() => {
    const counts = new Map<StockCategoryKey, number>();
    counts.set("all", tokens.length);
    counts.set("popular", Math.min(12, tokens.length));

    for (const token of tokens) {
      const cat = classifyStockCategory(token);
      if (cat) {
        counts.set(cat, (counts.get(cat) ?? 0) + 1);
      }
    }
    return counts;
  }, [tokens]);

  const visibleCategories = useMemo(
    () =>
      STOCK_CATEGORIES.filter(
        (item) =>
          item.key === "all" ||
          item.key === "popular" ||
          (categoryCounts.get(item.key) ?? 0) >= 1,
      ),
    [categoryCounts],
  );

  const marketLeaders = useMemo(
    () =>
      filterAndSortStocks(tokens, {
        query: "",
        category: "popular",
        sort: "marketCap",
      }).slice(0, 4),
    [tokens],
  );

  const filteredTokens = useMemo(
    () =>
      filterAndSortStocks(tokens, {
        query: search,
        category,
        sort,
      }),
    [tokens, search, category, sort],
  );

  const paginated = useMemo(
    () => paginateItems(filteredTokens, page, PAGE_SIZE),
    [filteredTokens, page],
  );

  const paginationWindow = useMemo(
    () => getPaginationWindow(paginated.page, paginated.totalPages),
    [paginated.page, paginated.totalPages],
  );

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
  };

  const handleCategoryChange = (nextCategory: StockCategoryKey) => {
    setCategory(nextCategory);
    setPage(1);
  };

  const handleSortChange = (nextSort: StockSortKey) => {
    setSort(nextSort);
    setPage(1);
  };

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
        <header className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-5">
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
              Own 190+ real US stocks & ETFs backed 1:1 via Backpack Securities — buy or sell directly in USD.
            </p>
          </div>

          {/* Integrated Instant Search Bar */}
          <div className="relative max-w-xl">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search by ticker or company (e.g. NVDA, AAPL, VOO)..."
              aria-label="Search US stocks by ticker or company"
              className="h-11 pl-10 pr-10 rounded-xl bg-card border-border text-sm text-foreground placeholder:text-muted-foreground focus-visible:ring-2"
            />
            {search && (
              <button
                type="button"
                onClick={() => handleSearchChange("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Market Leaders Spotlight */}
        {!isSearching && !loading && !error && marketLeaders.length > 0 && (
          <section aria-label="Market leaders" className="space-y-3">
            <div className="flex items-baseline justify-between gap-2 px-0.5">
              <h2 className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                MARKET LEADERS
              </h2>
              <span className="text-xs text-muted-foreground">
                Largest by market cap
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {marketLeaders.map((token) => {
                const priceLabel = formatPrice(token.usdPrice);
                const mcapLabel = token.marketCap
                  ? formatCompactUsd(token.marketCap)
                  : null;

                return (
                  <Link
                    key={token.address}
                    to={`/invest/us-stocks/${token.address}`}
                    className="group rounded-2xl border border-border bg-card p-4 hover:border-foreground/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-muted border border-border flex items-center justify-center shrink-0">
                          <StockLogo icon={token.icon} symbol={token.symbol} />
                        </div>
                        <span className="font-mono text-sm font-semibold uppercase text-foreground truncate">
                          {token.symbol}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-muted-foreground/60 group-hover:text-foreground transition-colors shrink-0" />
                    </div>

                    <p className="text-sm font-medium text-foreground truncate">
                      {token.displayName}
                    </p>

                    <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-border/60">
                      {priceLabel ? (
                        <span className="font-mono tabular-nums text-xl font-semibold text-foreground">
                          {priceLabel}
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-primary">
                          View
                        </span>
                      )}
                      {mcapLabel && (
                        <span className="font-mono tabular-nums text-xs text-muted-foreground">
                          {mcapLabel}
                        </span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* Directory Card */}
        <section
          aria-label="US Stocks directory"
          className="rounded-2xl border border-border bg-card overflow-hidden"
        >
          {/* Category & Sort Toolbar */}
          {!loading && !error && tokens.length > 0 && (
            <div className="p-4 sm:p-5 border-b border-border space-y-3">
              {!isSearching && (
                <div
                  role="group"
                  aria-label="Stock categories"
                  className="flex items-center gap-1.5 overflow-x-auto pb-1"
                >
                  {visibleCategories.map((cat) => {
                    const active = category === cat.key;
                    const count = categoryCounts.get(cat.key) ?? 0;

                    return (
                      <button
                        key={cat.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleCategoryChange(cat.key)}
                        className={cn(
                          "inline-flex items-center gap-1.5 shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:text-foreground hover:bg-muted/60",
                        )}
                      >
                        <span>{cat.label}</span>
                        <span
                          className={cn(
                            "font-mono tabular-nums text-[11px]",
                            active
                              ? "text-primary-foreground/80"
                              : "text-muted-foreground/80",
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono tabular-nums text-xs text-muted-foreground">
                  {isSearching
                    ? paginated.totalItems === 0
                      ? "0 matching stocks"
                      : paginated.totalItems <= PAGE_SIZE
                        ? `${paginated.totalItems} matching ${paginated.totalItems === 1 ? "stock" : "stocks"}`
                        : `Showing ${paginated.startIndex}–${paginated.endIndex} of ${paginated.totalItems} matching stocks`
                    : `Showing ${paginated.startIndex}–${paginated.endIndex} of ${paginated.totalItems}`}
                </span>

                <div
                  className="flex flex-wrap items-center gap-1"
                  aria-label="Sort stocks"
                >
                  {SORT_OPTIONS.map((opt) => {
                    const active = sort === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSortChange(opt.key)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background text-muted-foreground border-border hover:text-foreground hover:bg-muted/60",
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Loading State */}
          {loading && (
            <div
              className="p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-2.5"
              aria-busy="true"
            >
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-4 rounded-xl border border-border/70 bg-background/40 p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Skeleton className="h-10 w-10 rounded-full shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-4 w-36" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                  </div>
                  <Skeleton className="h-4 w-16 shrink-0" />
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
                  <p className="text-xs text-destructive dark:text-red-400 break-words">
                    {error}
                  </p>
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

          {/* Empty / 2-Column Paginated Grid */}
          {!loading && !error && (
            <>
              {paginated.items.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2">
                  <p className="text-sm font-medium text-foreground">
                    {tokens.length === 0
                      ? "No US stocks available"
                      : isSearching
                        ? `No stocks matched "${search.trim()}"`
                        : "No US stocks in this category"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {tokens.length === 0
                      ? "Please check back shortly."
                      : isSearching
                        ? "Try another ticker symbol or company name."
                        : "Choose another category to browse available stocks."}
                  </p>
                  {isSearching && tokens.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-2 rounded-full border-border bg-background hover:bg-muted text-xs"
                      onClick={() => handleSearchChange("")}
                    >
                      Clear search
                    </Button>
                  )}
                </div>
              ) : (
                <div className="p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {paginated.items.map((token) => {
                    const priceLabel = formatPrice(token.usdPrice);
                    const mcapLabel = token.marketCap
                      ? formatCompactUsd(token.marketCap)
                      : null;

                    return (
                      <Link
                        key={token.address}
                        to={`/invest/us-stocks/${token.address}`}
                        className="group flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/40 px-3.5 py-3 hover:bg-muted/50 hover:border-foreground/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    Mkt cap {mcapLabel}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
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
                    );
                  })}
                </div>
              )}

              {/* Numbered Pagination Footer */}
              {paginated.totalPages > 1 && (
                <div className="border-t border-border px-4 py-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono tabular-nums text-xs text-muted-foreground">
                    Page {paginated.page} of {paginated.totalPages}
                  </span>

                  <nav
                    aria-label="Stocks pagination"
                    className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label="Previous page"
                      disabled={paginated.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="h-8 rounded-full border-border bg-background hover:bg-muted px-2.5 sm:px-3 text-xs inline-flex items-center gap-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Previous</span>
                    </Button>

                    <div className="flex items-center gap-1">
                      {paginationWindow.map((entry, idx) =>
                        entry === "ellipsis" ? (
                          <span
                            key={`ellipsis-${idx}`}
                            className="px-1.5 text-xs text-muted-foreground select-none"
                            aria-hidden="true"
                          >
                            …
                          </span>
                        ) : (
                          <button
                            key={entry}
                            type="button"
                            onClick={() => setPage(entry)}
                            aria-current={entry === paginated.page ? "page" : undefined}
                            aria-label={`Page ${entry}`}
                            className={cn(
                              "h-8 min-w-8 rounded-full border px-2 font-mono tabular-nums text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              entry === paginated.page
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-muted-foreground border-border hover:text-foreground hover:bg-muted/60",
                            )}
                          >
                            {entry}
                          </button>
                        ),
                      )}
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label="Next page"
                      disabled={paginated.page >= paginated.totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(paginated.totalPages, p + 1))
                      }
                      className="h-8 rounded-full border-border bg-background hover:bg-muted px-2.5 sm:px-3 text-xs inline-flex items-center gap-1"
                    >
                      <span className="hidden sm:inline">Next</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Button>
                  </nav>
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
