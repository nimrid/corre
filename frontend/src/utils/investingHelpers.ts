export interface ChartThemePalette {
  colorTheme: "light" | "dark";
  backgroundColor: string;
  widgetFontColor: string;
  fontColor: string;
  gridLineColor: string;
  positiveStroke: string;
  negativeStroke: string;
}

/**
 * Parses a raw numeric or string input and clamps invalid or negative values to 0.
 */
export function clampNonNegativeNumber(
  raw: string | number | null | undefined,
): number {
  if (raw === null || raw === undefined) {
    return 0;
  }

  let parsed: number;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      return 0;
    }
    parsed = Number(trimmed);
  } else if (typeof raw === "number") {
    parsed = raw;
  } else {
    return 0;
  }

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }

  return parsed;
}

/**
 * Computes a floored percentage string of an available balance so Max/100% never
 * rounds above the user's actual balance, while compensating for IEEE-754 drift.
 */
export function computePercentageAmount(
  available: number | null | undefined,
  fraction: number,
  maxDecimals = 6,
): string {
  if (
    typeof available !== "number" ||
    !Number.isFinite(available) ||
    available <= 0 ||
    typeof fraction !== "number" ||
    !Number.isFinite(fraction) ||
    fraction <= 0
  ) {
    return "";
  }

  const decimals = Number.isFinite(maxDecimals)
    ? Math.max(0, Math.min(18, Math.floor(maxDecimals)))
    : 6;
  const factor = 10 ** decimals;
  const scaled = available * fraction * factor;

  // Compensate for binary floating-point drift (e.g. 1.15 * 100 === 114.99999999999999)
  // while guaranteeing a fractional chip <= 100% never exceeds `available`.
  let floored = Math.floor(scaled + Math.max(1e-12, scaled * 1e-12)) / factor;
  if (fraction <= 1 && floored > available) {
    floored = Math.floor(scaled) / factor;
  }

  if (!Number.isFinite(floored) || floored <= 0) {
    return "";
  }

  if (decimals === 0) {
    return String(floored);
  }

  return floored.toFixed(decimals).replace(/\.?0+$/, "");
}

const DARK_CHART_PALETTE: ChartThemePalette = {
  colorTheme: "dark",
  backgroundColor: "#14110E",
  widgetFontColor: "#F4F1ED",
  fontColor: "#9D968F",
  gridLineColor: "rgba(244, 241, 237, 0.08)",
  positiveStroke: "#4ADE80",
  negativeStroke: "#F87171",
};

const LIGHT_CHART_PALETTE: ChartThemePalette = {
  colorTheme: "light",
  backgroundColor: "#ffffff",
  widgetFontColor: "#15100E",
  fontColor: "#59504B",
  gridLineColor: "rgba(21, 16, 14, 0.06)",
  positiveStroke: "#157347",
  negativeStroke: "#C81E32",
};

/**
 * Returns Bone White (light) or Warm Obsidian (dark) palette tokens for charts.
 */
export function getChartThemePalette(
  resolvedTheme: string | undefined,
): ChartThemePalette {
  return resolvedTheme === "dark"
    ? { ...DARK_CHART_PALETTE }
    : { ...LIGHT_CHART_PALETTE };
}

export type StockCategoryKey =
  | "all"
  | "popular"
  | "etfs"
  | "tech"
  | "finance"
  | "consumer"
  | "healthcare"
  | "energy";

export type StockSortKey = "marketCap" | "priceDesc" | "priceAsc" | "alpha";

export type SectorStockCategoryKey = Exclude<StockCategoryKey, "all" | "popular">;

export const STOCK_CATEGORIES: { key: StockCategoryKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "popular", label: "Popular" },
  { key: "etfs", label: "ETFs & Index" },
  { key: "tech", label: "Tech & AI" },
  { key: "finance", label: "Finance & Crypto" },
  { key: "consumer", label: "Consumer & EV" },
  { key: "healthcare", label: "Healthcare" },
  { key: "energy", label: "Energy & Industrial" },
];

const ETF_DISPLAY_NAME_RE = /\b(etf|index|trust|fund)\b/i;

const ETF_TICKERS = new Set([
  "SPY", "QQQ", "QQQM", "VOO", "VTI", "IVV", "DIA", "IWM", "GLD", "SLV",
  "TLT", "BND", "SCHD", "VUG", "VTV", "ARKK", "XLK", "XLF", "XLE", "XLV",
  "SOXX", "SMH", "TQQQ", "SQQQ", "IBIT", "FBTC", "ETHA", "USO", "SGOV", "SHY",
  "IEF", "HYG", "LQD", "EEM", "EFA", "VNQ", "XLI", "XLP", "XLY", "XLU",
  "XLC", "XLB", "XLRE",
]);

const SECTOR_TICKER_GROUPS: Array<{
  category: Exclude<SectorStockCategoryKey, "etfs">;
  tickers: Set<string>;
}> = [
  {
    category: "tech",
    tickers: new Set([
      "NVDA", "AAPL", "MSFT", "GOOGL", "GOOG", "META", "AMZN", "AMD", "AVGO", "TSM",
      "ORCL", "CRM", "ADBE", "PLTR", "INTC", "QCOM", "ARM", "MU", "ASML", "NOW",
      "SNOW", "PANW", "CRWD", "IBM", "CSCO", "TXN", "AMAT", "LRCX", "KLAC", "APP",
      "NET", "DDOG", "MDB", "SHOP", "UBER", "NFLX", "SPOT", "DELL", "SMCI", "MRVL",
      "ANET", "SNPS", "CDNS", "INTU", "WDAY", "TEAM", "ZS", "FTNT", "DOCU", "TWLO",
      "RBLX", "U", "PINS", "SNAP", "BABA", "JD", "PDD", "BIDU", "SE", "MELI",
    ]),
  },
  {
    category: "finance",
    tickers: new Set([
      "JPM", "V", "MA", "BAC", "WFC", "GS", "MS", "BLK", "BRK.B", "BRK.A",
      "BRKB", "AXP", "C", "SCHW", "PYPL", "SQ", "XYZ", "COIN", "MSTR", "HOOD",
      "SOFI", "NU", "AFRM", "CRCL", "MARA", "RIOT", "CLSK", "BMNR", "SPGI", "ICE",
      "CME", "CB", "PGR", "MMC", "AON", "USB", "PNC", "TFC", "COF", "BK",
      "KKR", "BX", "APO", "IBKR", "UPST",
    ]),
  },
  {
    category: "consumer",
    tickers: new Set([
      "TSLA", "WMT", "COST", "HD", "MCD", "NKE", "SBUX", "DIS", "KO", "PEP",
      "PG", "PM", "MO", "TGT", "LOW", "BKNG", "ABNB", "CMG", "LULU", "RIVN",
      "LCID", "F", "GM", "RACE", "TJX", "ROST", "MAR", "HLT", "RCL", "CCL",
      "DAL", "UAL", "AAL", "LUV", "DASH", "LYFT", "ETSY", "EBAY", "W", "CHWY",
      "CVNA", "CAVA", "DECK", "ONON", "BIRK", "EL", "CL", "KMB", "MDLZ", "GIS",
      "KHC", "HSY", "STZ", "BUD",
    ]),
  },
  {
    category: "healthcare",
    tickers: new Set([
      "LLY", "UNH", "JNJ", "ABBV", "MRK", "PFE", "TMO", "ABT", "DHR", "AMGN",
      "GILD", "ISRG", "VRTX", "BMY", "CVS", "HIMS", "NVO", "OSCR", "REGN", "ZTS",
      "CI", "ELV", "HUM", "CNC", "MCK", "COR", "CAH", "SYK", "BSX", "MDT",
      "EW", "DXCM", "IDXX", "IQV", "A", "BIIB", "MRNA", "BNTX", "ALNY", "CRSP",
      "TDOC",
    ]),
  },
  {
    category: "energy",
    tickers: new Set([
      "XOM", "CVX", "COP", "SLB", "EOG", "OXY", "MPC", "PSX", "VLO", "KMI",
      "WMB", "HAL", "BKR", "DVN", "FANG", "GE", "GEV", "CAT", "BA", "LMT",
      "RTX", "NOC", "GD", "HON", "UNP", "UPS", "FDX", "DE", "MMM", "ETN",
      "EMR", "ITW", "PH", "WM", "RSG", "NEE", "SO", "DUK", "CEG", "VST",
      "AEP", "EXC", "OKLO", "SMR", "RKLB", "ASTS", "JOBY", "ACHR", "FCX", "NEM",
      "LIN", "APD", "SHW", "NUE", "CLF", "CCJ",
    ]),
  },
];

function getSymbolCandidates(symbol: string): string[] {
  const upper = symbol.trim().toUpperCase();
  if (!upper) return [];
  const candidates = new Set<string>([
    upper,
    upper.replace(/-/g, "."),
    upper.replace(/[.-]/g, ""),
  ]);
  return Array.from(candidates);
}

function matchesTickerSet(candidates: string[], set: Set<string>): boolean {
  return candidates.some((candidate) => set.has(candidate));
}

/**
 * Classifies a US stock or ETF into a curated discovery sector, or null if uncategorized.
 */
export function classifyStockCategory(stock: {
  symbol: string;
  displayName: string;
  assetClass?: string | null;
}): SectorStockCategoryKey | null {
  const candidates = getSymbolCandidates(stock.symbol);

  if (
    stock.assetClass?.toLowerCase().includes("etf") ||
    ETF_DISPLAY_NAME_RE.test(stock.displayName) ||
    matchesTickerSet(candidates, ETF_TICKERS)
  ) {
    return "etfs";
  }

  for (const group of SECTOR_TICKER_GROUPS) {
    if (matchesTickerSet(candidates, group.tickers)) {
      return group.category;
    }
  }

  return null;
}

export interface DiscoverableStock {
  symbol: string;
  displayName: string;
  address: string;
  assetClass?: string | null;
  usdPrice: number | null;
  marketCap: number | null;
}

function hasFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function selectPopularStocks<T extends DiscoverableStock>(stocks: readonly T[]): T[] {
  return stocks
    .map((stock, index) => ({ stock, index }))
    .sort((a, b) => {
      const aHasCap = hasFiniteNumber(a.stock.marketCap);
      const bHasCap = hasFiniteNumber(b.stock.marketCap);
      if (aHasCap && bHasCap) {
        if (b.stock.marketCap! !== a.stock.marketCap!) {
          return b.stock.marketCap! - a.stock.marketCap!;
        }
        return a.index - b.index;
      }
      if (aHasCap !== bHasCap) {
        return aHasCap ? -1 : 1;
      }
      return a.index - b.index;
    })
    .slice(0, 12)
    .map((entry) => entry.stock);
}

function compareNullableDesc(
  aVal: number | null,
  bVal: number | null,
  aSymbol: string,
  bSymbol: string,
): number {
  const aNum = hasFiniteNumber(aVal) ? aVal : -1;
  const bNum = hasFiniteNumber(bVal) ? bVal : -1;
  if (bNum !== aNum) {
    return bNum - aNum;
  }
  return aSymbol.localeCompare(bSymbol);
}

/**
 * Filters stocks by search query (across all stocks) or category, then sorts by the selected key.
 */
export function filterAndSortStocks<T extends DiscoverableStock>(
  stocks: readonly T[],
  opts: { query: string; category: StockCategoryKey; sort: StockSortKey },
): T[] {
  const q = opts.query.trim().toLowerCase();

  let filtered: T[];
  if (q) {
    filtered = stocks.filter(
      (stock) =>
        stock.symbol.toLowerCase().includes(q) ||
        stock.displayName.toLowerCase().includes(q) ||
        stock.address.toLowerCase() === q,
    );
  } else if (opts.category === "all") {
    filtered = [...stocks];
  } else if (opts.category === "popular") {
    filtered = selectPopularStocks(stocks);
  } else {
    filtered = stocks.filter((stock) => classifyStockCategory(stock) === opts.category);
  }

  return [...filtered].sort((a, b) => {
    switch (opts.sort) {
      case "marketCap":
        return compareNullableDesc(a.marketCap, b.marketCap, a.symbol, b.symbol);
      case "priceDesc":
        return compareNullableDesc(a.usdPrice, b.usdPrice, a.symbol, b.symbol);
      case "priceAsc": {
        const aPrice = hasFiniteNumber(a.usdPrice) ? a.usdPrice : Infinity;
        const bPrice = hasFiniteNumber(b.usdPrice) ? b.usdPrice : Infinity;
        if (aPrice !== bPrice) {
          return aPrice - bPrice;
        }
        return a.symbol.localeCompare(b.symbol);
      }
      case "alpha":
        return a.symbol.localeCompare(b.symbol);
    }
  });
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  totalItems: number;
}

/**
 * Returns a clamped 1-based page slice and range metadata for an item list.
 */
export function paginateItems<T>(
  items: readonly T[],
  page: number,
  pageSize: number,
): PaginatedResult<T> {
  const safePageSize =
    Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 1;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const safePage = Number.isFinite(page)
    ? Math.min(totalPages, Math.max(1, Math.floor(page)))
    : 1;

  if (totalItems === 0) {
    return {
      items: [],
      page: 1,
      totalPages: 1,
      startIndex: 0,
      endIndex: 0,
      totalItems: 0,
    };
  }

  const offset = (safePage - 1) * safePageSize;
  const sliced = items.slice(offset, offset + safePageSize);
  return {
    items: sliced,
    page: safePage,
    totalPages,
    startIndex: offset + 1,
    endIndex: offset + sliced.length,
    totalItems,
  };
}
