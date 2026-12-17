import { useEffect, useState } from "react";
import { US_STOCK_TOKENS } from "@/config/usStockTokens";
import { fetchSunriseStocks } from "@/services/sunriseService";
import { CheckCircle2 } from "lucide-react";

const LOGOKIT_TOKEN = import.meta.env.VITE_LOGOKIT_API_KEY as string;

interface ShowcaseItem {
  symbol: string;
  name: string;
  icon?: string | null;
}

const cleanTicker = (symbol: string) =>
  symbol
    .replace(/x$/i, "")
    .replace(/on$/i, "")
    .toUpperCase();

const logoUrl = (symbol: string) =>
  `https://img.logokit.com/ticker/${cleanTicker(symbol)}?token=${LOGOKIT_TOKEN}`;

const StockLogo = ({ symbol, icon }: { symbol: string; icon?: string | null }) => {
  const [primaryError, setPrimaryError] = useState(false);
  const [fallbackError, setFallbackError] = useState(false);

  if (icon && !primaryError) {
    return (
      <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center border border-border shrink-0 overflow-hidden">
        <img
          src={icon}
          alt={symbol}
          className="w-full h-full object-cover"
          loading="lazy"
          onError={() => setPrimaryError(true)}
        />
      </div>
    );
  }

  if (LOGOKIT_TOKEN && !fallbackError) {
    return (
      <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center border border-border shrink-0 overflow-hidden">
        <img
          src={logoUrl(symbol)}
          alt={symbol}
          className="w-full h-full object-contain p-1"
          loading="lazy"
          onError={() => setFallbackError(true)}
        />
      </div>
    );
  }

  return (
    <div className="w-10 h-10 bg-muted rounded-full flex items-center justify-center border border-border shrink-0 overflow-hidden">
      <span className="font-mono font-semibold text-foreground text-xs">
        {symbol.slice(0, 2).toUpperCase()}
      </span>
    </div>
  );
};

const FALLBACK_ITEMS: ShowcaseItem[] = US_STOCK_TOKENS.slice(0, 24).map((t) => ({
  symbol: t.symbol,
  name: t.name,
  icon: null,
}));

const LandingStocksShowcase = () => {
  const [items, setItems] = useState<ShowcaseItem[]>(FALLBACK_ITEMS);

  useEffect(() => {
    let mounted = true;
    fetchSunriseStocks()
      .then((tokens) => {
        if (!mounted || tokens.length === 0) return;
        setItems(
          tokens.slice(0, 30).map((t) => ({
            symbol: t.symbol,
            name: t.displayName,
            icon: t.icon,
          })),
        );
      })
      .catch(() => {
        // Keep static fallback silently on landing page
      });
    return () => {
      mounted = false;
    };
  }, []);

  const duplicationArray = [...items, ...items, ...items];

  return (
    <section
      id="stocks"
      className="scroll-mt-20 py-20 sm:py-24 bg-background border-b border-border overflow-hidden"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 mb-12 text-center">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground mb-4">
          1:1 Tokenized US Equities
        </p>
        <h2 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight leading-[1.08] text-foreground mb-4">
          Own 190+ US stocks, directly in USD
        </h2>
        <p className="text-base text-muted-foreground max-w-2xl mx-auto leading-relaxed">
          Hold real US equities and ETFs backed 1:1 by underlying shares, bought and settled directly in dollars from your Corre account.
        </p>
      </div>

      {/* Marquee */}
      <div className="relative flex overflow-x-hidden group">
        <div className="absolute top-0 left-0 bottom-0 w-16 md:w-36 bg-gradient-to-r from-background to-transparent z-10 pointer-events-none" />
        <div className="absolute top-0 right-0 bottom-0 w-16 md:w-36 bg-gradient-to-l from-background to-transparent z-10 pointer-events-none" />

        <div className="flex animate-marquee group-hover:[animation-play-state:paused] whitespace-nowrap min-w-full">
          {duplicationArray.map((stock, i) => (
            <div
              key={`${stock.symbol}-${i}`}
              aria-hidden={i >= items.length ? true : undefined}
              className="bg-card border border-border rounded-2xl p-5 mx-2.5 flex flex-col items-start gap-4 transition-colors hover:border-primary/40 min-w-[205px] md:min-w-[235px]"
            >
              <StockLogo symbol={stock.symbol} icon={stock.icon} />
              <div className="space-y-1">
                <h3 className="font-mono tabular-nums font-semibold text-base text-foreground">
                  {stock.symbol}
                </h3>
                <p className="text-sm text-muted-foreground truncate w-full max-w-[165px] md:max-w-[190px]">
                  {stock.name}
                </p>
              </div>
              <div className="mt-auto w-full pt-3.5 flex items-center justify-between border-t border-border">
                <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3 h-3" />
                  1:1 Backed
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default LandingStocksShowcase;
