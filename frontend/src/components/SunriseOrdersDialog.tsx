import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  ExternalLink,
  RefreshCw,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ArrowUpRight,
  ArrowDownLeft,
} from "lucide-react";
import { apiFetch } from "@/services/apiClient";
import {
  fetchSunriseOrders,
  fetchSunriseStocks,
  type SunriseOrderItem,
  type SunriseOrderStatus,
  type SunriseStockItem,
} from "@/services/sunriseService";

interface SunriseOrdersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  walletAddress: string | undefined;
  privyUserId?: string;
}

interface StockHistoryRecord {
  id: number;
  stockMint: string;
  stockSymbol: string | null;
  stockName: string | null;
  usdcAmount: string;
  sharesAmount: string | null;
  txSignature: string | null;
  jupiterRequestId: string | null;
  source: string | null;
  createdAt: string;
  side: "buy" | "sell";
}

interface EnrichedOrder extends SunriseOrderItem {
  history?: StockHistoryRecord;
  stockMeta?: SunriseStockItem;
}

const STATUS_BADGE: Record<
  SunriseOrderStatus,
  { label: string; className: string; icon: "pending" | "success" | "warn" | "error" }
> = {
  PENDING: {
    label: "Pending",
    className: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
    icon: "pending",
  },
  OPEN: {
    label: "Open",
    className: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
    icon: "pending",
  },
  FILLED: {
    label: "Filled",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    icon: "success",
  },
  PARTIALLY_FILLED: {
    label: "Partial Fill",
    className: "bg-teal-500/15 text-teal-700 dark:text-teal-400 border-teal-500/30",
    icon: "warn",
  },
  CANCELLED: {
    label: "Cancelled",
    className: "bg-muted text-muted-foreground border-border",
    icon: "error",
  },
  REFUNDED: {
    label: "Refunded",
    className: "bg-muted text-muted-foreground border-border",
    icon: "warn",
  },
  FAILED: {
    label: "Failed",
    className: "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30",
    icon: "error",
  },
};

function StatusIcon({ type }: { type: "pending" | "success" | "warn" | "error" }) {
  if (type === "success") return <CheckCircle2 className="w-3 h-3" />;
  if (type === "pending") return <Clock className="w-3 h-3 animate-pulse" />;
  if (type === "warn") return <AlertCircle className="w-3 h-3" />;
  return <XCircle className="w-3 h-3" />;
}

function formatOrderDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function SunriseOrdersDialog({
  open,
  onOpenChange,
  walletAddress,
  privyUserId,
}: SunriseOrdersDialogProps) {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<EnrichedOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  const loadOrders = useCallback(async () => {
    if (!walletAddress) {
      setOrders([]);
      setError("Connect your Solana wallet to view stock orders.");
      return;
    }

    try {
      setLoading(true);
      setError(null);

      // Fetch live Sunrise orders, structured backend history, and Sunrise stock catalog in parallel.
      // History & catalog failures degrade gracefully so live orders always render.
      const [ordersResult, historyResult, catalogResult] = await Promise.allSettled([
        fetchSunriseOrders({
          walletAddress,
          status: statusFilter === "ALL" ? undefined : statusFilter,
        }),
        privyUserId
          ? apiFetch(`/stocks/history/${encodeURIComponent(privyUserId)}`)
              .then((r) => (r.ok ? r.json() : []))
              .catch(() => [])
          : Promise.resolve([]),
        fetchSunriseStocks().catch(() => []),
      ]);

      if (ordersResult.status === "rejected") {
        throw ordersResult.reason;
      }

      const rawOrders = ordersResult.value.orders ?? [];
      const historyList: StockHistoryRecord[] =
        historyResult.status === "fulfilled" && Array.isArray(historyResult.value)
          ? historyResult.value
          : [];
      const catalog: SunriseStockItem[] =
        catalogResult.status === "fulfilled" && Array.isArray(catalogResult.value)
          ? catalogResult.value
          : [];

      const byTx = new Map<string, StockHistoryRecord>();
      const byReqId = new Map<string, StockHistoryRecord>();
      for (const h of historyList) {
        if (h.txSignature) byTx.set(h.txSignature, h);
        if (h.jupiterRequestId) byReqId.set(h.jupiterRequestId, h);
      }

      const stockByMint = new Map<string, SunriseStockItem>();
      for (const s of catalog) {
        stockByMint.set(s.address, s);
      }

      const enriched: EnrichedOrder[] = rawOrders.map((order) => {
        const matched =
          (order.details.fillTxHash ? byTx.get(order.details.fillTxHash) : undefined) ??
          (order.details.openTxHash ? byTx.get(order.details.openTxHash) : undefined) ??
          byReqId.get(order.orderId);

        const stockMeta = matched?.stockMint ? stockByMint.get(matched.stockMint) : undefined;

        return {
          ...order,
          history: matched,
          stockMeta,
        };
      });

      setOrders(enriched);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load orders");
    } finally {
      setLoading(false);
    }
  }, [walletAddress, privyUserId, statusFilter]);

  useEffect(() => {
    if (open) {
      void loadOrders();
    }
  }, [open, loadOrders]);

  const filters = [
    { key: "ALL", label: "All" },
    { key: "OPEN", label: "Open" },
    { key: "FILLED", label: "Filled" },
    { key: "CANCELLED", label: "Cancelled" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg w-full bg-card border-border">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <DialogTitle className="font-serif text-2xl font-normal tracking-tight text-foreground">
              Your orders
            </DialogTitle>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 text-xs gap-1.5 text-muted-foreground hover:text-foreground rounded-full"
              disabled={loading || !walletAddress}
              onClick={() => void loadOrders()}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          {/* Status filter pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setStatusFilter(f.key)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors border ${
                  statusFilter === f.key
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-muted text-muted-foreground border-border hover:text-foreground hover:bg-muted/80"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {loading && (
            <p className="text-sm text-muted-foreground py-6 text-center">
              Loading your Sunrise orders...
            </p>
          )}

          {error && !loading && (
            <p className="text-sm text-destructive dark:text-red-400 py-4 text-center break-words">{error}</p>
          )}

          {!loading && !error && orders.length === 0 && (
            <div className="rounded-xl bg-muted/50 border border-border p-6 text-center space-y-1">
              <p className="text-sm font-medium text-foreground">No orders found</p>
              <p className="text-xs text-muted-foreground">
                Your US stock buy and sell orders will appear here.
              </p>
            </div>
          )}

          {!loading && !error && orders.length > 0 && (
            <ul className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
              {orders.map((order) => {
                const badge = STATUS_BADGE[order.status] ?? {
                  label: order.status,
                  className: "bg-muted text-muted-foreground border-border",
                  icon: "pending" as const,
                };
                const txLink =
                  order.details.fillTxHash ||
                  order.details.cancelTxHash ||
                  order.details.refundTxHash ||
                  order.details.openTxHash;
                const txLabel = order.details.fillTxHash
                  ? "Fill tx"
                  : order.details.cancelTxHash
                  ? "Cancel tx"
                  : order.details.refundTxHash
                  ? "Refund tx"
                  : "Open tx";

                const h = order.history;
                const meta = order.stockMeta;
                const symbol = meta?.symbol ?? h?.stockSymbol;
                const displayName = meta?.displayName ?? h?.stockName;
                const isBuy = h?.side === "buy";
                const deliveredFormatted =
                  order.details.deliveredAmountRaw != null
                    ? (Number(order.details.deliveredAmountRaw) / 1_000_000).toLocaleString(
                        undefined,
                        { maximumFractionDigits: 6 },
                      )
                    : null;

                return (
                  <li
                    key={`${order.orderId}-${order.details.openTxHash ?? ""}`}
                    className="rounded-xl bg-background border border-border p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {meta?.icon && (
                          <img
                            src={meta.icon}
                            alt={symbol ?? "Stock"}
                            className="w-8 h-8 rounded-full object-cover border border-border bg-muted shrink-0 mt-0.5"
                          />
                        )}

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {h && (
                              <span
                                className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  isBuy
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                    : "bg-primary/10 text-primary"
                                }`}
                              >
                                {isBuy ? (
                                  <ArrowDownLeft className="w-3 h-3" />
                                ) : (
                                  <ArrowUpRight className="w-3 h-3" />
                                )}
                                {isBuy ? "Buy" : "Sell"}
                              </span>
                            )}

                            {symbol && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (h?.stockMint) {
                                    onOpenChange(false);
                                    navigate(`/invest/us-stocks/${h.stockMint}`);
                                  }
                                }}
                                className="text-sm font-medium text-foreground hover:underline truncate"
                              >
                                <span className="font-mono">{symbol}</span>
                                {displayName ? (
                                  <span className="text-xs font-normal text-muted-foreground ml-1.5">
                                    · {displayName}
                                  </span>
                                ) : null}
                              </button>
                            )}

                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badge.className}`}
                            >
                              <StatusIcon type={badge.icon} />
                              {badge.label}
                            </span>
                          </div>

                          {/* Matched trade amounts & timestamp */}
                          {h ? (
                            <p className="text-xs font-mono tabular-nums text-muted-foreground">
                              {h.sharesAmount
                                ? `${Number(h.sharesAmount).toLocaleString(undefined, {
                                    maximumFractionDigits: 6,
                                  })} ${symbol ?? "shares"}`
                                : ""}
                              {h.sharesAmount && h.usdcAmount ? " · " : ""}
                              {h.usdcAmount
                                ? `$${Number(h.usdcAmount).toLocaleString(undefined, {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })} USDC`
                                : ""}
                              {h.createdAt ? ` · ${formatOrderDate(h.createdAt)}` : ""}
                            </p>
                          ) : (
                            <p className="text-xs font-mono tabular-nums text-muted-foreground truncate">
                              Order {order.orderId.slice(0, 8)}...{order.orderId.slice(-6)}
                              {deliveredFormatted ? ` · Delivered ${deliveredFormatted}` : ""}
                            </p>
                          )}

                          {(order.status === "CANCELLED" ||
                            order.status === "REFUNDED" ||
                            order.status === "FAILED") && (
                            <p className="text-[11px] text-muted-foreground">
                              No trade executed — funds remain in your wallet.
                            </p>
                          )}
                        </div>
                      </div>

                      {txLink && (
                        <a
                          href={`https://solscan.io/tx/${txLink}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline mt-0.5 transition-colors"
                        >
                          <span>{txLabel}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
