import { useMemo, useState } from "react";
import type { PajTransaction } from "paj_ramp";
import { ExternalLink } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  type ActivityCategory,
  type ActivityFilter,
  filterActivityCategory,
} from "@/utils/portfolioMath";
import { truncateAddress } from "@/utils/moneyMovementHelpers";

export interface TransactionRow {
  id: number | string;
  chainType: string;
  assetSymbol: string;
  amount: string;
  direction: "incoming" | "outgoing";
  txSignature?: string | null;
  fromAddress: string;
  toAddress: string;
  source?: string | null;
  createdAt: string;
}

export interface StockHistoryRow {
  id: number;
  stockMint: string;
  stockSymbol: string | null;
  stockName: string | null;
  usdcAmount: string;
  sharesAmount: string | null;
  walletAddress: string | null;
  txSignature: string | null;
  jupiterRequestId: string | null;
  source: string | null;
  createdAt: string;
  side: "buy" | "sell";
}

export interface SavingsActivityRow {
  id: number;
  vaultType: "regular" | "protected";
  direction: "deposit" | "withdrawal";
  amount: string;
  walletAddress: string | null;
  txSignature: string | null;
  source: string | null;
  createdAt: string;
}

export interface PrivateMarketHistoryRow {
  id?: number | string;
  status?: string;
  investmentId?: string;
  investmentName?: string;
  expectedShares?: number | string | null;
  amount?: number | string | null;
  createdAt: string;
  txSignature?: string | null;
  signature?: string | null;
  chainType?: string | null;
  [key: string]: unknown;
}

export interface TransactionHistoryProps {
  transactions: TransactionRow[];
  savingsActivity: SavingsActivityRow[];
  stockHistory: StockHistoryRow[];
  fiatTransactions: PajTransaction[];
  privateMarketHistory: PrivateMarketHistoryRow[];
  txLoading: boolean;
  savingsLoading: boolean;
  fiatLoading: boolean;
  txError: string | null;
  savingsError: string | null;
  fiatError: string | null;
}

interface NormalizedActivityItem {
  key: string;
  category: ActivityCategory;
  sortDate: number;
  title: string;
  timestamp: string;
  captionParts: string[];
  statusLabel?: string;
  statusTone?: "positive" | "pending" | "neutral";
  signedAmount: string;
  isPositive: boolean;
  explorerUrl: string | null;
}

const DEFAULT_VISIBLE_LIMIT = 8;

const FILTER_OPTIONS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "trades", label: "Trades" },
  { id: "savings", label: "Savings" },
  { id: "transfers", label: "Transfers" },
  { id: "bank", label: "Bank" },
];

const formatVaultLabel = (value: string): string => {
  if (value === "lulo_vault_regular") {
    return "Standard savings";
  }
  if (value === "lulo_vault_protected") {
    return "Shielded savings";
  }
  return value;
};

const formatCounterparty = (address: string): string => {
  const labeled = formatVaultLabel(address);
  if (labeled.startsWith("0x") || labeled.length > 20) {
    return truncateAddress(labeled);
  }
  return labeled;
};

const getExplorerUrl = (
  txSignature: string | null | undefined,
  chainType?: string,
): string | null => {
  if (!txSignature) return null;
  if (txSignature.startsWith("ord_") || txSignature.length < 20) return null;
  const isArc =
    chainType?.toLowerCase() === "arc" || txSignature.startsWith("0x");
  if (isArc) {
    return `https://explorer.arc.io/tx/${txSignature}`;
  }
  return `https://solscan.io/tx/${txSignature}`;
};

const formatAmount = (val: string | number | undefined | null): string => {
  if (val == null || val === "") return "0";
  const num = typeof val === "number" ? val : parseFloat(String(val));
  if (Number.isNaN(num)) return String(val);
  return Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  });
};

const parseSortDate = (value: string | Date | null | undefined): number => {
  if (!value) return 0;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
};

const formatTimestamp = (value: string | Date | null | undefined): string => {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
};

const formatFiatStatus = (
  status: string,
): { label: string; tone: "positive" | "pending" | "neutral" } => {
  const normalized = status.toUpperCase();
  if (normalized === "COMPLETED" || normalized === "SUCCESSFUL") {
    return { label: "Completed", tone: "positive" };
  }
  if (normalized === "PENDING" || normalized === "INIT" || normalized === "PAID") {
    return {
      label: normalized === "PAID" ? "Paid" : "Pending",
      tone: "pending",
    };
  }
  const readable = normalized
    ? normalized.charAt(0) + normalized.slice(1).toLowerCase()
    : "";
  return { label: readable, tone: "neutral" };
};

export const TransactionHistory = ({
  transactions,
  savingsActivity,
  stockHistory,
  fiatTransactions,
  privateMarketHistory,
  txLoading,
  savingsLoading,
  fiatLoading,
  txError,
  savingsError,
  fiatError,
}: TransactionHistoryProps) => {
  const [activeFilter, setActiveFilter] = useState<ActivityFilter>("all");
  const [showAll, setShowAll] = useState(false);

  const normalizedItems = useMemo<NormalizedActivityItem[]>(() => {
    const items: NormalizedActivityItem[] = [];

    transactions.forEach((tx, idx) => {
      const isOfframp = tx.source === "offramp";
      const isOnramp = tx.source === "onramp";
      const isArc = tx.chainType?.toLowerCase() === "arc";
      const isPositive = tx.direction === "incoming" && !isOfframp;
      const assetSymbol = tx.assetSymbol || "USDC";

      let title =
        tx.direction === "incoming"
          ? `Received ${assetSymbol}`
          : `Sent ${assetSymbol}`;
      if (isOfframp) title = "Bank withdrawal";
      if (isOnramp) title = "Bank deposit";

      const counterparty =
        tx.direction === "incoming"
          ? tx.fromAddress
            ? `From ${formatCounterparty(tx.fromAddress)}`
            : ""
          : tx.toAddress
            ? `To ${formatCounterparty(tx.toAddress)}`
            : "";

      const networkLabel = isArc ? "Arc" : "Solana";
      const captionParts = [counterparty, networkLabel].filter(Boolean);

      items.push({
        key: `tx-${tx.id}-${idx}`,
        category: "transfers",
        sortDate: parseSortDate(tx.createdAt),
        title,
        timestamp: formatTimestamp(tx.createdAt),
        captionParts,
        signedAmount: `${isPositive ? "+" : "-"}${formatAmount(tx.amount)} ${assetSymbol}`,
        isPositive,
        explorerUrl: getExplorerUrl(tx.txSignature, tx.chainType),
      });
    });

    savingsActivity.forEach((sa, idx) => {
      const vaultLabel =
        sa.vaultType === "regular" ? "Standard savings" : "Shielded savings";
      const isDeposit = sa.direction === "deposit";

      items.push({
        key: `sa-${sa.id}-${idx}`,
        category: "savings",
        sortDate: parseSortDate(sa.createdAt),
        title: isDeposit
          ? `Deposited to ${vaultLabel}`
          : `Withdrew from ${vaultLabel}`,
        timestamp: formatTimestamp(sa.createdAt),
        captionParts: ["Savings"],
        signedAmount: `${isDeposit ? "+" : "-"}${formatAmount(sa.amount)} USDC`,
        isPositive: isDeposit,
        explorerUrl: getExplorerUrl(sa.txSignature, "solana"),
      });
    });

    stockHistory.forEach((sh, idx) => {
      const isBuy = sh.side === "buy";
      const ticker = sh.stockSymbol || sh.stockName || "US stock";
      const captionParts: string[] = [];
      if (sh.stockName && sh.stockName !== ticker) {
        captionParts.push(sh.stockName);
      }
      if (sh.sharesAmount) {
        captionParts.push(`${formatAmount(sh.sharesAmount)} shares`);
      }

      items.push({
        key: `sh-${sh.id}-${idx}`,
        category: "trades",
        sortDate: parseSortDate(sh.createdAt),
        title: isBuy ? `Bought ${ticker}` : `Sold ${ticker}`,
        timestamp: formatTimestamp(sh.createdAt),
        captionParts,
        signedAmount: `${isBuy ? "-" : "+"}${formatAmount(sh.usdcAmount)} USDC`,
        isPositive: !isBuy,
        explorerUrl: getExplorerUrl(sh.txSignature, "solana"),
      });
    });

    privateMarketHistory
      .filter((pm) => pm?.status === "CONFIRMED")
      .forEach((pm, idx) => {
        const assetName =
          pm.investmentId === "nilep-palm-oil"
            ? "Palm Oil Mill Operations"
            : pm.investmentName || pm.investmentId || "Private Market";

        const captionParts = ["Private market"];
        if (pm.expectedShares) {
          captionParts.push(`${pm.expectedShares}% share`);
        }

        const amountValue = Number(pm.amount ?? 0);
        const formattedNaira = Number.isFinite(amountValue)
          ? Math.abs(amountValue).toLocaleString("en-US")
          : String(pm.amount ?? "0");

        items.push({
          key: `pm-${pm.id ?? idx}-${idx}`,
          category: "trades",
          sortDate: parseSortDate(pm.createdAt),
          title: `Invested in ${assetName}`,
          timestamp: formatTimestamp(pm.createdAt),
          captionParts,
          signedAmount: `-₦${formattedNaira}`,
          isPositive: false,
          explorerUrl: getExplorerUrl(
            pm.txSignature || pm.signature,
            pm.chainType,
          ),
        });
      });

    fiatTransactions.forEach((ft, idx) => {
      const extra = ft as unknown as Record<string, unknown>;
      const txType = String(ft.transactionType ?? "").toUpperCase();
      const isBuy = txType === "ON_RAMP" || txType === "ONRAMP";

      const ftChain =
        typeof extra.chain === "string" ? extra.chain.toUpperCase() : "";
      const ftMint =
        typeof ft.mint === "string" ? ft.mint.toLowerCase() : "";
      const isArc =
        ftChain === "ARC" ||
        ftMint === "0x3600000000000000000000000000000000000000";

      const txHash =
        ft.signature ||
        (typeof extra.txHash === "string" ? extra.txHash : null) ||
        (typeof extra.transactionHash === "string"
          ? extra.transactionHash
          : null);

      const currency = ft.currency ? String(ft.currency) : "";
      const fiatRaw = ft.fiatAmount ?? ft.amount;
      const fiatDisplay =
        !currency || currency === "NGN"
          ? `₦${formatAmount(fiatRaw)}`
          : `${currency} ${formatAmount(fiatRaw)}`;

      const statusInfo = formatFiatStatus(String(ft.status ?? ""));
      const captionParts = [fiatDisplay, isArc ? "Arc" : "Solana"];

      items.push({
        key: `ft-${ft.id}-${idx}`,
        category: "bank",
        sortDate: parseSortDate(ft.createdAt),
        title: isBuy ? "Bank deposit" : "Bank withdrawal",
        timestamp: formatTimestamp(ft.createdAt),
        captionParts,
        statusLabel: statusInfo.label || undefined,
        statusTone: statusInfo.tone,
        signedAmount: `${isBuy ? "+" : "-"}${formatAmount(ft.usdcAmount ?? ft.amount)} USDC`,
        isPositive: isBuy,
        explorerUrl: txHash
          ? getExplorerUrl(txHash, isArc ? "arc" : "solana")
          : null,
      });
    });

    return items.sort((a, b) => b.sortDate - a.sortDate);
  }, [
    transactions,
    savingsActivity,
    stockHistory,
    privateMarketHistory,
    fiatTransactions,
  ]);

  const filteredItems = useMemo(
    () =>
      normalizedItems.filter((item) =>
        filterActivityCategory(item.category, activeFilter),
      ),
    [normalizedItems, activeFilter],
  );

  const visibleItems = showAll
    ? filteredItems
    : filteredItems.slice(0, DEFAULT_VISIBLE_LIMIT);

  const isLoading = txLoading || savingsLoading || fiatLoading;
  const errorMessage = txError || savingsError || fiatError;

  const handleFilterChange = (nextFilter: ActivityFilter) => {
    setActiveFilter(nextFilter);
    setShowAll(false);
  };

  return (
    <section
      aria-label="Recent activity"
      className="rounded-2xl border border-border bg-card p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-border">
        <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
          Recent activity
        </h2>

        <div
          role="group"
          aria-label="Filter activity by category"
          className="flex flex-wrap items-center gap-1.5"
        >
          {FILTER_OPTIONS.map((option) => {
            const isActive = activeFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleFilterChange(option.id)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {isLoading ? (
        <div className="divide-y divide-border" aria-busy="true">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="flex items-center justify-between gap-4 py-4"
            >
              <div className="space-y-2 flex-1">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
              <Skeleton className="h-4 w-24 shrink-0" />
            </div>
          ))}
        </div>
      ) : errorMessage ? (
        <div className="py-10 text-center">
          <p className="text-sm text-destructive">{errorMessage}</p>
        </div>
      ) : normalizedItems.length === 0 ? (
        <div className="py-10 text-center space-y-1">
          <p className="text-sm font-medium text-foreground">No activity yet</p>
          <p className="text-xs text-muted-foreground">
            Deposits, savings moves, and trades will show up here.
          </p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <p className="text-sm text-muted-foreground">
            No {activeFilter} activity yet.
          </p>
          <button
            type="button"
            onClick={() => handleFilterChange("all")}
            className="text-xs font-medium text-foreground underline underline-offset-4 hover:text-muted-foreground transition-colors"
          >
            Show all activity
          </button>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {visibleItems.map((item) => (
              <li
                key={item.key}
                className="flex items-start justify-between gap-4 py-3.5 first:pt-4 last:pb-2"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-sm font-medium text-foreground">
                    {item.title}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                    <span>{item.timestamp}</span>
                    {item.captionParts.map((part, partIdx) => (
                      <span
                        key={`${item.key}-part-${partIdx}`}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{part}</span>
                      </span>
                    ))}
                    {item.statusLabel && (
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true">·</span>
                        <span
                          className={cn(
                            "font-medium",
                            item.statusTone === "positive"
                              ? "text-emerald-700 dark:text-emerald-400"
                              : item.statusTone === "pending"
                                ? "text-amber-700 dark:text-amber-400"
                                : "text-muted-foreground",
                          )}
                        >
                          {item.statusLabel}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 pt-0.5">
                  <span
                    className={cn(
                      "font-mono tabular-nums text-sm font-medium text-right",
                      item.isPositive
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-foreground",
                    )}
                  >
                    {item.signedAmount}
                  </span>

                  {item.explorerUrl && (
                    <a
                      href={item.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`View receipt for ${item.title}`}
                      title="View receipt"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {filteredItems.length > DEFAULT_VISIBLE_LIMIT && (
            <div className="mt-4 flex justify-center border-t border-border pt-4">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="rounded-full border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showAll ? "Show less" : `Show all (${filteredItems.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};
