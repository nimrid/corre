import { AppShell } from "@/components/layout/AppShell";
import SunriseOrdersDialog from "@/components/SunriseOrdersDialog";
import { ArrowLeft, ClipboardList } from "lucide-react";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { usePrivy } from "@privy-io/react-auth";
import {
  useWallets as useSolanaWallets,
  useSignTransaction,
} from "@privy-io/react-auth/solana";
import { getUsMarketSession } from "@/services/sunriseService";

import { STAT_BLOCKS } from "./stock-details/stockDetailsUtils";
import { useTokenDetails } from "./stock-details/useTokenDetails";
import { useHoldings } from "./stock-details/useHoldings";
import { useTradeDialog } from "./stock-details/useTradeDialog";
import StockHeader from "./stock-details/StockHeader";
import StockEnrichment from "./stock-details/StockEnrichment";
import SunriseFundamentals from "./stock-details/SunriseFundamentals";
import TradeDialog from "./stock-details/TradeDialog";

const InvestStockDetails = () => {
  const { t } = useTranslation();
  const { mint } = useParams<{ mint: string }>();
  const navigate = useNavigate();
  const { user } = usePrivy();
  const { wallets } = useSolanaWallets();
  const { signTransaction } = useSignTransaction();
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
        sellTrade.openDialogWithAmount(shares || amount || "");
      } else {
        buyTrade.openDialogWithAmount(amount || "");
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [token, location.search]);

  const holdingsAndActions = token ? (
    <div className="space-y-3">
      {/* User holdings */}
      <div className="rounded-xl bg-secondary/40 border border-border/60 p-3.5 flex items-center justify-between gap-3 text-sm">
        <div className="flex flex-col">
          <span className="text-xs text-muted-foreground">
            {t("invest_stock_details.your_holdings")}
          </span>
          <span className="mt-1 font-semibold">
            {sharesLoading ? (
              "Checking..."
            ) : userShares != null && Number(userShares) > 0 ? (
            <div className="flex flex-col font-mono tabular-nums">
                <span>
                  {Number(userShares).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 6,
                  })}{" "}
                  shares
                </span>
                {(tokensAsset?.price ?? latestChartPrice ?? token.usdPrice) != null && (
                  <span className="text-muted-foreground text-xs font-normal mt-0.5">
                    ≈ $
                    {(
                      Number(userShares) *
                      (tokensAsset?.price ?? latestChartPrice ?? token.usdPrice ?? 0)
                    ).toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    USDC
                  </span>
                )}
              </div>
            ) : (
              "No shares detected"
            )}
          </span>
        </div>

        {isSunriseToken && (
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border shrink-0 ${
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

      {/* Actions */}
      <div className="pt-1 flex flex-col sm:flex-row gap-3">
        <Button
          type="button"
          className="flex-1 rounded-full font-semibold"
          variant="default"
          onClick={buyTrade.openDialog}
        >
          {t("invest_stock_details.buy")}
        </Button>
        <Button
          type="button"
          className="flex-1 rounded-full font-semibold"
          variant="default"
          onClick={sellTrade.openDialog}
        >
          {t("invest_stock_details.sell")}
        </Button>
      </div>
    </div>
  ) : null;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <AppShell
      subtitle={token ? `${token.symbol} · US Stocks` : "US Stocks"}
      maxWidth="narrow"
    >
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate("/invest/us-stocks")}
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t("invest_stock_details.back_to_us_stocks")}</span>
          </button>

          {isSunriseToken && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full text-xs sm:text-sm inline-flex items-center gap-1.5"
              onClick={() => setOrdersOpen(true)}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>My Orders</span>
            </Button>
          )}
        </div>

        <div className="glass-card p-6 sm:p-8 rounded-2xl space-y-6">
          {loading && (
            <p className="text-sm text-muted-foreground">{t("invest_stock_details.loading")}</p>
          )}

          {error && !loading && (
            <p className="text-sm text-destructive break-words">{error}</p>
          )}

          {!loading && !error && token && (
            <>
              <StockHeader
                token={token}
                sunriseToken={sunriseToken}
                tokensAsset={tokensAsset}
                latestChartPrice={latestChartPrice}
              />

              {isSunriseToken && sunriseToken ? (
                <SunriseFundamentals detail={sunriseToken}>
                  {holdingsAndActions}
                </SunriseFundamentals>
              ) : (
                <StockEnrichment
                  token={token}
                  tokensAsset={tokensAsset}
                  tokensLoading={tokensLoading}
                  tokensPriceChart={tokensPriceChart}
                  chartLastUpdated={chartLastUpdated}
                  chartRefreshing={chartRefreshing}
                  statBlocks={STAT_BLOCKS}
                >
                  {holdingsAndActions}
                </StockEnrichment>
              )}
            </>
          )}
        </div>
      </div>

      {/* Trade dialogs */}
      <TradeDialog
        trade={buyTrade}
        tokenSymbol={token?.symbol}
        direction="buy"
        isSunriseToken={isSunriseToken}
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
