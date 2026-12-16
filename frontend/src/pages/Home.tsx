import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePrivy, useWallets as useEvmWallets } from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { toast } from "sonner";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  PiggyBank,
  Plus,
  RefreshCw,
  Shield,
  TrendingUp,
} from "lucide-react";
import { AppShell, useAppShell } from "@/components/layout/AppShell";
import { MCPAgentBanner } from "@/components/MCPAgentBanner";
import { TransactionHistory } from "@/components/dashboard/TransactionHistory";
import { WalletQRDialog } from "@/components/dashboard/WalletComponents";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { US_STOCK_TOKENS } from "@/config/usStockTokens";
import { RWA_TOKENS } from "@/config/rwaTokens";
import {
  usePortfolioBalances,
  type WalletBalanceInput,
} from "@/hooks/usePortfolioBalances";
import { usePajSession } from "@/hooks/usePajSession";
import { useTransactionHistory } from "@/hooks/useTransactionHistory";
import { apiFetch } from "@/services/apiClient";
import {
  fetchJupiterExchangeRate,
  fetchRwaAsset,
  fetchUserRwaHolding,
  getGetEquityConnection,
} from "@/services/getEquityService";
import {
  fetchSunriseStocks,
  type SunriseStockItem,
} from "@/services/sunriseService";
import { fetchTokensAsset } from "@/services/tokensService";
import {
  computePortfolioSummary,
  type WalletNetwork,
} from "@/utils/portfolioMath";
import { cn } from "@/lib/utils";

interface StockHolding {
  mint: string;
  name: string;
  symbol: string;
  amount: number;
  usdValue?: number;
  icon?: string;
  category?: string;
  url?: string;
  isRwa?: boolean;
  localValue?: number;
  localSymbol?: string;
}

interface PrivyLinkedAccountLike {
  type?: string;
  chainType?: string;
  chain_type?: string;
  chain?: string;
  address?: string;
  walletClientType?: string;
}

interface PrivyWalletLike {
  type?: string;
  address?: string;
  walletClientType?: string;
  standardWallet?: {
    name?: string;
  };
}

interface UnifiedHoldingRow {
  key: string;
  kind: "us-stock" | "african-market" | "savings-shielded" | "savings-standard";
  title: string;
  sublabel: string;
  to: string;
  sortUsdValue: number;
  primaryValue: string;
  secondaryValue?: string;
  tertiaryValue?: string;
  iconUrl?: string;
  fallbackText?: string;
}

const USD_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatUsd(value: number): string {
  return USD_FORMATTER.format(Number.isFinite(value) ? value : 0);
}

function formatShares(amount: number): string {
  return amount.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

function truncateAddress(address: string): string {
  if (!address) return "";
  if (address.length <= 14) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function getSolanaWalletLabel(wallet: PrivyWalletLike): string {
  const standardName = wallet.standardWallet?.name;
  if (standardName) {
    return standardName.toLowerCase().includes("privy")
      ? "Embedded"
      : standardName;
  }
  if (!wallet.walletClientType || wallet.walletClientType === "privy") {
    return "Embedded";
  }
  return String(wallet.walletClientType);
}

const HomeContent = () => {
  const { ready, authenticated, user } = usePrivy();
  const { wallets: evmWallets, ready: evmWalletsReady } = useEvmWallets();
  const { wallets: solanaWalletsList, ready: solanaWalletsReady } =
    useSolanaWallets();
  const { openWallets } = useAppShell();
  const navigate = useNavigate();

  const walletsReady = evmWalletsReady && solanaWalletsReady;
  const hasSyncedRef = useRef(false);
  const fetchedStocksAddressRef = useRef<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [activeNetwork, setActiveNetwork] = useState<WalletNetwork>("solana");
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);
  const [stockBalances, setStockBalances] = useState<StockHolding[] | null>(
    null,
  );
  const [stocksLoading, setStocksLoading] = useState(false);
  const [stocksError, setStocksError] = useState<string | null>(null);

  const { sessionToken } = usePajSession();

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Redirect unauthenticated visitors back to landing
  useEffect(() => {
    if (ready && !authenticated) {
      navigate("/");
    }
  }, [ready, authenticated, navigate]);

  // Extract deduplication-ready wallet inputs matching AppShell for React Query cache sharing
  const {
    solanaWalletInputs,
    arcWalletInputs,
    primarySolanaAddress,
    primaryArcAddress,
  } = useMemo(() => {
    if (!authenticated || !user) {
      return {
        solanaWalletInputs: [] as WalletBalanceInput[],
        arcWalletInputs: [] as WalletBalanceInput[],
        primarySolanaAddress: undefined as string | undefined,
        primaryArcAddress: undefined as string | undefined,
      };
    }

    const linkedAccounts = (user.linkedAccounts ??
      []) as PrivyLinkedAccountLike[];
    const linkedWallets = linkedAccounts.filter(
      (a) =>
        a.type === "wallet" ||
        a.type === "smart_wallet" ||
        a.type === "solana",
    );

    const linkedSolana = linkedWallets.filter(
      (a) =>
        a.chainType === "solana" ||
        a.chain_type === "solana" ||
        a.chain === "solana" ||
        (typeof a.address === "string" &&
          a.address.length > 0 &&
          !a.address.startsWith("0x")),
    );

    const linkedEvm = linkedWallets.filter(
      (a) =>
        a.chainType === "ethereum" ||
        a.chain_type === "ethereum" ||
        a.chain === "ethereum" ||
        (typeof a.address === "string" && a.address.startsWith("0x")),
    );

    const evmWalletList = evmWallets as unknown as PrivyWalletLike[];
    const solanaConnectedList = solanaWalletsList as unknown as PrivyWalletLike[];

    const activeSolana =
      solanaConnectedList.length > 0
        ? solanaConnectedList
        : evmWalletList.filter((w) => w.walletClientType === "solana");

    const activeArc = evmWalletList.filter(
      (w) =>
        w.type === "ethereum" ||
        w.walletClientType === "ethereum" ||
        w.walletClientType === "privy" ||
        (typeof w.address === "string" && w.address.startsWith("0x")),
    );

    const solInputs: WalletBalanceInput[] = [
      ...activeSolana.map((w) => ({
        address: w.address,
        label: getSolanaWalletLabel(w),
        isLinked: false,
      })),
      ...linkedSolana.map((a) => ({
        address: a.address,
        label: a.walletClientType === "privy" ? "Embedded" : "Linked",
        isLinked: a.walletClientType !== "privy",
      })),
    ];

    if (
      solInputs.length === 0 &&
      user.wallet?.address &&
      !user.wallet.address.startsWith("0x")
    ) {
      solInputs.push({
        address: user.wallet.address,
        label: "Embedded",
        isLinked: false,
      });
    }

    const arcInputs: WalletBalanceInput[] = [
      ...activeArc.map((w) => ({
        address: w.address,
        label:
          !w.walletClientType || w.walletClientType === "privy"
            ? "Embedded"
            : String(w.walletClientType),
        isLinked: false,
      })),
      ...linkedEvm.map((a) => ({
        address: a.address,
        label: a.walletClientType === "privy" ? "Embedded" : "Linked",
        isLinked: a.walletClientType !== "privy",
      })),
    ];

    if (
      arcInputs.length === 0 &&
      user.wallet?.address &&
      user.wallet.address.startsWith("0x")
    ) {
      arcInputs.push({
        address: user.wallet.address,
        label: "Embedded",
        isLinked: false,
      });
    }

    const primarySol =
      activeSolana[0]?.address ??
      linkedSolana[0]?.address ??
      (user.wallet?.address && !user.wallet.address.startsWith("0x")
        ? user.wallet.address
        : undefined);

    const primaryArc =
      activeArc[0]?.address ??
      linkedEvm[0]?.address ??
      (user.wallet?.address && user.wallet.address.startsWith("0x")
        ? user.wallet.address
        : undefined);

    return {
      solanaWalletInputs: solInputs,
      arcWalletInputs: arcInputs,
      primarySolanaAddress: primarySol,
      primaryArcAddress: primaryArc,
    };
  }, [authenticated, user, solanaWalletsList, evmWallets]);

  // Unified Cash + Dollar Savings balances
  const balances = usePortfolioBalances({
    privyUserId: authenticated ? user?.id : undefined,
    solanaWallets: solanaWalletInputs,
    arcWallets: arcWalletInputs,
    primarySolanaAddress,
  });

  // React Query cached transaction history
  const {
    data: txHistoryData,
    isLoading: txHistoryLoading,
    error: txHistoryError,
  } = useTransactionHistory(
    user?.id,
    primarySolanaAddress,
    sessionToken,
    primaryArcAddress,
  );

  const transactions = txHistoryData?.transactions ?? [];
  const savingsActivity = txHistoryData?.savingsActivity ?? [];
  const stockHistory = txHistoryData?.stockHistory ?? [];
  const privateMarketHistory = txHistoryData?.privateMarketHistory ?? [];
  const fiatTransactions = txHistoryData?.fiatTransactions ?? [];

  // Sync user record & linked wallets to backend once per session
  useEffect(() => {
    if (!ready || !authenticated || !user) return;
    if (hasSyncedRef.current) return;

    const syncUser = async () => {
      try {
        const linkedWallets = (user.linkedAccounts ?? []).filter(
          (a: any) => a.type === "wallet" || a.type === "smart_wallet",
        );

        const linkedSolana = linkedWallets
          .filter((a: any) => a.chainType === "solana" || a.chain === "solana")
          .map((a: any) => ({
            address: a.address,
            chainType: "solana" as const,
            isLinked: true,
          }));

        const linkedEthereum = linkedWallets
          .filter(
            (a: any) => a.chainType === "ethereum" || a.chain === "ethereum",
          )
          .map((a: any) => ({
            address: a.address,
            chainType: "ethereum" as const,
            isLinked: true,
          }));

        const payload = {
          privyUserId: user.id,
          email: user.email?.address ?? null,
          name: user.google?.name ?? null,
          wallets: [...linkedSolana, ...linkedEthereum],
          referredByCode: localStorage.getItem("referredByCode"),
        };

        await apiFetch("/users/upsert", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        hasSyncedRef.current = true;
      } catch {
        // Swallow errors silently on background sync
      }
    };

    void syncUser();
  }, [ready, authenticated, user]);

  // Fetch Sunrise US stock holdings + GetEquity African Private Market holdings
  const fetchStocks = useCallback(
    async (forceRefresh = false) => {
      if (!primarySolanaAddress) return;
      if (
        !forceRefresh &&
        fetchedStocksAddressRef.current === primarySolanaAddress
      ) {
        return;
      }

      fetchedStocksAddressRef.current = primarySolanaAddress;

      try {
        setStocksLoading(true);
        setStocksError(null);

        const amountsByMint: Record<string, number> = {};

        // 1. Fetch DAS assets for US stock tokens via backend RPC proxy
        const { getSolanaDasEndpoint } = await import("@/services/solanaRpc");
        const dasEndpoint = getSolanaDasEndpoint();

        if (dasEndpoint) {
          try {
            const response = await fetch(dasEndpoint, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                jsonrpc: "2.0",
                id: "stocks-portfolio",
                method: "getAssetsByOwner",
                params: {
                  ownerAddress: primarySolanaAddress,
                  page: 1,
                  limit: 1000,
                  displayOptions: {
                    showFungible: true,
                    showNativeBalance: false,
                  },
                },
              }),
            });

            if (response.ok) {
              const data: any = await response.json();
              const items: any[] = data?.result?.items ?? [];

              for (const asset of items) {
                const mint: string | undefined = asset?.id;
                if (!mint) continue;

                const tokenInfo: any =
                  asset.token_info ?? asset?.tokenInfo ?? {};
                const rawBalance = tokenInfo.balance;
                const decimals =
                  typeof tokenInfo.decimals === "number"
                    ? tokenInfo.decimals
                    : 0;

                if (rawBalance == null) continue;

                const asNumber =
                  typeof rawBalance === "number"
                    ? rawBalance
                    : Number(rawBalance);
                if (Number.isNaN(asNumber)) continue;

                const uiAmount = decimals
                  ? asNumber / 10 ** decimals
                  : asNumber;
                amountsByMint[mint] = (amountsByMint[mint] ?? 0) + uiAmount;
              }
            }
          } catch (dasErr) {
            console.warn("Helius DAS query failed:", dasErr);
          }
        }

        // 2. Fetch RWA Private Market holdings (e.g. Dangote Petroleum Refinery IPO - DPRI)
        const rwaHoldings: StockHolding[] = [];
        const rwaConnection = getGetEquityConnection("mainnet-beta");

        await Promise.all(
          RWA_TOKENS.map(async (token) => {
            try {
              const onChain = await fetchUserRwaHolding(
                rwaConnection,
                primarySolanaAddress,
                token.mint,
              );
              const dasAmount = amountsByMint[token.mint] ?? 0;
              const finalAmount = Math.max(dasAmount, onChain.uiAmount);

              if (finalAmount > 0) {
                let unitPriceCngn =
                  token.minBuyCostPayout && token.minBuyShares
                    ? token.minBuyCostPayout / token.minBuyShares
                    : 525;
                try {
                  const asset = await fetchRwaAsset(rwaConnection, token.mint);
                  if (asset?.priceCents) {
                    unitPriceCngn = Number(asset.priceCents) / 100;
                  }
                } catch {
                  // Fallback to default asset unit price
                }

                const jupRes = await fetchJupiterExchangeRate().catch(() => ({
                  rate: 1370,
                  priceImpactPct: 0,
                }));
                const jupRate = jupRes?.rate > 0 ? jupRes.rate : 1370;

                const totalCngn = finalAmount * unitPriceCngn;
                const estUsd = jupRate > 0 ? totalCngn / jupRate : 0;

                rwaHoldings.push({
                  mint: token.mint,
                  name: token.name,
                  symbol: token.symbol,
                  amount: finalAmount,
                  usdValue: estUsd,
                  localValue: totalCngn,
                  localSymbol: token.payoutSymbol,
                  icon: token.icon,
                  category: token.category,
                  url: `/invest/private-market/${token.id}`,
                  isRwa: true,
                });
              }
            } catch (rwaErr) {
              console.warn(
                `Failed to fetch RWA holding for ${token.symbol}:`,
                rwaErr,
              );
            }
          }),
        );

        // 3. Process US Stock holdings (Sunrise Backpack Securities + legacy fallback)
        let sunriseCatalog: SunriseStockItem[] = [];
        try {
          sunriseCatalog = await fetchSunriseStocks();
        } catch (sunErr) {
          console.warn(
            "Failed to load Sunrise catalog for Home holdings:",
            sunErr,
          );
        }

        const sunriseMintSet = new Set(sunriseCatalog.map((t) => t.address));

        const sunriseHoldings: StockHolding[] = sunriseCatalog
          .map((token) => {
            const amount = amountsByMint[token.address] ?? 0;
            return {
              mint: token.address,
              name: token.displayName,
              symbol: token.symbol,
              amount,
              usdValue:
                token.usdPrice != null ? amount * token.usdPrice : undefined,
              icon: token.icon ?? undefined,
              category: "US Stock",
              url: `/invest/us-stocks/${token.address}`,
              isRwa: false,
            };
          })
          .filter((h) => h.amount > 0);

        const legacyHoldings: StockHolding[] = US_STOCK_TOKENS.filter(
          (token) => !sunriseMintSet.has(token.mint),
        )
          .map((token) => ({
            mint: token.mint,
            name: token.name,
            symbol: token.symbol,
            amount: amountsByMint[token.mint] ?? 0,
            category: "US Stock",
            url: `/invest/us-stocks/${token.mint}`,
            isRwa: false,
          }))
          .filter((h) => h.amount > 0);

        const holdingsNeedingPrice = [
          ...sunriseHoldings,
          ...legacyHoldings,
        ].filter((h) => h.usdValue == null);

        if (holdingsNeedingPrice.length > 0) {
          await Promise.all(
            holdingsNeedingPrice.map(async (holding) => {
              try {
                const asset = await fetchTokensAsset(holding.mint);
                if (asset.price != null) {
                  holding.usdValue = holding.amount * asset.price;
                }
              } catch (e) {
                console.warn(`Failed to fetch price for ${holding.symbol}`, e);
              }
            }),
          );
        }

        const combined = [
          ...rwaHoldings,
          ...sunriseHoldings,
          ...legacyHoldings,
        ].sort((a, b) => (b.usdValue ?? 0) - (a.usdValue ?? 0));

        setStockBalances(combined);
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : "Failed to load portfolio holdings";
        setStocksError(message);
      } finally {
        setStocksLoading(false);
      }
    },
    [primarySolanaAddress],
  );

  // Automatically load stock & private market holdings once primary Solana address resolves
  useEffect(() => {
    if (primarySolanaAddress) {
      void fetchStocks(false);
    }
  }, [primarySolanaAddress, fetchStocks]);

  const usStocksUsd = useMemo(
    () =>
      (stockBalances ?? [])
        .filter((h) => !h.isRwa)
        .reduce((sum, h) => sum + (h.usdValue ?? 0), 0),
    [stockBalances],
  );

  const africanMarketsUsd = useMemo(
    () =>
      (stockBalances ?? [])
        .filter((h) => h.isRwa)
        .reduce((sum, h) => sum + (h.usdValue ?? 0), 0),
    [stockBalances],
  );

  const summary = useMemo(
    () =>
      computePortfolioSummary({
        solanaCashUsd: balances.solanaCashUsd,
        arcCashUsd: balances.arcCashUsd,
        standardSavingsUsd: balances.standardSavingsUsd,
        shieldedSavingsUsd: balances.shieldedSavingsUsd,
        pendingWithdrawalUsd: balances.pendingWithdrawalUsd,
        usStocksUsd,
        africanMarketsUsd,
      }),
    [
      balances.solanaCashUsd,
      balances.arcCashUsd,
      balances.standardSavingsUsd,
      balances.shieldedSavingsUsd,
      balances.pendingWithdrawalUsd,
      usStocksUsd,
      africanMarketsUsd,
    ],
  );

  // Non-zero portfolio breakdown buckets (or "$0.00 Cash" when all zero)
  const breakdownItems = useMemo(() => {
    const items: { label: string; value: number }[] = [];
    if (summary.cashUsd > 0) {
      items.push({ label: "Cash", value: summary.cashUsd });
    }
    if (summary.savingsUsd > 0) {
      items.push({ label: "Savings", value: summary.savingsUsd });
    }
    if (summary.usStocksUsd > 0) {
      items.push({ label: "US Stocks", value: summary.usStocksUsd });
    }
    if (summary.africanMarketsUsd > 0) {
      items.push({
        label: "African Markets",
        value: summary.africanMarketsUsd,
      });
    }
    if (items.length === 0) {
      items.push({ label: "Cash", value: 0 });
    }
    return items;
  }, [
    summary.cashUsd,
    summary.savingsUsd,
    summary.usStocksUsd,
    summary.africanMarketsUsd,
  ]);

  // Unified holdings rows: US Stocks + African Private Markets + Dollar Savings
  const unifiedHoldings = useMemo<UnifiedHoldingRow[]>(() => {
    const rows: UnifiedHoldingRow[] = [];

    for (const holding of stockBalances ?? []) {
      const isRwa = Boolean(holding.isRwa);
      const destination =
        holding.url ??
        (isRwa
          ? "/invest/private-market"
          : `/invest/us-stocks/${holding.mint}`);

      rows.push({
        key: `holding-${holding.mint}`,
        kind: isRwa ? "african-market" : "us-stock",
        title: holding.name,
        sublabel: `${holding.symbol} · ${isRwa ? holding.category || "African Market" : "US Stock"}`,
        to: destination,
        sortUsdValue: holding.usdValue ?? 0,
        primaryValue:
          holding.usdValue != null
            ? formatUsd(holding.usdValue)
            : `${formatShares(holding.amount)} ${holding.symbol}`,
        secondaryValue:
          holding.usdValue != null
            ? `${formatShares(holding.amount)} ${isRwa ? "units" : "shares"}`
            : undefined,
        tertiaryValue:
          holding.localValue != null && holding.localSymbol === "cNGN"
            ? `₦${holding.localValue.toLocaleString("en-US", {
                maximumFractionDigits: 2,
              })}`
            : undefined,
        iconUrl: holding.icon,
        fallbackText: holding.symbol.slice(0, 2).toUpperCase(),
      });
    }

    if (summary.shieldedSavingsUsd > 0) {
      rows.push({
        key: "savings-shielded",
        kind: "savings-shielded",
        title: "Dollar Savings (Shielded)",
        sublabel: "Instant withdrawals",
        to: "/save/protected",
        sortUsdValue: summary.shieldedSavingsUsd,
        primaryValue: formatUsd(summary.shieldedSavingsUsd),
        secondaryValue: "USDC",
      });
    }

    const standardTotalUsd =
      summary.standardSavingsUsd + summary.pendingWithdrawalUsd;
    if (standardTotalUsd > 0) {
      rows.push({
        key: "savings-standard",
        kind: "savings-standard",
        title: "Dollar Savings (Standard)",
        sublabel:
          summary.pendingWithdrawalUsd > 0
            ? `Includes ${formatUsd(summary.pendingWithdrawalUsd)} pending withdrawal`
            : "~24h cooldown",
        to: "/save/regular",
        sortUsdValue: standardTotalUsd,
        primaryValue: formatUsd(standardTotalUsd),
        secondaryValue: "USDC",
      });
    }

    return rows.sort((a, b) => b.sortUsdValue - a.sortUsdValue);
  }, [
    stockBalances,
    summary.shieldedSavingsUsd,
    summary.standardSavingsUsd,
    summary.pendingWithdrawalUsd,
  ]);

  const handleRefreshHoldings = useCallback(() => {
    void fetchStocks(true);
    void balances.refetch();
  }, [fetchStocks, balances]);

  const isRefreshingHoldings = stocksLoading || balances.isFetching;
  const isInitialHeroLoading = !walletsReady || balances.isLoading;
  const isInitialHoldingsLoading =
    isInitialHeroLoading ||
    (Boolean(primarySolanaAddress) &&
      stocksLoading &&
      stockBalances === null &&
      unifiedHoldings.length === 0);

  // Available Cash card state
  const activeNetworkLabel = activeNetwork === "solana" ? "Solana" : "Arc";
  const activeNetworkCashUsd =
    activeNetwork === "solana" ? balances.solanaCashUsd : balances.arcCashUsd;
  const activeNetworkWallets =
    activeNetwork === "solana" ? balances.solanaWallets : balances.arcWallets;
  const primaryActiveWallet = activeNetworkWallets[0];
  const extraWalletCount = Math.max(0, activeNetworkWallets.length - 1);

  const handleCopyAddress = useCallback(async (address: string) => {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddress(address);
      toast.success("Address copied", {
        description: truncateAddress(address),
      });
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedAddress(null);
      }, 1500);
    } catch {
      toast.error("Could not copy address");
    }
  }, []);

  return (
    <div className="space-y-6">
      {/* Portfolio Hero Card */}
      <section
        aria-label="Total portfolio"
        className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-6"
      >
        <div className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            TOTAL PORTFOLIO
          </p>

          {isInitialHeroLoading ? (
            <div className="space-y-2.5 pt-0.5">
              <Skeleton className="h-10 w-44" />
              <Skeleton className="h-4 w-60" />
            </div>
          ) : (
            <>
              <p className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
                {formatUsd(summary.totalUsd)}
              </p>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {breakdownItems.map((item, idx) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-2"
                  >
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <span>
                      <span className="font-mono tabular-nums text-foreground/90">
                        {formatUsd(item.value)}
                      </span>{" "}
                      {item.label}
                    </span>
                  </span>
                ))}
              </div>
            </>
          )}
        </div>

        {/* 4-Pill Action Strip */}
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/buy-usdc"
            className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Add Cash</span>
          </Link>

          <Link
            to="/invest"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TrendingUp className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span>Invest</span>
          </Link>

          <Link
            to="/save"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PiggyBank className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span>Save</span>
          </Link>

          <Link
            to="/send/bank"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span>Cash Out</span>
          </Link>
        </div>
      </section>

      {/* 2-Column Editorial Bento */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Holdings + Recent Activity */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-6">
          {/* Your Holdings Card */}
          <section
            aria-label="Your holdings"
            className="rounded-2xl border border-border bg-card p-6"
          >
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-border">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
                  Your holdings
                </h2>
                <button
                  type="button"
                  onClick={handleRefreshHoldings}
                  disabled={isRefreshingHoldings}
                  aria-label="Refresh holdings"
                  title="Refresh holdings"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RefreshCw
                    className={cn(
                      "h-3.5 w-3.5",
                      isRefreshingHoldings && "animate-spin",
                    )}
                  />
                </button>
              </div>

              <Link
                to="/invest"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-1 py-0.5"
              >
                <span>Explore markets</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {isInitialHoldingsLoading ? (
              <div className="divide-y divide-border" aria-busy="true">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-4 py-4"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <Skeleton className="h-9 w-9 rounded-full shrink-0" />
                      <div className="space-y-2 flex-1">
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                    </div>
                    <div className="space-y-1.5 text-right shrink-0">
                      <Skeleton className="h-4 w-20 ml-auto" />
                      <Skeleton className="h-3 w-14 ml-auto" />
                    </div>
                  </div>
                ))}
              </div>
            ) : unifiedHoldings.length === 0 && !stocksError ? (
              <div className="py-10 text-center space-y-4">
                <div className="space-y-1.5 max-w-sm mx-auto">
                  <p className="text-sm font-medium text-foreground">
                    Your holdings will appear here
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Start with fractional US stocks, African private markets, or
                    daily-yield dollar savings.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Link
                    to="/invest"
                    className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>Explore markets</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/save"
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-4 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>Start saving</span>
                  </Link>
                </div>
              </div>
            ) : (
              <div>
                {stocksError && !stocksLoading && (
                  <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/50 px-3.5 py-2.5 text-xs">
                    <p className="text-destructive truncate">{stocksError}</p>
                    <button
                      type="button"
                      onClick={() => void fetchStocks(true)}
                      className="shrink-0 font-medium text-foreground underline underline-offset-4 hover:text-muted-foreground transition-colors"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {unifiedHoldings.length > 0 && (
                  <ul className="divide-y divide-border">
                    {unifiedHoldings.map((row) => (
                      <li key={row.key}>
                        <Link
                          to={row.to}
                          className="group flex items-center justify-between gap-3 py-3.5 first:pt-4 last:pb-1 transition-colors hover:bg-muted/40 -mx-2 px-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {row.kind === "savings-shielded" ? (
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                                <Shield className="h-4 w-4" />
                              </div>
                            ) : row.kind === "savings-standard" ? (
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                                <PiggyBank className="h-4 w-4" />
                              </div>
                            ) : (
                              <Avatar className="h-9 w-9 shrink-0 rounded-full border border-border bg-muted">
                                <AvatarImage
                                  src={row.iconUrl}
                                  alt={row.title}
                                  className="object-cover"
                                />
                                <AvatarFallback className="bg-muted font-mono text-xs font-medium text-foreground">
                                  {row.fallbackText ?? "ST"}
                                </AvatarFallback>
                              </Avatar>
                            )}

                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="truncate text-sm font-medium text-foreground">
                                {row.title}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {row.sublabel}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <p className="font-mono tabular-nums text-sm font-semibold text-foreground">
                                {row.primaryValue}
                              </p>
                              {row.secondaryValue && (
                                <p className="font-mono tabular-nums text-xs text-muted-foreground">
                                  {row.secondaryValue}
                                </p>
                              )}
                              {row.tertiaryValue && (
                                <p className="font-mono tabular-nums text-[11px] text-muted-foreground/80">
                                  {row.tertiaryValue}
                                </p>
                              )}
                            </div>
                            <ChevronRight className="h-4 w-4 text-muted-foreground/60 group-hover:text-foreground transition-colors" />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}

                {stocksLoading && unifiedHoldings.length > 0 && (
                  <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    <span>Updating market holdings…</span>
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Recent Activity Feed */}
          <TransactionHistory
            transactions={transactions}
            savingsActivity={savingsActivity}
            stockHistory={stockHistory}
            fiatTransactions={fiatTransactions}
            privateMarketHistory={privateMarketHistory}
            txLoading={txHistoryLoading}
            savingsLoading={txHistoryLoading}
            fiatLoading={txHistoryLoading}
            txError={txHistoryError ? (txHistoryError as Error).message : null}
            savingsError={null}
            fiatError={null}
          />
        </div>

        {/* Right Column: MCP Agent Banner + Available Cash Card */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-6">
          <MCPAgentBanner />

          {/* Available Cash Card */}
          <section
            aria-label="Available cash"
            className="rounded-2xl border border-border bg-card p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                AVAILABLE CASH
              </span>

              <div
                role="tablist"
                aria-label="Available cash network"
                className="inline-flex items-center rounded-full border border-border bg-muted p-0.5"
              >
                {(["solana", "arc"] as const).map((network) => {
                  const isActive = activeNetwork === network;
                  return (
                    <button
                      key={network}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveNetwork(network)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isActive
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {network === "solana" ? "Solana" : "Arc"}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              {isInitialHeroLoading ? (
                <Skeleton className="h-8 w-32" />
              ) : (
                <p className="font-mono tabular-nums text-2xl font-semibold tracking-tight text-foreground">
                  {formatUsd(activeNetworkCashUsd)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Ready to invest or cash out to bank
              </p>
            </div>

            <div className="border-t border-border pt-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                {primaryActiveWallet ? (
                  <>
                    <span
                      className="font-mono text-xs text-muted-foreground truncate"
                      title={primaryActiveWallet.address}
                    >
                      {truncateAddress(primaryActiveWallet.address)}
                    </span>
                    {extraWalletCount > 0 && (
                      <span className="shrink-0 rounded-full border border-border bg-muted px-1.5 py-0.5 font-mono tabular-nums text-[10px] text-muted-foreground">
                        +{extraWalletCount} more
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground truncate">
                    No {activeNetworkLabel} wallet
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {primaryActiveWallet && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyAddress(primaryActiveWallet.address)
                      }
                      aria-label={`Copy ${activeNetworkLabel} wallet address`}
                      title="Copy address"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {copiedAddress === primaryActiveWallet.address ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <div className="shrink-0 text-muted-foreground hover:text-foreground transition-colors">
                      <WalletQRDialog
                        address={primaryActiveWallet.address}
                        label={`${activeNetworkLabel} (${primaryActiveWallet.label})`}
                      />
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={openWallets}
                  className="ml-1 inline-flex items-center rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  All wallets
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

const Home = () => {
  return (
    <AppShell subtitle="Markets open 24/7">
      <HomeContent />
    </AppShell>
  );
};

export default Home;
