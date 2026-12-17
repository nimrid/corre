import { useEffect, useState } from "react";
import { CheckCircle2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  type PendingWithdrawalItem,
  computePendingWithdrawalTiming,
} from "@/utils/savingsHelpers";
import { cn } from "@/lib/utils";

export interface PendingWithdrawalCardProps {
  withdrawals: PendingWithdrawalItem[];
  loading: boolean;
  error: string | null;
  pendingAction: "deposit" | "withdraw" | "complete" | null;
  claimingWithdrawalId: number | null;
  onClaim: (withdrawal: PendingWithdrawalItem) => void;
}

function formatPendingUsdc(nativeAmount: string): string {
  if (nativeAmount.trim() === "") {
    return "—";
  }
  const num = Number(nativeAmount) / 1e6;
  if (!Number.isFinite(num)) {
    return "—";
  }
  return `$${num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  })} USDC`;
}

function formatReadyAtLocal(readyAtMs: number): string {
  const date = new Date(readyAtMs);
  if (!Number.isFinite(date.getTime())) {
    return "—";
  }
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function PendingWithdrawalCard({
  withdrawals,
  loading,
  error,
  pendingAction,
  claimingWithdrawalId,
  onClaim,
}: PendingWithdrawalCardProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (withdrawals.length === 0) {
      return;
    }

    setNowMs(Date.now());
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [withdrawals.length]);

  if (loading) {
    return (
      <section
        aria-label="Loading pending withdrawals"
        aria-busy="true"
        className="rounded-2xl border border-border bg-card p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="h-5 w-24 rounded-full" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-2 w-full rounded-full" />
          <Skeleton className="h-10 w-36 rounded-full" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive dark:text-red-400"
      >
        {error}
      </div>
    );
  }

  if (withdrawals.length === 0) {
    return null;
  }

  const kicker =
    withdrawals.length === 1 ? "PENDING WITHDRAWAL" : "PENDING WITHDRAWALS";

  return (
    <section
      aria-label="Pending withdrawals"
      className="rounded-2xl border border-border bg-card p-6 space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
          {kicker}
        </p>

        {withdrawals.length > 1 && (
          <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-[11px] font-mono tabular-nums font-medium text-foreground">
            {withdrawals.length}
          </span>
        )}
      </div>

      <div className="divide-y divide-border">
        {withdrawals.map((item) => {
          const timing = computePendingWithdrawalTiming({
            createdTimestampSec: item.createdTimestamp,
            cooldownSeconds: item.cooldownSeconds,
            readyAtIso: item.readyAt,
            nowMs,
          });
          const isReady = item.canComplete || timing.canComplete;
          const progressValue = isReady
            ? 100
            : Math.round(timing.progressPercent);
          const usdcDisplay = formatPendingUsdc(item.nativeAmount);
          const isClaiming = claimingWithdrawalId === item.withdrawalId;

          return (
            <div
              key={item.withdrawalId}
              className="py-4 first:pt-0 last:pb-0 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <p className="font-mono tabular-nums text-xl sm:text-2xl font-semibold text-foreground break-words">
                    {usdcDisplay}
                  </p>
                  <p className="font-mono tabular-nums text-xs text-muted-foreground">
                    Ready at {formatReadyAtLocal(timing.readyAtMs)}
                  </p>
                </div>

                {isReady ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                    <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Ready to claim</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-mono tabular-nums font-medium text-amber-800 dark:text-amber-300 shrink-0">
                    <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{timing.countdownLabel}</span>
                  </span>
                )}
              </div>

              <div
                role="progressbar"
                aria-label={`Cooldown progress for ${usdcDisplay}`}
                aria-valuenow={progressValue}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-300",
                    isReady
                      ? "bg-emerald-600 dark:bg-emerald-400"
                      : "bg-amber-600 dark:bg-amber-400",
                  )}
                  style={{ width: `${progressValue}%` }}
                />
              </div>

              <div className="pt-1">
                <Button
                  type="button"
                  className="rounded-full font-semibold"
                  disabled={pendingAction !== null || !isReady}
                  onClick={() => onClaim(item)}
                >
                  {isClaiming
                    ? "Claiming USDC..."
                    : isReady
                      ? "Claim USDC"
                      : "Cooldown active"}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
