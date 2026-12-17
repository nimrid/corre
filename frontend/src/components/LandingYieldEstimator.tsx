import { useEffect, useState } from "react";
import { Calculator } from "lucide-react";
import { usePrivy } from "@privy-io/react-auth";
import { Button } from "@/components/ui/button";
import { clampNonNegativeNumber } from "@/utils/investingHelpers";
import { calculateYieldAmount, formatApy } from "@/utils/yieldCalculations";
import { cn } from "@/lib/utils";

interface PoolInfo {
  type: string;
  apy: number;
}

const FALLBACK_STANDARD_APY = 0.08;
const FALLBACK_SHIELDED_APY = 0.05;

const LandingYieldEstimator = () => {
  const { login } = usePrivy();
  const [regular, setRegular] = useState<PoolInfo | null>(null);
  const [protectedPool, setProtectedPool] = useState<PoolInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const [depositAmount, setDepositAmount] = useState<string>("1000");
  const [durationMonths, setDurationMonths] = useState<string>("12");
  const [selectedPool, setSelectedPool] = useState<"Standard" | "Shielded">("Standard");

  useEffect(() => {
    const fetchPools = async () => {
      const apiKey = import.meta.env.VITE_LULO_API_KEY;
      if (!apiKey) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const res = await fetch("https://api.lulo.fi/v1/pool.getPools", {
          method: "GET",
          headers: {
            "x-api-key": apiKey,
            "Content-Type": "application/json",
          },
        });

        if (res.ok) {
          const data = await res.json();
          const regularPool: PoolInfo | undefined = (data as { regular?: PoolInfo })?.regular;
          const protectedPoolData: PoolInfo | undefined = (data as { protected?: PoolInfo })?.protected;
          if (regularPool) setRegular(regularPool);
          if (protectedPoolData) setProtectedPool(protectedPoolData);
        }
      } catch {
        // Keep static fallback silently on landing page
      } finally {
        setLoading(false);
      }
    };

    fetchPools();
  }, []);

  const getSelectedApy = () => {
    if (loading || !regular) {
      return selectedPool === "Standard" ? FALLBACK_STANDARD_APY : FALLBACK_SHIELDED_APY;
    }

    if (selectedPool === "Standard") return regular?.apy || FALLBACK_STANDARD_APY;
    return protectedPool?.apy || FALLBACK_SHIELDED_APY;
  };

  const handleDepositChange = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      setDepositAmount("");
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setDepositAmount(String(clampNonNegativeNumber(trimmed)));
      return;
    }
    setDepositAmount(raw);
  };

  const handleMonthsChange = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      setDurationMonths("");
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setDurationMonths(String(Math.floor(clampNonNegativeNumber(trimmed))));
      return;
    }
    setDurationMonths(raw);
  };

  const clampedDeposit = clampNonNegativeNumber(depositAmount);
  const clampedMonths = Math.floor(clampNonNegativeNumber(durationMonths));
  const apyUsed = getSelectedApy();
  const { earnings, balance } = calculateYieldAmount(clampedDeposit, clampedMonths, apyUsed);

  return (
    <section
      id="yield-estimator"
      className="scroll-mt-20 py-20 sm:py-24 px-4 bg-background border-b border-border"
    >
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        {/* Narrative Side */}
        <div className="lg:col-span-6 space-y-6">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
            Dollar Savings
          </p>
          <h2 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight leading-[1.08] text-foreground">
            See what your dollars could earn.
          </h2>
          <p className="text-base leading-relaxed text-muted-foreground max-w-xl">
            Put idle dollars to work at live variable rates. Compare Standard yield and Shielded protection side by side, with full visibility into projected returns before you deposit.
          </p>
          <ul className="space-y-3 pt-4 border-t border-border text-sm text-muted-foreground">
            <li className="flex items-center gap-3">
              <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
              Automated rate routing across verified dollar vaults
            </li>
            <li className="flex items-center gap-3">
              <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
              No lock-up periods — withdraw anytime
            </li>
            <li className="flex items-center gap-3">
              <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
              Live compounding with transparent APY tracking
            </li>
          </ul>
        </div>

        {/* Interactive Calculator Card */}
        <div className="lg:col-span-6 w-full max-w-lg lg:ml-auto mx-auto">
          <div className="bg-card border border-border rounded-2xl p-6 sm:p-8 shadow-sm">
            <div className="flex items-center gap-2.5 mb-6">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-muted border border-border text-foreground">
                <Calculator className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">
                  Yield Estimator
                </h3>
                <p className="text-xs text-muted-foreground">
                  Estimated compound return in USD
                </p>
              </div>
            </div>

            <div className="space-y-5">
              <div className="space-y-2">
                <label
                  htmlFor="estimator-deposit"
                  className="text-sm font-medium text-foreground block"
                >
                  Deposit Amount (USD)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground font-mono text-base">
                    $
                  </span>
                  <input
                    id="estimator-deposit"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={depositAmount}
                    onChange={(e) => handleDepositChange(e.target.value)}
                    onBlur={() => setDepositAmount(String(clampNonNegativeNumber(depositAmount)))}
                    className="flex h-12 w-full rounded-xl border border-input bg-background pl-8 pr-3.5 py-2 text-xl md:text-xl font-mono tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
                    placeholder="1000"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="estimator-months"
                  className="text-sm font-medium text-foreground block"
                >
                  Duration (Months)
                </label>
                <input
                  id="estimator-months"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  value={durationMonths}
                  onChange={(e) => handleMonthsChange(e.target.value)}
                  onBlur={() =>
                    setDurationMonths(String(Math.floor(clampNonNegativeNumber(durationMonths))))
                  }
                  className="flex h-12 w-full rounded-xl border border-input bg-background px-3.5 py-2 text-xl md:text-xl font-mono tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
                  placeholder="12"
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">Strategy</span>
                  <span className="font-mono tabular-nums text-xs font-medium text-foreground">
                    {formatApy(apyUsed)} APY
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="Yield strategy"
                  className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-muted border border-border"
                >
                  <button
                    type="button"
                    aria-pressed={selectedPool === "Standard"}
                    onClick={() => setSelectedPool("Standard")}
                    className={cn(
                      "py-2.5 px-3 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selectedPool === "Standard"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Standard
                  </button>
                  <button
                    type="button"
                    aria-pressed={selectedPool === "Shielded"}
                    onClick={() => setSelectedPool("Shielded")}
                    className={cn(
                      "py-2.5 px-3 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selectedPool === "Shielded"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Shielded
                  </button>
                </div>
              </div>

              <div className="bg-brand-bg border border-border rounded-xl p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">
                    Projected Earnings
                  </p>
                  <p className="text-2xl sm:text-3xl font-semibold font-mono tabular-nums tracking-tight text-emerald-700 dark:text-emerald-400">
                    +${earnings}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-medium text-muted-foreground mb-1">
                    Total Balance
                  </p>
                  <p className="text-xl font-semibold font-mono tabular-nums text-foreground">
                    ${balance}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                onClick={() => login()}
                className="w-full h-12 rounded-full text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Start earning
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default LandingYieldEstimator;
