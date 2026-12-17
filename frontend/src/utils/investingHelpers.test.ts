import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  STOCK_CATEGORIES,
  clampNonNegativeNumber,
  classifyStockCategory,
  computePercentageAmount,
  filterAndSortStocks,
  getChartThemePalette,
  paginateItems,
} from "./investingHelpers.ts";

describe("clampNonNegativeNumber", () => {
  it("parses valid positive numeric strings and numbers", () => {
    assert.equal(clampNonNegativeNumber("5000"), 5000);
    assert.equal(clampNonNegativeNumber(" 42.75 "), 42.75);
    assert.equal(clampNonNegativeNumber(12.5), 12.5);
    assert.equal(clampNonNegativeNumber(0), 0);
    assert.equal(clampNonNegativeNumber(-0), 0);
  });

  it("clamps negative values to 0", () => {
    assert.equal(clampNonNegativeNumber("-5000"), 0);
    assert.equal(clampNonNegativeNumber(-12.5), 0);
  });

  it("returns 0 for empty, null, undefined, NaN, and non-finite inputs", () => {
    assert.equal(clampNonNegativeNumber(""), 0);
    assert.equal(clampNonNegativeNumber("   "), 0);
    assert.equal(clampNonNegativeNumber(null), 0);
    assert.equal(clampNonNegativeNumber(undefined), 0);
    assert.equal(clampNonNegativeNumber("NaN"), 0);
    assert.equal(clampNonNegativeNumber(Number.NaN), 0);
    assert.equal(clampNonNegativeNumber(Infinity), 0);
    assert.equal(clampNonNegativeNumber(-Infinity), 0);
    assert.equal(clampNonNegativeNumber("not-a-number"), 0);
  });
});

describe("computePercentageAmount", () => {
  it("computes fractional amounts and trims trailing decimal zeros", () => {
    assert.equal(computePercentageAmount(100, 0.25, 2), "25");
    assert.equal(computePercentageAmount(100, 0.5), "50");
    assert.equal(computePercentageAmount(20, 1, 2), "20");
    assert.equal(computePercentageAmount(200, 1, 0), "200");
    assert.equal(computePercentageAmount(100, 0.255, 2), "25.5");
  });

  it("floors rather than rounds so Max/100% never exceeds available balance", () => {
    assert.equal(computePercentageAmount(10.1234567, 1, 6), "10.123456");
    assert.equal(computePercentageAmount(1.999, 1, 2), "1.99");
  });

  it("handles IEEE-754 floating-point drift cleanly without under-flooring", () => {
    assert.equal(computePercentageAmount(1.15, 1, 2), "1.15");
    assert.equal(computePercentageAmount(100, 0.29, 2), "29");
    assert.equal(computePercentageAmount(19.99, 1, 2), "19.99");
  });

  it("returns empty string for zero, negative, nullish, or invalid inputs", () => {
    assert.equal(computePercentageAmount(0, 0.5), "");
    assert.equal(computePercentageAmount(null, 1), "");
    assert.equal(computePercentageAmount(undefined, 1), "");
    assert.equal(computePercentageAmount(-5, 0.5), "");
    assert.equal(computePercentageAmount(100, -0.2), "");
    assert.equal(computePercentageAmount(100, 0), "");
    assert.equal(computePercentageAmount(Number.NaN, 0.5), "");
    assert.equal(computePercentageAmount(100, Number.NaN), "");
  });
});

describe("getChartThemePalette", () => {
  it("returns Warm Obsidian dark palette when resolvedTheme is 'dark'", () => {
    assert.deepEqual(getChartThemePalette("dark"), {
      colorTheme: "dark",
      backgroundColor: "#14110E",
      widgetFontColor: "#F4F1ED",
      fontColor: "#9D968F",
      gridLineColor: "rgba(244, 241, 237, 0.08)",
      positiveStroke: "#4ADE80",
      negativeStroke: "#F87171",
    });
  });

  it("returns Bone White light palette for 'light' and undefined", () => {
    const expectedLight = {
      colorTheme: "light",
      backgroundColor: "#ffffff",
      widgetFontColor: "#15100E",
      fontColor: "#59504B",
      gridLineColor: "rgba(21, 16, 14, 0.06)",
      positiveStroke: "#157347",
      negativeStroke: "#C81E32",
    };

    assert.deepEqual(getChartThemePalette("light"), expectedLight);
    assert.deepEqual(getChartThemePalette(undefined), expectedLight);
  });
});

describe("STOCK_CATEGORIES", () => {
  it("defines the ordered discovery categories with labels", () => {
    assert.deepEqual(STOCK_CATEGORIES, [
      { key: "all", label: "All" },
      { key: "popular", label: "Popular" },
      { key: "etfs", label: "ETFs & Index" },
      { key: "tech", label: "Tech & AI" },
      { key: "finance", label: "Finance & Crypto" },
      { key: "consumer", label: "Consumer & EV" },
      { key: "healthcare", label: "Healthcare" },
      { key: "energy", label: "Energy & Industrial" },
    ]);
  });
});

describe("classifyStockCategory", () => {
  it("classifies ETFs first via assetClass, displayName keywords, or known tickers", () => {
    assert.equal(
      classifyStockCategory({ symbol: "CUSTOM", displayName: "Custom Basket", assetClass: "ETF" }),
      "etfs",
    );
    assert.equal(
      classifyStockCategory({ symbol: "XYZ", displayName: "Vanguard Growth Index Fund", assetClass: "Equity" }),
      "etfs",
    );
    assert.equal(
      classifyStockCategory({ symbol: "spy", displayName: "SPDR S&P 500" }),
      "etfs",
    );
    assert.equal(
      classifyStockCategory({ symbol: "IBIT", displayName: "iShares Bitcoin Trust" }),
      "etfs",
    );
    // Even if name contains Trust/ETF, ETF classification takes precedence
    assert.equal(
      classifyStockCategory({ symbol: "JPM", displayName: "JPM Trust ETF" }),
      "etfs",
    );
  });

  it("classifies sector tickers case-insensitively and handles dot/hyphen variants", () => {
    assert.equal(classifyStockCategory({ symbol: "nvda", displayName: "NVIDIA Corp" }), "tech");
    assert.equal(classifyStockCategory({ symbol: "BRK.B", displayName: "Berkshire Hathaway" }), "finance");
    assert.equal(classifyStockCategory({ symbol: "brk-b", displayName: "Berkshire Hathaway" }), "finance");
    assert.equal(classifyStockCategory({ symbol: "BRKB", displayName: "Berkshire Hathaway" }), "finance");
    assert.equal(classifyStockCategory({ symbol: "tsla", displayName: "Tesla Inc" }), "consumer");
    assert.equal(classifyStockCategory({ symbol: "LLY", displayName: "Eli Lilly" }), "healthcare");
    assert.equal(classifyStockCategory({ symbol: "xom", displayName: "Exxon Mobil" }), "energy");
    assert.equal(classifyStockCategory({ symbol: "GEV", displayName: "GE Vernova" }), "energy");
  });

  it("returns null for unrecognized equities", () => {
    assert.equal(
      classifyStockCategory({ symbol: "ZZZZ", displayName: "Unknown Corp", assetClass: "Stock" }),
      null,
    );
  });
});

describe("filterAndSortStocks", () => {
  const sampleStocks = [
    { symbol: "NVDA", displayName: "NVIDIA Corp", address: "addr-nvda", assetClass: "Stock", usdPrice: 140, marketCap: 3_400_000_000_000 },
    { symbol: "AAPL", displayName: "Apple Inc", address: "addr-aapl", assetClass: "Stock", usdPrice: 230, marketCap: 3_500_000_000_000 },
    { symbol: "SPY", displayName: "SPDR S&P 500 ETF", address: "addr-spy", assetClass: "ETF", usdPrice: 590, marketCap: 600_000_000_000 },
    { symbol: "LLY", displayName: "Eli Lilly", address: "addr-lly", assetClass: "Stock", usdPrice: 820, marketCap: 780_000_000_000 },
    { symbol: "JPM", displayName: "JPMorgan Chase", address: "addr-jpm", assetClass: "Stock", usdPrice: 240, marketCap: 680_000_000_000 },
    { symbol: "TSLA", displayName: "Tesla Inc", address: "addr-tsla", assetClass: "Stock", usdPrice: 350, marketCap: 1_100_000_000_000 },
    { symbol: "XOM", displayName: "Exxon Mobil", address: "addr-xom", assetClass: "Stock", usdPrice: 115, marketCap: 500_000_000_000 },
    { symbol: "NOPRICE", displayName: "No Price Inc", address: "addr-noprice", assetClass: "Stock", usdPrice: null, marketCap: null },
  ];

  it("filters across all stocks when query is non-empty regardless of selected category", () => {
    const bySymbol = filterAndSortStocks(sampleStocks, {
      query: "nvda",
      category: "healthcare",
      sort: "marketCap",
    });
    assert.deepEqual(bySymbol.map((s) => s.symbol), ["NVDA"]);

    const byName = filterAndSortStocks(sampleStocks, {
      query: "lilly",
      category: "tech",
      sort: "marketCap",
    });
    assert.deepEqual(byName.map((s) => s.symbol), ["LLY"]);

    const byAddress = filterAndSortStocks(sampleStocks, {
      query: "ADDR-JPM",
      category: "etfs",
      sort: "marketCap",
    });
    assert.deepEqual(byAddress.map((s) => s.symbol), ["JPM"]);
  });

  it("filters by category when query is empty", () => {
    assert.deepEqual(
      filterAndSortStocks(sampleStocks, { query: "  ", category: "etfs", sort: "marketCap" }).map((s) => s.symbol),
      ["SPY"],
    );
    assert.deepEqual(
      filterAndSortStocks(sampleStocks, { query: "", category: "tech", sort: "alpha" }).map((s) => s.symbol),
      ["AAPL", "NVDA"],
    );
    assert.deepEqual(
      filterAndSortStocks(sampleStocks, { query: "", category: "energy", sort: "marketCap" }).map((s) => s.symbol),
      ["XOM"],
    );
  });

  it("returns top 12 by marketCap for popular category and preserves order for null marketCaps", () => {
    const many = Array.from({ length: 16 }, (_, idx) => ({
      symbol: `S${String(idx).padStart(2, "0")}`,
      displayName: `Stock ${idx}`,
      address: `addr-${idx}`,
      assetClass: "Stock",
      usdPrice: 100 + idx,
      marketCap: idx < 10 ? (idx + 1) * 1_000_000 : null,
    }));

    const popular = filterAndSortStocks(many, {
      query: "",
      category: "popular",
      sort: "marketCap",
    });
    assert.equal(popular.length, 12);
    // Top 10 have non-null marketCap descending (S09..S00), then first 2 null marketCaps (S10, S11)
    assert.deepEqual(
      popular.map((s) => s.symbol),
      ["S09", "S08", "S07", "S06", "S05", "S04", "S03", "S02", "S01", "S00", "S10", "S11"],
    );
  });

  it("sorts by marketCap, priceDesc, priceAsc (nulls last), and alpha", () => {
    assert.deepEqual(
      filterAndSortStocks(sampleStocks, { query: "", category: "all", sort: "marketCap" }).map((s) => s.symbol),
      ["AAPL", "NVDA", "TSLA", "LLY", "JPM", "SPY", "XOM", "NOPRICE"],
    );
    assert.deepEqual(
      filterAndSortStocks(sampleStocks, { query: "", category: "all", sort: "priceDesc" }).map((s) => s.symbol),
      ["LLY", "SPY", "TSLA", "JPM", "AAPL", "NVDA", "XOM", "NOPRICE"],
    );
    assert.deepEqual(
      filterAndSortStocks(sampleStocks, { query: "", category: "all", sort: "priceAsc" }).map((s) => s.symbol),
      ["XOM", "NVDA", "AAPL", "JPM", "TSLA", "SPY", "LLY", "NOPRICE"],
    );
    assert.deepEqual(
      filterAndSortStocks(sampleStocks, { query: "", category: "all", sort: "alpha" }).map((s) => s.symbol),
      ["AAPL", "JPM", "LLY", "NOPRICE", "NVDA", "SPY", "TSLA", "XOM"],
    );
  });
});

describe("paginateItems", () => {
  const items = ["a", "b", "c", "d", "e"];

  it("slices items and computes 1-based startIndex and endIndex", () => {
    assert.deepEqual(paginateItems(items, 1, 2), {
      items: ["a", "b"],
      page: 1,
      totalPages: 3,
      startIndex: 1,
      endIndex: 2,
      totalItems: 5,
    });
    assert.deepEqual(paginateItems(items, 3, 2), {
      items: ["e"],
      page: 3,
      totalPages: 3,
      startIndex: 5,
      endIndex: 5,
      totalItems: 5,
    });
  });

  it("clamps out-of-range page numbers safely", () => {
    assert.deepEqual(paginateItems(items, 0, 2).page, 1);
    assert.deepEqual(paginateItems(items, -5, 2).page, 1);
    assert.deepEqual(paginateItems(items, 99, 2), {
      items: ["e"],
      page: 3,
      totalPages: 3,
      startIndex: 5,
      endIndex: 5,
      totalItems: 5,
    });
  });

  it("handles empty arrays with 0 start/end indices and 1 totalPages", () => {
    assert.deepEqual(paginateItems([], 2, 12), {
      items: [],
      page: 1,
      totalPages: 1,
      startIndex: 0,
      endIndex: 0,
      totalItems: 0,
    });
  });
});
