import Navigation from "@/components/Navigation";
import StockHeatmapWidget from "@/components/StockHeatmapWidget";
import StockAdvisor from "@/components/StockAdvisor";
import SunriseOrdersDialog from "@/components/SunriseOrdersDialog";
import { ArrowLeft, Grid3X3, Search, ShieldCheck, ClipboardList, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  fetchSunriseStocks,
  formatCompactUsd,
  getUsMarketSession,
  type SunriseStockItem,
} from "@/services/sunriseService";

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

  return <span>{symbol.slice(0, 3).toUpperCase()}</span>;
}

const InvestUSStocks = () => {
  const navigate = useNavigate();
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

  useEffect(() => {
    let mounted = true;

    const loadTokens = async () => {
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

    void loadTokens();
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
    <div className="min-h-screen bg-background text-foreground">
      <Navigation />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-24 space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate("/invest")}
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Invest</span>
          </button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full text-xs sm:text-sm inline-flex items-center gap-1.5"
              onClick={() => setOrdersOpen(true)}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Orders</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full text-xs sm:text-sm inline-flex items-center gap-1.5"
              onClick={() => setHeatmapOpen(true)}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Market heatmap</span>
              <span className="xs:hidden">Heatmap</span>
            </Button>
          </div>
        </div>

        <div className="glass-card p-6 sm:p-8 rounded-2xl space-y-6">
          {/* Header & Market Status */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  US Stocks
                </h1>
                <Badge variant="secondary" className="gap-1 text-xs font-medium">
                  <ShieldCheck className="w-3 h-3 text-primary" />
                  <span>1:1 Backed • Sunrise</span>
                </Badge>
              </div>

              {/* Live US Equity Market Session Pill */}
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                  marketSession.isOpen
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                    : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"
                }`}
                title={marketSession.sublabel}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    marketSession.isOpen ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                  }`}
                />
                <span>{marketSession.label}</span>
              </div>
            </div>

            <p className="text-sm text-muted-foreground">
              Browse {tokens.length > 0 ? `${tokens.length} ` : ""}tokenized US equities on Solana, backed 1:1 by real shares via Backpack Securities.{" "}
              <span className="text-xs opacity-80">({marketSession.sublabel})</span>
            </p>
          </div>

          <StockAdvisor stocks={tokens} />

          {/* Search input */}
          {!loading && !error && tokens.length > 0 && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by ticker or company (e.g. NVDA, Apple, Tesla)..."
                  className="pl-10 pr-9 rounded-xl bg-secondary/30 border-border/60"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
                <span>
                  {search.trim()
                    ? `${filteredTokens.length} matching ${filteredTokens.length === 1 ? "stock" : "stocks"}`
                    : `Showing ${displayedTokens.length} of ${tokens.length} stocks`}
                </span>
                <span>Sorted by market cap</span>
              </div>
            </div>
          )}

          {loading && (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-16 rounded-xl bg-secondary/30 border border-border/40 animate-pulse"
                />
              ))}
            </div>
          )}

          {error && !loading && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 space-y-2">
              <p className="text-sm text-red-500 break-words">{error}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => window.location.reload()}
              >
                Try again
              </Button>
            </div>
          )}

          {!loading && !error && (
            <div className="space-y-4">
              {displayedTokens.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">
                  {search.trim()
                    ? `No Sunrise stocks matched "${search.trim()}".`
                    : "No US tokenized stocks returned from Sunrise."}
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {displayedTokens.map((token) => {
                    const priceLabel = formatPrice(token.usdPrice);
                    const mcapLabel = token.marketCap ? formatCompactUsd(token.marketCap) : null;

                    return (
                      <li
                        key={token.address}
                        className="flex items-center gap-3 rounded-xl bg-secondary/40 border border-border/60 px-3 py-3 sm:px-4 sm:py-3.5 cursor-pointer hover:bg-secondary/65 hover:border-primary/40 transition-all"
                        onClick={() => navigate(`/invest/us-stocks/${token.address}`)}
                      >
                        <div className="flex-shrink-0 w-10 h-10 rounded-full overflow-hidden bg-muted flex items-center justify-center text-xs font-semibold border border-border/40">
                          <StockLogo icon={token.icon} symbol={token.symbol} />
                        </div>

                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold truncate">{token.displayName}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-xs text-muted-foreground font-medium uppercase tracking-wide">
                              {token.symbol}
                            </span>
                            {mcapLabel && (
                              <span className="text-[11px] text-muted-foreground/80">
                                • Mcap {mcapLabel}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-right whitespace-nowrap">
                          {priceLabel ? (
                            <p className="text-sm font-semibold">{priceLabel}</p>
                          ) : (
                            <span className="text-xs font-medium text-primary">View &rarr;</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {!search.trim() && visibleCount < filteredTokens.length && (
                <div className="flex items-center justify-center gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full text-xs sm:text-sm"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  >
                    Show more ({filteredTokens.length - visibleCount} remaining)
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="rounded-full text-xs sm:text-sm"
                    onClick={() => setVisibleCount(filteredTokens.length)}
                  >
                    Show all
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Heatmap dialog */}
        <Dialog open={heatmapOpen} onOpenChange={setHeatmapOpen}>
          <DialogContent className="max-w-4xl w-full">
            <DialogHeader>
              <DialogTitle>Global stock market heatmap</DialogTitle>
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
      </main>
    </div>
  );
};

export default InvestUSStocks;
