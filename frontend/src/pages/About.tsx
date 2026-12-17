import PublicArticleLayout from "@/components/PublicArticleLayout";
import { ShieldCheck, Landmark, Globe, Zap } from "lucide-react";

const About = () => {
  return (
    <PublicArticleLayout
      kicker="About Corre"
      title="About Corre"
      subtitle="Own US stocks, African private markets, and high-yield dollars in one calm app — with an AI co-pilot that helps run your money on autopilot."
    >
      <div className="space-y-8 text-sm sm:text-base leading-7 text-muted-foreground">
        <section className="space-y-3">
          <div className="flex items-center gap-2.5 text-foreground font-semibold text-xl tracking-tight">
            <Globe className="w-5 h-5 text-primary shrink-0" />
            <h2>Who We Are</h2>
          </div>
          <p>
            Corre is a global wealth and dollar savings app built for modern investors. Wealth generation should not be limited by geography, fragmented accounts, or complex infrastructure. Corre brings global equities, automated yield, local currency ramps, and AI execution into a single, readable experience.
          </p>
        </section>

        <section className="space-y-3">
          <div className="flex items-center gap-2.5 text-foreground font-semibold text-xl tracking-tight">
            <Landmark className="w-5 h-5 text-primary shrink-0" />
            <h2>What We Do</h2>
          </div>
          <p>Corre brings four core financial pillars together in one account:</p>
          <ul className="list-disc pl-5 space-y-2.5">
            <li>
              <strong className="text-foreground">US Stocks:</strong> Invest in 190+ US stocks and ETFs (including AAPL, MSFT, and TSLA) settled directly in USD and backed 1:1 by real shares.
            </li>
            <li>
              <strong className="text-foreground">Automated Dollar Savings:</strong> Earn live daily returns on idle USD across Standard and Shielded vaults routed through protocols such as Lulo and LI.FI, with zero lock-ups.
            </li>
            <li>
              <strong className="text-foreground">African Private Markets &amp; Naira Ramps:</strong> Access vetted African private-market opportunities and move funds directly between Nigerian bank accounts (NGN) and USD.
            </li>
            <li>
              <strong className="text-foreground">AI Co-Pilot:</strong> Connect Corre to ChatGPT, Claude, or your in-app assistant to check balances, save, invest, and rebalance on autopilot.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <div className="flex items-center gap-2.5 text-foreground font-semibold text-xl tracking-tight">
            <Zap className="w-5 h-5 text-primary shrink-0" />
            <h2>How We Help You</h2>
          </div>
          <p>
            Managing global assets across borders shouldn&apos;t require juggling wallets, spreadsheets, or network fees:
          </p>
          <ul className="list-disc pl-5 space-y-2.5">
            <li>
              <strong className="text-foreground">Gas Sponsorship:</strong> Corre covers eligible network fees in the background so deposits, transfers, and portfolio actions stay simple and predictable.
            </li>
            <li>
              <strong className="text-foreground">Calm, Plain-English Design:</strong> Unified USD balances, transparent receipts, and clear numbers let you focus on your goals instead of underlying plumbing.
            </li>
            <li>
              <strong className="text-foreground">Self-Custodial Control:</strong> Powered by Privy hybrid authentication and direct on-chain settlement, you keep full ownership and control of your funds at all times.
            </li>
          </ul>
        </section>

        <section className="space-y-3 border-t border-border pt-6">
          <div className="flex items-center gap-2.5 text-foreground font-semibold text-xl tracking-tight">
            <ShieldCheck className="w-5 h-5 text-primary shrink-0" />
            <h2>Our Mission</h2>
          </div>
          <p>
            Our mission is to make borderless wealth building straightforward and accessible. Whether you are preserving purchasing power in high-yield dollars, owning leading US equities, investing in African private markets, or sending money home, Corre gives you the tools to move with clarity.
          </p>
        </section>
      </div>
    </PublicArticleLayout>
  );
};

export default About;
