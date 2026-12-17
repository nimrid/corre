import { ArrowRight } from "lucide-react";
import { usePrivy } from "@privy-io/react-auth";
import { Button } from "@/components/ui/button";

const PILLARS = [
  {
    title: "190+ US Stocks",
    detail: "1:1 backed shares in USD",
  },
  {
    title: "Dollar Savings",
    detail: "Automated live USD yield",
  },
  {
    title: "AI Co-Pilot",
    detail: "In-app, ChatGPT & Claude",
  },
] as const;

const Hero = () => {
  const { login } = usePrivy();

  return (
    <section className="bg-brand-bg border-b border-border pt-28 pb-20 sm:pt-36 sm:pb-24 px-4">
      <div className="max-w-4xl mx-auto text-center">
        <p className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-card border border-border text-[11px] font-medium uppercase tracking-[0.16em] text-muted-foreground mb-7">
          GLOBAL WEALTH · AI CO-PILOT
        </p>

        <h1 className="font-serif text-5xl sm:text-6xl lg:text-7xl font-normal tracking-tight leading-[1.05] text-foreground">
          Your money, working globally.
        </h1>

        <p className="mt-6 text-base sm:text-lg leading-relaxed text-muted-foreground max-w-2xl mx-auto">
          Own US stocks, African private markets, and high-yield dollars in one app — with an AI co-pilot that runs your money on autopilot (including inside ChatGPT &amp; Claude).
        </p>

        <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-3.5">
          <Button
            type="button"
            onClick={() => login()}
            size="lg"
            className="group w-full sm:w-auto rounded-full px-7 h-12 text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Get started
            <ArrowRight className="ml-2 w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </Button>

          <a
            href="#yield-estimator"
            className="inline-flex items-center justify-center w-full sm:w-auto rounded-full px-7 h-12 text-sm font-medium border border-border bg-card text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Estimate yield
          </a>
        </div>

        <div className="mt-14 pt-9 border-t border-border grid grid-cols-1 sm:grid-cols-3 gap-6 max-w-3xl mx-auto">
          {PILLARS.map((pillar) => (
            <div key={pillar.title} className="space-y-1">
              <div className="text-sm font-semibold tracking-tight text-foreground">
                {pillar.title}
              </div>
              <div className="text-xs text-muted-foreground">
                {pillar.detail}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default Hero;
