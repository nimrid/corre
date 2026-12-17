import PublicArticleLayout from "@/components/PublicArticleLayout";
import { AlertTriangle, ShieldAlert, TrendingDown, Scale, Building2 } from "lucide-react";

const Disclaimer = () => {
  return (
    <PublicArticleLayout
      kicker="Legal · Risk & Disclosures"
      title="CORRE PROTOCOL: GENERAL DISCLAIMER"
      meta="Last Updated: December 6, 2026 | Version 1.1"
    >
      <div className="space-y-8">
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-sm leading-relaxed flex gap-3 items-start">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <p>
            Please read this disclaimer carefully before using the Corre interface, yield vaults, tokenized stock trading, or cross-border payment tools. By using our platform, you acknowledge and agree to the risks described below.
          </p>
        </div>

        <div className="space-y-8 text-sm sm:text-base leading-relaxed text-muted-foreground">
          <section className="space-y-3">
            <div className="flex items-center gap-2.5 text-foreground font-semibold text-lg tracking-tight">
              <Scale className="w-5 h-5 text-primary shrink-0" />
              <h2>1. NO FINANCIAL OR INVESTMENT ADVICE</h2>
            </div>
            <p>
              The information provided on the Corre platform, web interface, and associated documentation does not constitute investment advice, financial advice, trading advice, or any other sort of recommendation.
            </p>
            <p>
              Corre does not recommend that any cryptocurrency, tokenized asset, vault strategy, or yield product should be bought, sold, or held by you. You are solely responsible for conducting your own due diligence and consulting with qualified financial, tax, and legal advisors before making any investment decisions.
            </p>
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2.5 text-foreground font-semibold text-lg tracking-tight">
              <ShieldAlert className="w-5 h-5 text-primary shrink-0" />
              <h2>2. NON-CUSTODIAL PLATFORM &amp; USER CONTROL</h2>
            </div>
            <p>
              Corre provides a decentralized interface to non-custodial smart contracts deployed on the Solana blockchain.
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong className="text-foreground">Full Control:</strong> You retain complete ownership and exclusive control over your private keys, embedded wallets (via Privy), and digital assets.
              </li>
              <li>
                <strong className="text-foreground">No Asset Custody:</strong> Corre never takes custody of user funds, stores seed phrases, or possesses the ability to reverse or pause your on-chain transactions.
              </li>
              <li>
                <strong className="text-foreground">Loss of Credentials:</strong> If you lose access to your login credentials or wallet keys, Corre cannot recover your funds or reset access.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2.5 text-foreground font-semibold text-lg tracking-tight">
              <TrendingDown className="w-5 h-5 text-primary shrink-0" />
              <h2>3. DEFI YIELD VAULT &amp; PROTOCOL RISKS</h2>
            </div>
            <p>
              Yield-generating products on Corre (including Standard and Shielded Savings Vaults) route funds through third-party automated liquidity and lending protocols (such as Lulo and LI.FI).
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong className="text-foreground">Smart Contract Vulnerabilities:</strong> Smart contracts are subject to technical risks, including bugs, exploits, or unexpected code execution that could result in total loss of deposited capital.
              </li>
              <li>
                <strong className="text-foreground">Yield Variable Rates:</strong> Yield rates, APYs, and projected returns displayed on the interface are dynamic and subject to market fluctuations. Returns are not guaranteed.
              </li>
              <li>
                <strong className="text-foreground">Third-Party Protocol Risk:</strong> Corre is not liable for protocol failures, insolvency, or liquidity shortages in third-party yield integrations.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2.5 text-foreground font-semibold text-lg tracking-tight">
              <Building2 className="w-5 h-5 text-primary shrink-0" />
              <h2>4. TOKENIZED STOCKS &amp; GLOBAL INVESTMENTS</h2>
            </div>
            <p>
              Corre enables access to tokenized US equities on Solana powered by{" "}
              <a
                href="https://sunrise.xyz"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
              >
                Sunrise
              </a>{" "}
              and{" "}
              <a
                href="https://support.backpack.exchange/exchange/backpack-securities/tokenized-securities"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
              >
                Backpack Securities
              </a>
              , as well as legacy tokenized assets routed via Solana liquidity aggregators.
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong className="text-foreground">Eligibility &amp; Jurisdictional Restrictions:</strong>{" "}
                Buying and selling tokenized US stocks is only available to eligible users in supported jurisdictions under Backpack Securities / Trek documentation and applicable law. Orders from restricted regions or addresses may be blocked.
              </li>
              <li>
                <strong className="text-foreground">1:1 Tokenized Equities &amp; Conversion:</strong>{" "}
                Backpack Securities tokenized stocks are issued on Solana (Token-2022) and backed 1:1 by underlying shares held in custody, subject to the{" "}
                <a
                  href="https://support.backpack.exchange/legal/general-legal/user-agreement"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  Backpack Securities User Agreement
                </a>{" "}
                and{" "}
                <a
                  href="https://sunrise.xyz/terms-of-service#disclosures"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  Sunrise Terms of Service &amp; Disclosures
                </a>
                . Direct brokerage conversions, dividends, and corporate action entitlements are governed exclusively by Backpack Securities&apos; terms.
              </li>
              <li>
                <strong className="text-foreground">RFQ Market Hours &amp; Settlement:</strong>{" "}
                Sunrise RFQ orders trade from Sunday 8:00 PM to Friday 8:00 PM Eastern Time (excluding US market holidays and halts). An open RFQ order may be partially filled, cancelled, or refunded automatically to your wallet if a solver cannot fill it within the on-chain TTL.
              </li>
              <li>
                <strong className="text-foreground">No FDIC or SIPC Insurance:</strong>{" "}
                Digital assets and tokenized stocks held in self-custodial Solana wallets are NOT protected by the Federal Deposit Insurance Corporation (FDIC) or Securities Investor Protection Corporation (SIPC).
              </li>
              <li>
                <strong className="text-foreground">Market Volatility &amp; Risk of Loss:</strong>{" "}
                Equity prices fluctuate rapidly, particularly during pre-market, post-market, and overnight sessions. You may lose some or all of your invested capital.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground tracking-tight">5. CROSS-BORDER PAYMENTS &amp; FIAT RAMP DISCLOSURES</h2>
            <p>
              Cross-border transfers to traditional bank accounts (e.g., African banking corridors including Naira NGN payouts) and fiat-to-crypto purchases are processed in coordination with licensed third-party payment infrastructure providers.
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong className="text-foreground">Bank Settlement Delays:</strong> While off-ramps are optimized for speed, bank processing times, local banking network downtime, or compliance checks may occasionally delay fiat credit to your destination account.
              </li>
              <li>
                <strong className="text-foreground">Exchange Rate Fluctuations:</strong> Currency exchange rates (such as USD/NGN) are dynamically determined at the time of conversion.
              </li>
            </ul>
          </section>

          <section className="space-y-3 border-t border-border pt-6">
            <h2 className="text-lg font-semibold text-foreground tracking-tight">6. CONTACT &amp; INQUIRIES</h2>
            <p>
              If you have questions regarding this Disclaimer or need technical support, please reach out via:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                Email:{" "}
                <a
                  href="mailto:eddy@corre.bond"
                  className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  eddy@corre.bond
                </a>
              </li>
              <li>
                Telegram Community:{" "}
                <a
                  href="https://t.me/+_ExsYWddoeNmZTA0"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  Corre Official Telegram
                </a>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </PublicArticleLayout>
  );
};

export default Disclaimer;
