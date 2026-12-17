import { ArrowRight, Bot, Building2, Coins, LineChart } from "lucide-react";
import { Link } from "react-router-dom";

const bentoCards = [
  {
    icon: LineChart,
    kicker: "Equities",
    title: "US Stocks",
    description:
      "Invest in 190+ US stocks and ETFs backed 1:1 by real shares, settled directly in dollars with clear pricing.",
  },
  {
    icon: Coins,
    kicker: "Yield",
    title: "Automated Dollar Savings",
    description:
      "Earn live daily returns on idle USD across Standard and Shielded vaults — withdraw anytime with zero lock-ups.",
  },
  {
    icon: Building2,
    kicker: "Local & Private",
    title: "African Private Markets & Naira Ramps",
    description:
      "Access vetted African private-market investments and move directly between Nigerian bank accounts and USD.",
  },
  {
    icon: Bot,
    kicker: "Autopilot",
    title: "AI Co-Pilot (ChatGPT & Claude)",
    description:
      "Connect Corre to ChatGPT, Claude, or your in-app assistant to check balances, move funds, and rebalance on autopilot.",
    linkTo: "/ai-guide",
    linkLabel: "Connect AI agents",
  },
];

const Features = () => {
  return (
    <section className="py-20 sm:py-24 px-4 bg-background">
      <div className="max-w-6xl mx-auto">
        <div className="max-w-2xl space-y-4 mb-12">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
            One Platform
          </p>
          <h2 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight leading-[1.08] text-foreground">
            Built for global wealth.
          </h2>
          <p className="text-base text-muted-foreground leading-relaxed">
            Four core building blocks in one calm account — from US equities and dollar savings to African private markets and automated AI execution.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {bentoCards.map((card) => (
            <div
              key={card.title}
              className="bg-card border border-border rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6 transition-colors hover:border-primary/40"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-muted border border-border text-foreground">
                    <card.icon className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                    {card.kicker}
                  </span>
                </div>

                <h3 className="text-xl font-semibold tracking-tight text-foreground">
                  {card.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {card.description}
                </p>
              </div>

              {card.linkTo && card.linkLabel && (
                <div className="pt-2 border-t border-border">
                  <Link
                    to={card.linkTo}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:text-primary transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {card.linkLabel}
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default Features;
