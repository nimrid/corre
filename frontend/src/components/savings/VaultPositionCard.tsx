import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export interface VaultPositionCardProps {
  vaultType: "regular" | "protected";
  balance: number | null;
  interestEarned: number | null;
  loading: boolean;
  error: string | null;
  refreshing: boolean;
  onRefresh: () => void;
}

function formatUsdBalance(value: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "—";
  }
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatInterestEarned(value: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "—";
  }
  const sign = value < 0 ? "-" : "+";
  const formatted = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });
  return `${sign}$${formatted}`;
}

export function VaultPositionCard({
  vaultType,
  balance,
  interestEarned,
  loading,
  error,
  refreshing,
  onRefresh,
}: VaultPositionCardProps) {
  const sectionLabel =
    vaultType === "regular"
      ? "Your Standard Savings position"
      : "Your Shielded Savings position";

  const showTiles = !loading && (!error || balance !== null || interestEarned !== null);

  return (
    <section
      aria-label={sectionLabel}
      className="rounded-2xl border border-border bg-card p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
          YOUR POSITION
        </p>

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-full h-8 text-xs"
          disabled={refreshing || loading}
          onClick={onRefresh}
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5 shrink-0", refreshing && "animate-spin")}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-busy="true">
          <div className="rounded-xl border border-border/70 bg-muted/40 p-4 space-y-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-3 w-12" />
          </div>
          <div className="rounded-xl border border-border/70 bg-muted/40 p-4 space-y-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-3 w-12" />
          </div>
        </div>
      )}

      {error && !loading && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive dark:text-red-400"
        >
          {error}
        </div>
      )}

      {showTiles && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-border/70 bg-muted/40 p-4 space-y-1 min-w-0">
            <p className="text-xs text-muted-foreground">Vault balance</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-foreground break-words">
              {formatUsdBalance(balance)}
            </p>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              USDC
            </p>
          </div>

          <div className="rounded-xl border border-border/70 bg-muted/40 p-4 space-y-1 min-w-0">
            <p className="text-xs text-muted-foreground">Earnings so far</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400 break-words">
              {formatInterestEarned(interestEarned)}
            </p>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              USDC
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
