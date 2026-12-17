import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Calculator,
  Clock,
  PiggyBank,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { calculateYieldAmount, formatApy } from "@/utils/yieldCalculations";
import { cn } from "@/lib/utils";

interface PoolInfo {
  type: string;
  apy: number;
}

function formatMoneyString(value: string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return "0.00";
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const Save = () => {
  const [regular, setRegular] = useState<PoolInfo | null>(null);
  const [protectedPool, setProtectedPool] = useState<PoolInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Estimator state
  const [depositAmount, setDepositAmount] = useState<string>("1000");
  const [durationMonths, setDurationMonths] = useState<string>("12");
  const [selectedPool, setSelectedPool] = useState<"Standard" | "Shielded">(
    "Standard",
  );

  const fetchPools = useCallback(async () => {
    const apiKey = import.meta.env.VITE_LULO_API_KEY;
    if (!apiKey) {
      setError("Lulo API key is not configured (VITE_LULO_API_KEY).");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const res = await fetch("https://api.lulo.fi/v1/pool.getPools", {
        method: "GET",
        headers: {
          "x-api-key": apiKey,
          "Content-Type": "application/json",
        },
      });

      if (!res.ok) {
        throw new Error(`Failed to fetch savings rates (${res.status})`);
      }

      const data: unknown = await res.json();
      const typedData = data as {
        regular?: PoolInfo;
        protected?: PoolInfo;
      };

      const regularPool = typedData?.regular;
      const protectedPoolData = typedData?.protected;

      if (!regularPool && !protectedPoolData) {
        setError("No savings options returned from the rate feed.");
      }

      if (regularPool) setRegular(regularPool);
      if (protectedPoolData) setProtectedPool(protectedPoolData);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load savings rates.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPools();
  }, [fetchPools]);

  const selectedApy =
    selectedPool === "Standard"
      ? regular?.apy || 0
      : protectedPool?.apy || 0;

  const rawDeposit = parseFloat(depositAmount);
  const clampedDeposit = Number.isFinite(rawDeposit) ? Math.max(0, rawDeposit) : 0;
  const rawMonths = parseInt(durationMonths, 10);
  const parsedMonths = Number.isFinite(rawMonths) ? Math.max(0, rawMonths) : 0;

  const { earnings, balance } = calculateYieldAmount(
    clampedDeposit,
    parsedMonths,
    selectedApy,
  );

  return (
    <AppShell subtitle="Dollar savings">
      <div className="space-y-8">
        {/* Editorial Header */}
        <header className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            DOLLAR SAVINGS
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
            Save &amp; Earn
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
            Earn automated daily yield on your USD savings. Pick higher rates or instant withdrawals anytime.
          </p>
        </header>

        {/* Loading State */}
        {loading && (
          <div className="space-y-6" aria-busy="true">
            <div className="grid gap-6 md:grid-cols-2">
              {Array.from({ length: 2 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-border bg-card p-6 space-y-5"
                >
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-10 w-10 rounded-xl" />
                    <Skeleton className="h-6 w-28 rounded-full" />
                  </div>
                  <div className="space-y-2">
                    <Skeleton className="h-5 w-28" />
                    <Skeleton className="h-9 w-36" />
                    <Skeleton className="h-4 w-full" />
                  </div>
                  <Skeleton className="h-4 w-28" />
                </div>
              ))}
            </div>
            <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <Skeleton className="h-6 w-40 mb-6" />
              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-4">
                  <Skeleton className="h-11 w-full rounded-xl" />
                  <Skeleton className="h-11 w-full rounded-xl" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                </div>
                <Skeleton className="h-48 w-full rounded-xl" />
              </div>
            </div>
          </div>
        )}

        {/* Error State */}
        {error && !loading && (
          <div className="rounded-2xl border border-border bg-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                Unable to load current savings rates
              </p>
              <p className="text-xs text-destructive dark:text-red-400">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void fetchPools()}
              className="self-start sm:self-auto rounded-full border border-border bg-background px-4 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              Try again
            </button>
          </div>
        )}

        {/* Main Content */}
        {!loading && !error && (
          <div className="space-y-8">
            {/* Side-by-Side Savings Cards */}
            <div className="grid gap-6 md:grid-cols-2">
              {/* Standard */}
              <Link
                to="/save/regular"
                className="group rounded-2xl border border-border bg-card p-6 flex flex-col justify-between transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                      <PiggyBank className="h-5 w-5" />
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>~24h cooldown</span>
                    </span>
                  </div>

                  <div className="space-y-2">
                    <h2 className="text-lg font-semibold tracking-tight text-foreground">
                      Standard
                    </h2>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono tabular-nums text-3xl font-semibold tracking-tight text-foreground">
                        {formatApy(regular?.apy)}
                      </span>
                      <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        APY
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground leading-relaxed pt-1">
                      Higher yield on USD savings · withdrawals settle automatically after a 24-hour cooldown
                    </p>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-border flex items-center justify-between text-xs font-medium text-foreground">
                  <span>Deposit into Standard</span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform" />
                </div>
              </Link>

              {/* Shielded */}
              <Link
                to="/save/protected"
                className="group rounded-2xl border border-border bg-card p-6 flex flex-col justify-between transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground">
                      <Zap className="h-3 w-3 shrink-0 text-emerald-700 dark:text-emerald-400" />
                      <span>Instant access</span>
                    </span>
                  </div>

                  <div className="space-y-2">
                    <h2 className="text-lg font-semibold tracking-tight text-foreground">
                      Shielded
                    </h2>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono tabular-nums text-3xl font-semibold tracking-tight text-foreground">
                        {formatApy(protectedPool?.apy)}
                      </span>
                      <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        APY
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground leading-relaxed pt-1">
                      Auto-protected against protocol risk · withdraw anytime with zero cooldown
                    </p>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-border flex items-center justify-between text-xs font-medium text-foreground">
                  <span>Deposit into Shielded</span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform" />
                </div>
              </Link>
            </div>

            {/* Yield Estimator */}
            <section
              aria-label="Yield estimator"
              className="rounded-2xl border border-border bg-card p-6 sm:p-8 space-y-6"
            >
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                  <Calculator className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
                    Yield estimator
                  </h2>
                </div>
              </div>

              <div className="grid gap-8 md:grid-cols-2">
                <div className="space-y-5">
                  <div className="space-y-2">
                    <label
                      htmlFor="save-deposit-amount"
                      className="text-xs font-medium text-foreground"
                    >
                      Deposit amount (USD)
                    </label>
                    <Input
                      id="save-deposit-amount"
                      type="number"
                      min="0"
                      step="any"
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(e.target.value)}
                      placeholder="1000"
                      className="h-11 rounded-xl border-border bg-background font-mono tabular-nums text-sm text-foreground"
                    />
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="save-duration-months"
                      className="text-xs font-medium text-foreground"
                    >
                      Duration (months)
                    </label>
                    <Input
                      id="save-duration-months"
                      type="number"
                      min="1"
                      step="1"
                      value={durationMonths}
                      onChange={(e) => setDurationMonths(e.target.value)}
                      placeholder="12"
                      className="h-11 rounded-xl border-border bg-background font-mono tabular-nums text-sm text-foreground"
                    />
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-medium text-foreground">
                      Savings option
                    </span>
                    <div
                      role="group"
                      aria-label="Savings option"
                      className="grid grid-cols-2 gap-1.5 rounded-full border border-border bg-muted p-1"
                    >
                      <button
                        type="button"
                        aria-pressed={selectedPool === "Standard"}
                        onClick={() => setSelectedPool("Standard")}
                        className={cn(
                          "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          selectedPool === "Standard"
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Standard{" "}
                        <span className="font-mono tabular-nums">
                          ({formatApy(regular?.apy)})
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={selectedPool === "Shielded"}
                        onClick={() => setSelectedPool("Shielded")}
                        className={cn(
                          "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          selectedPool === "Shielded"
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Shielded{" "}
                        <span className="font-mono tabular-nums">
                          ({formatApy(protectedPool?.apy)})
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Projected Outcome Panel */}
                <div className="rounded-xl border border-border bg-brand-bg p-6 flex flex-col justify-center gap-5">
                  <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                    PROJECTED OUTCOME
                  </p>

                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">
                      Estimated earnings
                    </p>
                    <p className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight text-emerald-700 dark:text-emerald-400">
                      +${formatMoneyString(earnings)}
                    </p>
                  </div>

                  <div className="h-px w-full bg-border" />

                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">
                      Projected balance
                    </p>
                    <p className="font-mono tabular-nums text-2xl font-semibold tracking-tight text-foreground">
                      ${formatMoneyString(balance)}
                    </p>
                  </div>

                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Based on the current{" "}
                    <span className="font-mono tabular-nums text-foreground">
                      {formatApy(selectedApy)}
                    </span>{" "}
                    variable APY over{" "}
                    <span className="font-mono tabular-nums text-foreground">
                      {parsedMonths}
                    </span>{" "}
                    {parsedMonths === 1 ? "month" : "months"}. Rates update live.
                  </p>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
};

export default Save;
