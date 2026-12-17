import { AppShell } from "@/components/layout/AppShell";
import { ArrowLeft, ArrowRight, Building2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { RWA_TOKENS, type RwaTokenConfig } from "@/config/rwaTokens";
import { fetchRwaAsset, getGetEquityConnection } from "@/services/getEquityService";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";

const LEGACY_PRIVATE_ITEMS = [
  {
    id: "nilep-palm-oil",
    name: "Palm Oil Mill Operations",
    provider: "Nilep",
    location: "Cross River State, Nigeria",
    roi: "10% - 15% fixed",
    type: "Agriculture",
  },
];

const InvestPrivateMarket = () => {
  const [livePrices, setLivePrices] = useState<Record<string, number>>({});

  // Fetch live on-chain prices for RWA assets
  useEffect(() => {
    let isMounted = true;
    const connection = getGetEquityConnection();

    const loadPrices = async () => {
      const prices: Record<string, number> = {};
      for (const token of RWA_TOKENS) {
        try {
          const asset = await fetchRwaAsset(connection, token.mint);
          if (asset && isMounted) {
            prices[token.id] = asset.priceUSD;
          }
        } catch (err) {
          console.error(`Failed to fetch on-chain price for ${token.symbol}:`, err);
        }
      }
      if (isMounted) setLivePrices(prices);
    };

    void loadPrices();
    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <AppShell subtitle="African Markets" maxWidth="default">
      <div className="space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/invest"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Invest</span>
          </Link>
        </div>

        {/* Warm Editorial Header Band */}
        <header className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            AFRICAN MARKETS
          </p>
          <div className="space-y-2">
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              African Markets &amp; Private Ventures
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              Invest in tokenized African stocks, sovereign treasury bills, private credit, and institutional venture syndicates.
            </p>
          </div>
        </header>

        {/* Section 1: African Stocks & Tokenized Assets */}
        <section aria-label="African Stocks & Tokenized Assets" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
              African Stocks &amp; Tokenized Assets
            </h2>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {RWA_TOKENS.length} offerings
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {RWA_TOKENS.map((token: RwaTokenConfig) => {
              const livePrice = livePrices[token.id];
              const currPrefix = token.payoutSymbol === "cNGN" ? "₦" : "$";

              return (
                <Link
                  key={token.id}
                  to={`/invest/private-market/${token.id}`}
                  className="group flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5 hover:border-foreground/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-start gap-4">
                    <Avatar className="shrink-0 w-12 h-12 rounded-xl border border-border bg-muted/50">
                      <AvatarImage src={token.icon} alt={token.name} className="object-cover" />
                      <AvatarFallback className="rounded-xl bg-muted text-foreground font-mono text-sm font-semibold">
                        {token.symbol.slice(0, 2)}
                      </AvatarFallback>
                    </Avatar>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="outline" className="font-mono text-[10px] px-2 py-0 h-5">
                          {token.symbol}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px] px-2 py-0 h-5">
                          {token.category}
                        </Badge>
                      </div>
                      <h3 className="text-base font-semibold text-foreground leading-snug">
                        {token.name}
                      </h3>
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
                        <Building2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{token.issuer}</span>
                        {token.location && <span>&bull; {token.location}</span>}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-border/60 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        Unit Price
                      </p>
                      <p className="font-mono tabular-nums text-base font-semibold text-foreground">
                        {livePrice !== undefined
                          ? `${currPrefix}${livePrice.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })} ${token.payoutSymbol}`
                          : "Loading..."}
                      </p>
                    </div>

                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                      <span>Explore</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Section 2: Private Venture Syndicates */}
        <section aria-label="Private Venture Syndicates" className="space-y-4 pt-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
              Private Venture Syndicates
            </h2>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {LEGACY_PRIVATE_ITEMS.length} syndicate
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {LEGACY_PRIVATE_ITEMS.map((item) => (
              <Link
                key={item.id}
                to={`/invest/private-market/${item.id}`}
                className="group flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5 hover:border-foreground/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-start gap-4">
                  <div className="shrink-0 w-12 h-12 rounded-xl border border-border bg-muted/50 flex items-center justify-center text-foreground font-serif text-lg">
                    {item.provider.slice(0, 1)}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="secondary" className="text-[10px] px-2 py-0 h-5">
                        {item.type}
                      </Badge>
                    </div>
                    <h3 className="text-base font-semibold text-foreground leading-snug">
                      {item.name}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {item.provider} &bull; {item.location}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-border/60 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Target Return
                    </p>
                    <p className="font-mono tabular-nums text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                      {item.roi} ROI
                    </p>
                  </div>

                  <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                    <span>Explore</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
};

export default InvestPrivateMarket;
