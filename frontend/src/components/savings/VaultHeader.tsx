import { Link } from "react-router-dom";
import { ArrowLeft, Clock, Zap } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatApy } from "@/utils/yieldCalculations";
import { cn } from "@/lib/utils";

export interface VaultHeaderProps {
  vaultType: "regular" | "protected";
  apy: number | null;
  apyLoading: boolean;
}

export function VaultHeader({ vaultType, apy, apyLoading }: VaultHeaderProps) {
  const isRegular = vaultType === "regular";
  const kicker = isRegular ? "STANDARD SAVINGS" : "SHIELDED SAVINGS";
  const title = isRegular ? "Standard Savings" : "Shielded Savings";
  const subtitle = isRegular
    ? "Higher variable yield on your USD savings — withdrawals settle after a 24-hour cooldown."
    : "Automated protection on your USD savings — withdraw directly to your wallet with zero cooldown.";

  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/save"
          className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Back to Save &amp; Earn</span>
        </Link>

        <nav
          aria-label="Savings vault switcher"
          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted p-1"
        >
          <Link
            to="/save/regular"
            aria-current={isRegular ? "page" : undefined}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isRegular
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Standard
          </Link>
          <Link
            to="/save/protected"
            aria-current={!isRegular ? "page" : undefined}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              !isRegular
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Shielded
          </Link>
        </nav>
      </div>

      <div className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            {kicker}
          </p>

          {isRegular ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>~24h cooldown</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground">
              <Zap
                className="h-3 w-3 shrink-0 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>Instant access</span>
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              {title}
            </h1>
            <p className="text-sm text-muted-foreground max-w-xl leading-relaxed">
              {subtitle}
            </p>
          </div>

          {apyLoading ? (
            <div className="sm:text-right shrink-0" aria-busy="true">
              <Skeleton className="h-10 w-28 sm:ml-auto" />
            </div>
          ) : typeof apy === "number" && Number.isFinite(apy) ? (
            <div className="sm:text-right shrink-0">
              <p className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
                {formatApy(apy)}
              </p>
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground mt-1">
                VARIABLE APY
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
