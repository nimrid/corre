import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Globe, Landmark } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";

const SendBank = () => {
  return (
    <AppShell subtitle="Send to bank" maxWidth="default">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/send"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Send</span>
          </Link>
        </div>

        {/* Warm Editorial Header Band */}
        <header className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            BANK OFF-RAMP
          </p>
          <div className="space-y-2">
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              Send to bank
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              Cash out your USDC directly to a local bank account. More countries are added over time.
            </p>
          </div>
        </header>

        {/* Destination Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Active: Nigeria bank transfer */}
          <Link
            to="/send/bank/africa"
            className="group rounded-2xl border border-border bg-card p-6 flex flex-col justify-between hover:border-foreground/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                  <Landmark className="h-5 w-5" />
                </div>
                <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  NGN · Solana &amp; Arc
                </span>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Nigeria bank transfer
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Withdraw USDC straight to any Nigerian bank account in Naira from Solana or Arc.
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-border flex items-center justify-between text-xs font-medium text-foreground">
              <span>Continue</span>
              <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-transform" />
            </div>
          </Link>

          {/* Calm muted non-interactive card: Global bank transfers */}
          <div className="rounded-2xl border border-border bg-card/60 p-6 flex flex-col justify-between opacity-75">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-muted text-muted-foreground">
                  <Globe className="h-5 w-5" />
                </div>
                <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Coming soon
                </span>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Global bank transfers
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Direct payouts to US, UK, and European bank accounts are on the way.
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-border flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Not yet available</span>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
};

export default SendBank;
