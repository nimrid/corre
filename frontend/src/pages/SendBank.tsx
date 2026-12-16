import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { ArrowLeft, BanknoteIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";

const SendBank = () => {
  const navigate = useNavigate();

  return (
    <AppShell subtitle="Send to bank" maxWidth="narrow">
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => navigate("/send")}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Send</span>
        </button>

        <div className="glass-card p-6 sm:p-8 rounded-2xl space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Send to bank
            </h1>
            <p className="text-sm text-muted-foreground">
              Cash out your USDC to bank accounts across all supported countries. More added gradually.
            </p>
          </div>

          <div className="space-y-3">
            <p className="text-xs sm:text-sm text-muted-foreground">
              Choose your preferred off-ramp method:
            </p>
            <div className="flex flex-wrap items-center gap-3 sm:gap-4 pt-2">
              <Button
                type="button"
                size="lg"
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold"
                onClick={() => navigate("/send/bank/africa")}
              >
                <BanknoteIcon className="w-4 h-4" />
                Nigeria bank off-ramp
                <span className="text-[10px] ml-1 px-1.5 py-0.5 rounded-full bg-primary-foreground/15 text-primary-foreground font-normal">
                  Solana &amp; Arc
                </span>
              </Button>

              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold opacity-70"
              >
                <BanknoteIcon className="w-4 h-4" />
                Global bank off-ramp (coming soon)
              </Button>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
};

export default SendBank;
