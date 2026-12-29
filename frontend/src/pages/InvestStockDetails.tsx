import { AppShell } from "@/components/layout/AppShell";
import SunriseOrdersDialog from "@/components/SunriseOrdersDialog";
import TradingViewWidget from "@/components/TradingViewWidget";
import TokensPriceChart from "@/components/TokensPriceChart";
import { ArrowLeft, ClipboardList } from "lucide-react";
import { Link, useParams, useLocation } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePrivy } from "@privy-io/react-auth";
import {
  useWallets as useSolanaWallets,
  useSignTransaction,
} from "@privy-io/react-auth/solana";
import {
  getTradingViewSymbol,
  getUsMarketSession,
  type MarketSessionInfo,
} from "@/services/sunriseService";

import { STAT_BLOCKS } from "./stock-details/stockDetailsUtils";
import { useTokenDetails } from "./stock-details/useTokenDetails";
import { useHoldings } from "./stock-details/useHoldings";
import { useTradeDialog } from "./stock-details/useTradeDialog";
import StockHeader from "./stock-details/StockHeader";
import StockEnrichment from "./stock-details/StockEnrichment";
import SunriseFundamentals from "./stock-details/SunriseFundamentals";
import TradeDialog from "./stock-details/TradeDialog";

const QUICK_BUY_PRESETS = [25, 50, 100, 250] as const;

interface SolanaWalletLike {
  address?: string;
  walletClientType?: string;
  chainType?: string;
  chain?: string;
}

interface LinkedAccountLike {
  type?: string;
  chainType?: string;
  chain?: string;
  address?: string;
}

interface StockPositionCardProps {
  symbol: string;
  isSunriseToken: boolean;
  marketSession: MarketSessionInfo;
  sharesLoading: boolean;
  userShares: string | null;
  liveSharePrice: number | null | undefined;
  usdcBalance: string | null;
  buyLabel: string;
  sellLabel: string;
  onQuickBuy: (amount: string) => void;
  onBuy: () => void;
  onSell: () => void;
}

function StockPositionCard({
  symbol,
  isSunriseToken,
  marketSession,
  sharesLoading,
  userShares,
  liveSharePrice,
  usdcBalance,
  buyLabel,
  sellLabel,
  onQuickBuy,
  onBuy,
  onSell,
}: StockPositionCardProps) {
  const numericShares = userShares != null ? Number(userShares) : 0;
  const hasShares = !Number.isNaN(numericShares) && numericShares > 0;
  const estimatedUsd =
    hasShares && liveSharePrice != null ? numericShares * liveSharePrice : null;

  return (
    <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
      {/* Header row: kicker + session pill */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          YOUR POSITION
        </span>

        {isSunriseToken && (
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border shrink-0 ${
              marketSession.isOpen
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"
                : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25"
            }`}
            title={marketSession.sublabel}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                marketSession.isOpen ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
              }`}
            />
            <span>{marketSession.label}</span>
          </div>
        )}
      </div>

      {/* Share holdings */}
      <div className="space-y-1">
        {sharesLoading ? (
          <div className="space-y-1.5">
            <Skeleton className="h-7 w-36" />
            <Skeleton className="h-4 w-24" />
          </div>
        ) : hasShares ? (
          <>
            <p className="font-mono tabular-nums text-2xl font-semibold text-foreground">
              {numericShares.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 6,
              })}{" "}
              <span className="text-sm font-medium text-muted-foreground">{symbol}</span>
            </p>
            {estimatedUsd != null && (
              <p className="font-mono tabular-nums text-xs text-muted-foreground">
                ≈ $
                {estimatedUsd.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{" "}
                USDC
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No shares held yet</p>
        )}
      </div>

      {/* Available cash */}
      <div className="pt-3 border-t border-border/60 flex items-center justify-between text-xs">
        <span className="text-muted-foreground">Available cash</span>
        {sharesLoading ? (
          <Skeleton className="h-4 w-20" />
        ) : (
          <span className="font-mono tabular-nums font-medium text-foreground">
            {usdcBalance != null ? `${usdcBalance} USDC` : "0 USDC"}
          </span>
        )}
      </div>

      {/* Quick 1-tap Buy preset pills */}
      <div className="space-y-2">
        <p className="text-[11px] font-medium text-muted-foreground">Quick buy</p>
        <div className="grid grid-cols-4 gap-2">
          {QUICK_BUY_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onQuickBuy(String(preset))}
              className="rounded-full border border-border bg-muted/40 hover:bg-muted py-1.5 text-xs font-mono tabular-nums font-medium text-foreground transition-colors"
            >
              ${preset}
            </button>
          ))}
        </div>
      </div>

      {/* Primary Buy / Secondary Sell pills */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <Button
          type="button"
          className="flex-1 h-10 rounded-full font-semibold"
          variant="default"
          onClick={onBuy}
        >
          {buyLabel}
        </Button>
        <Button
          type="button"
          className="flex-1 h-10 rounded-full font-semibold"
          variant="outline"
          onClick={onSell}
        >
          {sellLabel}
        </Button>
      </div>

      {isSunriseToken && (
        <p className="text-[11px] text-muted-foreground text-center leading-relaxed">
          1:1 backed shares · Zero gas fees when sponsored
        </p>
      )}
    </div>
  );
}

const InvestStockDetails = () => {
  const { mint } = useParams<{ mint: string }>();
  const { user } = usePrivy();
  const { wallets } = useSolanaWallets();
  const { signTransaction } = useSignTransaction();
  const [ordersOpen, setOrdersOpen] = useState(false);

  const marketSession = useMemo(() => getUsMarketSession(), []);

  // Resolve user's Solana wallet address for the Orders dialog
  const solanaAddress = useMemo(() => {
    const walletList = wallets as unknown as SolanaWalletLike[];
    const active = walletList.find(
      (w) =>
        w.walletClientType === "solana" ||
        w.chainType === "solana" ||
        w.chain === "solana",
    );
    if (active?.address) return active.address;
    if (walletList[0]?.address) return walletList[0].address;

    const linkedAccounts = (user?.linkedAccounts ?? []) as unknown as LinkedAccountLike[];
    const linked = linkedAccounts.find(
      (a) =>
        (a.type === "wallet" || a.type === "smart_wallet") &&
        (a.chainType === "solana" || a.chain === "solana"),
    );
    return linked?.address;
  }, [wallets, user]);

  // ── Data hooks ──────────────────────────────────────────────────────────────
  const {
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
  } = useTokenDetails(mint);

  const {
    userShares,
    setUserShares,
    sharesLoading,
    usdcBalance,
    usdcBalanceRaw,
  } = useHoldings(token, user, wallets, mint);

  // ── Trade hooks ─────────────────────────────────────────────────────────────
  const buyTrade = useTradeDialog({
    direction: "buy",
    token,
    isSunriseToken,
    wallets,
    signTransaction,
    user,
    usdcBalanceRaw,
    userShares,
    setUserShares,
  });

  const sellTrade = useTradeDialog({
    direction: "sell",
    token,
    isSunriseToken,
    wallets,
    signTransaction,
    user,
    usdcBalanceRaw,
    userShares,
    setUserShares,
  });

  // ── Auto-open trade dialog when redirected from ChatGPT / Claude ─────────────
  const location = useLocation();
  const autoOpened = useRef(false);
  const buyOpenWithAmountRef = useRef(buyTrade.openDialogWithAmount);
  buyOpenWithAmountRef.current = buyTrade.openDialogWithAmount;
  const sellOpenWithAmountRef = useRef(sellTrade.openDialogWithAmount);
  sellOpenWithAmountRef.current = sellTrade.openDialogWithAmount;

  useEffect(() => {
    if (!token || autoOpened.current) return;

    const searchString = location.search || window.location.search || "";
    const searchParams = new URLSearchParams(searchString);
    let amount = searchParams.get("amount");
    let shares = searchParams.get("shares");
    let action = searchParams.get("action");

    if (!amount && !shares && !action && window.location.hash.includes("?")) {
      const hashParams = new URLSearchParams(window.location.hash.split("?")[1]);
      amount = hashParams.get("amount");
      shares = hashParams.get("shares");
      action = hashParams.get("action");
    }

    if (!amount && !shares && !action) return;

    autoOpened.current = true;

    const timer = setTimeout(() => {
      if (action === "sell" || shares) {
        sellOpenWithAmountRef.current(shares || amount || "");
      } else {
        buyOpenWithAmountRef.current(amount || "");
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [token, location.search]);

  // Scale legacy chart candles to match latest tokensAsset price
  const scaledLegacyCandles = useMemo(() => {
    if (!tokensPriceChart?.candles?.length) return [];
    if (tokensAsset?.price != null) {
      const originalLastClose =
        tokensPriceChart.candles[tokensPriceChart.candles.length - 1].close;
      if (originalLastClose && originalLastClose > 0) {
        const ratio = tokensAsset.price / originalLastClose;
        return tokensPriceChart.candles.map((c) => ({
          ...c,
          open: c.open * ratio,
          high: c.high * ratio,
          low: c.low * ratio,
          close: c.close * ratio,
        }));
      }
    }
    return tokensPriceChart.candles;
  }, [tokensPriceChart, tokensAsset?.price]);

  const sunriseTicker = sunriseToken?.stock?.ticker || sunriseToken?.symbol;
  const liveSharePrice = tokensAsset?.price ?? latestChartPrice ?? token?.usdPrice;

  const positionCard = token ? (
    <StockPositionCard
      symbol={token.symbol}
      isSunriseToken={isSunriseToken}
      marketSession={marketSession}
      sharesLoading={sharesLoading}
      userShares={userShares}
      liveSharePrice={liveSharePrice}
      usdcBalance={usdcBalance}
      buyLabel="Buy"
      sellLabel="Sell"
      onQuickBuy={(preset) => buyTrade.openDialogWithAmount(preset)}
      onBuy={buyTrade.openDialog}
      onSell={sellTrade.openDialog}
    />
  ) : null;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <AppShell
      subtitle={token ? `${token.symbol} · US Stocks` : "US Stocks"}
      maxWidth="default"
    >
      <div className="space-y-6">
        {/* Top Navigation Row */}
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/invest/us-stocks"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to US stocks</span>
          </Link>

          {isSunriseToken && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="lg:hidden rounded-full text-xs inline-flex items-center gap-1.5"
              onClick={() => setOrdersOpen(true)}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>My Orders</span>
            </Button>
          )}
        </div>

        {/* Loading State */}
        {loading && (
          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <p className="text-sm text-muted-foreground">Loading stock details...</p>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-4">
                <Skeleton className="h-28 w-full rounded-2xl" />
                <Skeleton className="h-80 w-full rounded-2xl" />
              </div>
              <div className="hidden lg:block lg:col-span-4">
                <Skeleton className="h-72 w-full rounded-2xl" />
              </div>
            </div>
          </div>
        )}

        {/* Error State */}
        {error && !loading && (
          <div className="rounded-2xl border border-border bg-card p-6">
            <p className="text-sm text-destructive dark:text-red-400 break-words">{error}</p>
          </div>
        )}

        {/* Editorial Brokerage Split (8 / 4) */}
        {!loading && !error && token && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column (8 cols) */}
            <div className="lg:col-span-8 space-y-6">
              <StockHeader
                token={token}
                sunriseToken={sunriseToken}
                tokensAsset={tokensAsset}
                latestChartPrice={latestChartPrice}
              />

              {/* Lifted Chart Card */}
              {isSunriseToken && sunriseToken ? (
                sunriseTicker ? (
                  <div className="rounded-2xl border border-border bg-card overflow-hidden">
                    <div className="h-[340px] sm:h-[400px] w-full">
                      <TradingViewWidget
                        symbol={getTradingViewSymbol(sunriseTicker, sunriseToken.stock?.exchange)}
                      />
                    </div>
                  </div>
                ) : null
              ) : scaledLegacyCandles.length > 0 && tokensPriceChart ? (
                <div className="rounded-2xl border border-border bg-card overflow-hidden p-5 sm:p-6">
                  <TokensPriceChart
                    candles={scaledLegacyCandles}
                    interval={tokensPriceChart.interval}
                    symbol={token.symbol}
                    lastUpdated={chartLastUpdated}
                    refreshing={chartRefreshing}
                  />
                </div>
              ) : tokensLoading ? (
                <div className="rounded-2xl border border-border bg-card p-6">
                  <Skeleton className="h-64 w-full rounded-xl" />
                </div>
              ) : null}

              {/* In-flow Position & Trade Card on < lg (avoids stacked mobile bottom bars) */}
              <div className="lg:hidden">{positionCard}</div>

              {/* Fundamentals / Enrichment */}
              {isSunriseToken && sunriseToken ? (
                <SunriseFundamentals detail={sunriseToken} />
              ) : (
                <StockEnrichment
                  token={token}
                  tokensAsset={tokensAsset}
                  tokensLoading={tokensLoading}
                  tokensPriceChart={tokensPriceChart}
                  statBlocks={STAT_BLOCKS}
                />
              )}
            </div>

            {/* Right Sticky Rail (4 cols on lg+) */}
            <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20 space-y-4">
              {positionCard}

              {isSunriseToken && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full rounded-full text-xs inline-flex items-center justify-center gap-1.5 text-muted-foreground hover:text-foreground"
                  onClick={() => setOrdersOpen(true)}
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>My Orders</span>
                </Button>
              )}
            </aside>
          </div>
        )}
      </div>

      {/* Trade dialogs */}
      <TradeDialog
        trade={buyTrade}
        tokenSymbol={token?.symbol}
        direction="buy"
        isSunriseToken={isSunriseToken}
        availableRaw={usdcBalanceRaw}
        availableLabel={
          sharesLoading
            ? "Checking..."
            : usdcBalance != null
            ? `${usdcBalance} USDC`
            : "0 USDC"
        }
      />
      <TradeDialog
        trade={sellTrade}
        tokenSymbol={token?.symbol}
        direction="sell"
        isSunriseToken={isSunriseToken}
        availableRaw={userShares != null ? Number(userShares) : null}
        availableLabel={
          sharesLoading
            ? "Checking..."
            : userShares != null
            ? `${userShares} ${token?.symbol}`
            : `0 ${token?.symbol}`
        }
      />

      {/* Sunrise RFQ Orders dialog */}
      <SunriseOrdersDialog
        open={ordersOpen}
        onOpenChange={setOrdersOpen}
        walletAddress={solanaAddress}
        privyUserId={user?.id}
      />
    </AppShell>
  );
};

export default InvestStockDetails;
