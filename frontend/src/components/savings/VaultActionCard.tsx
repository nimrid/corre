import { type FormEvent, useId } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { computePercentageAmount } from "@/utils/investingHelpers";
import {
  type VaultActionMode,
  computeVaultDepositProjection,
  formatSolscanTxUrl,
  truncateSignature,
} from "@/utils/savingsHelpers";
import { cn } from "@/lib/utils";

export interface VaultActionCardProps {
  vaultType: "regular" | "protected";
  mode: VaultActionMode;
  onModeChange: (mode: VaultActionMode) => void;
  amount: string;
  onAmountChange: (value: string) => void;
  walletBalance: number | null;
  vaultBalance: number | null;
  apy: number | null;
  pendingAction: "deposit" | "withdraw" | "complete" | null;
  error: string | null;
  success: { message: string; signature?: string } | null;
  onDeposit: (e: FormEvent) => void;
  onWithdraw: () => void;
}

const DEPOSIT_PRESETS = ["25", "50", "100"] as const;

const WITHDRAW_PRESETS: ReadonlyArray<{
  label: string;
  fraction: number;
  decimals: number;
}> = [
  { label: "25%", fraction: 0.25, decimals: 2 },
  { label: "50%", fraction: 0.5, decimals: 2 },
  { label: "100%", fraction: 1, decimals: 6 },
];

function formatAvailableUsd(value: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "—";
  }
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USDC`;
}

function formatProjectionUsd(value: number): string {
  return `+$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function VaultActionCard({
  vaultType,
  mode,
  onModeChange,
  amount,
  onAmountChange,
  walletBalance,
  vaultBalance,
  apy,
  pendingAction,
  error,
  success,
  onDeposit,
  onWithdraw,
}: VaultActionCardProps) {
  const inputId = useId();
  const isBusy = pendingAction !== null;
  const isDeposit = mode === "deposit";

  const availableBalance = isDeposit ? walletBalance : vaultBalance;
  const depositMaxValue = computePercentageAmount(walletBalance, 1, 2);

  const projection = isDeposit
    ? computeVaultDepositProjection(amount, apy)
    : { valid: false, monthlyUsd: 0, yearlyUsd: 0 };
  const showProjection = isDeposit && projection.valid && Number(amount) >= 1;

  const receiptUrl = success?.signature
    ? formatSolscanTxUrl(success.signature)
    : null;

  const handleSubmit = (e: FormEvent) => {
    if (isBusy) {
      e.preventDefault();
      return;
    }
    if (isDeposit) {
      onDeposit(e);
      return;
    }
    e.preventDefault();
    onWithdraw();
  };

  const submitLabel = isDeposit
    ? pendingAction === "deposit"
      ? "Depositing..."
      : "Deposit USDC"
    : pendingAction === "withdraw"
      ? "Withdrawing..."
      : vaultType === "regular"
        ? "Request withdrawal"
        : "Withdraw USDC";

  return (
    <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
      <div
        role="group"
        aria-label="Vault action"
        className="grid grid-cols-2 gap-1 rounded-full border border-border bg-muted p-1"
      >
        <button
          type="button"
          aria-pressed={isDeposit}
          disabled={isBusy}
          onClick={() => onModeChange("deposit")}
          className={cn(
            "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
            isDeposit
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Deposit
        </button>
        <button
          type="button"
          aria-pressed={!isDeposit}
          disabled={isBusy}
          onClick={() => onModeChange("withdraw")}
          className={cn(
            "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
            !isDeposit
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Withdraw
        </button>
      </div>

      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <Label htmlFor={inputId} className="text-xs font-medium text-foreground">
              {isDeposit ? "Deposit amount" : "Withdraw amount"}
            </Label>
            <span className="text-xs text-muted-foreground">
              Available:{" "}
              <span className="font-mono tabular-nums text-foreground">
                {formatAvailableUsd(availableBalance)}
              </span>
            </span>
          </div>

          <div className="relative">
            <Input
              id={inputId}
              type="number"
              inputMode="decimal"
              min="1"
              step={isDeposit ? "0.01" : "any"}
              placeholder="0.00"
              value={amount}
              disabled={isBusy}
              onChange={(e) => onAmountChange(e.target.value)}
              className="h-12 pr-16 rounded-xl bg-background border-border font-mono tabular-nums text-xl md:text-xl"
            />
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-xs font-mono font-medium text-muted-foreground">
              USDC
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isDeposit ? (
            <>
              {DEPOSIT_PRESETS.map((preset) => {
                const isActive = amount === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={isBusy}
                    onClick={() => onAmountChange(preset)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-mono tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45",
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                    )}
                  >
                    ${preset}
                  </button>
                );
              })}
              <button
                type="button"
                disabled={!depositMaxValue || isBusy}
                onClick={() => {
                  if (depositMaxValue) {
                    onAmountChange(depositMaxValue);
                  }
                }}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45",
                  depositMaxValue !== "" && amount === depositMaxValue
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                Max
              </button>
            </>
          ) : (
            WITHDRAW_PRESETS.map((preset) => {
              const previewVal = computePercentageAmount(
                vaultBalance,
                preset.fraction,
                preset.decimals,
              );
              const isActive = Boolean(previewVal && amount === previewVal);
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={!previewVal || isBusy}
                  onClick={() => {
                    if (previewVal) {
                      onAmountChange(previewVal);
                    }
                  }}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-mono tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-45",
                    isActive
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                  )}
                >
                  {preset.label}
                </button>
              );
            })
          )}
        </div>

        {showProjection && (
          <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Est. monthly</span>
              <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                {formatProjectionUsd(projection.monthlyUsd)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Est. yearly</span>
              <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                {formatProjectionUsd(projection.yearlyUsd)}
              </span>
            </div>
          </div>
        )}

        {!isDeposit &&
          (vaultType === "regular" ? (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
              ~24-hour cooldown applies before funds can be claimed to your wallet.
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
              Instant withdrawal — USDC arrives directly in your wallet with no cooldown.
            </div>
          ))}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive dark:text-red-400 leading-relaxed"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 space-y-1.5 leading-relaxed"
          >
            <p>{success.message}</p>
            {receiptUrl && success.signature && (
              <a
                href={receiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
              >
                <span>View receipt</span>
                <span className="font-mono tabular-nums">
                  ({truncateSignature(success.signature)})
                </span>
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
              </a>
            )}
          </div>
        )}

        <Button
          type="submit"
          className="w-full h-11 rounded-full font-semibold"
          disabled={isBusy}
        >
          {submitLabel}
        </Button>

        <p className="text-[11px] text-center text-muted-foreground leading-relaxed">
          Minimum $1.00 · Gas fees sponsored when eligible
        </p>
      </form>
    </div>
  );
}
