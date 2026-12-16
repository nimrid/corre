import { Link } from "react-router-dom";
import { ArrowRight, Landmark, Plus, Wallet } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";

const Send = () => {
  return (
    <AppShell subtitle="Move money" maxWidth="narrow">
      <div className="space-y-8">
        {/* Editorial Header */}
        <header className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            MOVE MONEY
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
            Send &amp; Cash Out
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Withdraw straight to your bank account or send USDC to another wallet.
          </p>
        </header>

        {/* Primary Transfer Options */}
        <div className="grid gap-5 sm:grid-cols-2">
          {/* Cash out to bank */}
          <Link
            to="/send/bank"
            className="group rounded-2xl border border-border bg-card p-6 flex flex-col justify-between transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="space-y-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                <Landmark className="h-5 w-5" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Cash out to bank
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Instant payout to your local bank account.
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-border flex items-center justify-between text-xs font-medium text-foreground">
              <span>Cash out</span>
              <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform" />
            </div>
          </Link>

          {/* Send to wallet */}
          <Link
            to="/send/wallet"
            className="group rounded-2xl border border-border bg-card p-6 flex flex-col justify-between transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="space-y-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                <Wallet className="h-5 w-5" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Send to wallet
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Transfer USDC across Solana and Arc.
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-border flex items-center justify-between text-xs font-medium text-foreground">
              <span>Send funds</span>
              <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform" />
            </div>
          </Link>
        </div>

        {/* Symmetric Deposit Strip */}
        <section
          aria-label="Add cash"
          className="rounded-2xl border border-border bg-brand-bg px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground">
              <Plus className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                Need to top up your balance?
              </p>
              <p className="text-xs text-muted-foreground">
                Deposit cash from your local bank or fund with USDC.
              </p>
            </div>
          </div>

          <Link
            to="/buy-usdc"
            className="inline-flex items-center justify-center gap-1.5 self-start sm:self-auto shrink-0 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Add Cash</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      </div>
    </AppShell>
  );
};

export default Send;
