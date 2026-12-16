import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Fuel,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Timer,
} from "lucide-react";
import type { useTradeDialog } from "./useTradeDialog";

interface TradeDialogProps {
  /** Return value of useTradeDialog */
  trade: ReturnType<typeof useTradeDialog>;
  tokenSymbol: string | undefined;
  /** e.g. "4,230.12 USDC" or "12.5 AAPL" */
  availableLabel: string;
  /** "buy" | "sell" */
  direction: "buy" | "sell";
  isSunriseToken?: boolean;
}

export default function TradeDialog({
  trade,
  tokenSymbol,
  availableLabel,
  direction,
  isSunriseToken = true,
}: TradeDialogProps) {
  const isBuy = direction === "buy";
  const txToView = trade.finalTxHash || trade.openTxHash;
  const estSeconds =
    trade.estimatedDurationMs != null
      ? Math.max(1, Math.round(trade.estimatedDurationMs / 1000))
      : null;

  const isInFlight =
    trade.executeLoading &&
    (trade.executionStage === "signing" ||
      trade.executionStage === "submitted" ||
      trade.executionStage === "open");

  const isExpiringSoon =
    trade.quoteExpiresInSec != null && trade.quoteExpiresInSec <= 10;

  return (
    <Dialog
      open={trade.open}
      onOpenChange={(nextOpen) => {
        // Avoid accidental close while actively submitting/waiting for a fill
        if (!nextOpen && trade.executeLoading) return;
        trade.setOpen(nextOpen);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>
              {isBuy ? "Buy" : "Sell"} {tokenSymbol}
            </DialogTitle>
            {isSunriseToken && (
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
                <ShieldCheck className="w-3 h-3" />
                Sunrise RFQ
              </span>
            )}
          </div>
        </DialogHeader>

        <div className="space-y-4">
          <div className="text-sm text-muted-foreground flex items-center justify-between">
            <span>{isBuy ? "Pay with USDC" : "Sell shares"}</span>
            <span>Available: {availableLabel}</span>
          </div>

          <div className="space-y-2">
            <Input
              type="number"
              min="0"
              step="0.000001"
              inputMode="decimal"
              placeholder="0.00"
              disabled={trade.executeLoading}
              value={trade.input}
              onChange={(e) => trade.setInput(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {isBuy
                ? `Enter the amount of USDC you want to invest in ${tokenSymbol}. Minimum: $5.00`
                : `Enter the amount of ${tokenSymbol} you want to sell for USDC.`}
            </p>
          </div>

          {/* Quote Summary Box */}
          <div className="rounded-xl bg-secondary/40 border border-border/60 p-3.5 text-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {isBuy ? "Estimated shares" : "Estimated USDC"}
              </span>
              <span className="font-semibold">
                {trade.quoteLoading
                  ? "Fetching quote..."
                  : trade.outAmount != null
                  ? `${trade.outAmount} ${isBuy ? tokenSymbol : "USDC"}`
                  : "-"}
              </span>
            </div>

            {/* Quote metadata rows (gas sponsorship, fee, ETA, live expiry countdown) */}
            {trade.outAmount && !trade.quoteLoading && isSunriseToken && (
              <div className="pt-2 border-t border-border/50 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Fuel className="w-3 h-3" />
                    Network gas
                  </span>
                  {trade.signedBySponsor ? (
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                      Free (Sponsored)
                    </span>
                  ) : (
                    <span>Paid in SOL</span>
                  )}
                </div>

                {trade.integratorFeeBps != null && trade.integratorFeeBps > 0 && (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Platform fee (included)</span>
                    <span className="font-medium text-foreground">
                      {(trade.integratorFeeBps / 100).toFixed(2)}%
                    </span>
                  </div>
                )}

                {estSeconds != null && (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Est. settlement
                    </span>
                    <span>~{estSeconds}s</span>
                  </div>
                )}

                {trade.quoteExpiresInSec != null && trade.quoteExpiresInSec > 0 && (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Timer className="w-3 h-3" />
                      Quote valid for
                    </span>
                    <div className="inline-flex items-center gap-1.5">
                      <span
                        className={`font-medium tabular-nums ${
                          isExpiringSoon
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-foreground"
                        }`}
                      >
                        {trade.quoteExpiresInSec}s
                      </span>
                      <button
                        type="button"
                        onClick={trade.refreshQuote}
                        title="Refresh quote"
                        className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Live RFQ Progress Indicator */}
            {isInFlight && trade.executionStatusMessage && (
              <div className="pt-2 border-t border-border/50 flex items-center gap-2 text-xs text-primary">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>{trade.executionStatusMessage}</span>
              </div>
            )}

            {trade.quoteError && (
              <p className="text-xs text-destructive break-words pt-1">{trade.quoteError}</p>
            )}

            {trade.executeError && !trade.quoteError && (
              <p className="text-xs text-destructive break-words pt-1">{trade.executeError}</p>
            )}

            {trade.executeSuccess && (
              <div className="flex items-start gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 pt-1">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{trade.executeSuccess}</span>
              </div>
            )}

            {txToView && (
              <div className="pt-1">
                <a
                  href={`https://solscan.io/tx/${txToView}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <span>View transaction on Solscan</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>

          {trade.quoteNeedsRefresh && !trade.complianceBlocked ? (
            <Button
              type="button"
              variant="outline"
              className="w-full rounded-full font-semibold gap-1.5"
              disabled={trade.quoteLoading}
              onClick={trade.refreshQuote}
            >
              <RefreshCw className={`w-4 h-4 ${trade.quoteLoading ? "animate-spin" : ""}`} />
              Refresh quote
            </Button>
          ) : (
            <Button
              type="button"
              className="w-full rounded-full font-semibold"
              disabled={
                trade.complianceBlocked ||
                !trade.outAmount ||
                trade.quoteLoading ||
                trade.executeLoading ||
                !trade.unsignedTx ||
                !trade.requestId
              }
              onClick={trade.handleExecute}
            >
              {trade.executeLoading
                ? trade.executionStage === "open"
                  ? "Waiting for fill..."
                  : "Confirming..."
                : isBuy
                ? "Confirm buy"
                : "Confirm sell"}
            </Button>
          )}

          {/* Compliance & Disclosures Footer */}
          {isSunriseToken && (
            <p className="text-[11px] leading-relaxed text-muted-foreground text-center pt-1">
              Tokenized equities via Sunrise &amp; Backpack Securities are subject to jurisdiction
              eligibility and market hours. By trading, you agree to the{" "}
              <a
                href="https://sunrise.xyz/terms-of-service#disclosures"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-foreground"
              >
                Sunrise Disclosures
              </a>
              ,{" "}
              <a
                href="https://support.backpack.exchange/legal/general-legal/user-agreement"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-foreground"
              >
                Backpack User Agreement
              </a>
              , and{" "}
              <Link
                to="/disclaimer"
                onClick={() => trade.setOpen(false)}
                className="underline hover:text-foreground"
              >
                Corre Disclaimer
              </Link>
              .
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
