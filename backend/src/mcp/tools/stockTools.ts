import type { MCPTool, MCPContext } from "../types.js";
import { authRequiredResult } from "../auth.js";
import { US_STOCK_TOKENS, getStockDecimals } from "../../config/usStockTokens.js";
import {
  listSunriseStocks,
  getSunriseQuote,
  USDC_MINT,
  type EnrichedSunriseToken,
} from "../../services/sunriseService.js";
import {
  lookupUserWallet,
  storePendingTransaction,
  validateInChatAmount,
  generateTransactionId,
} from "../../services/privyWalletService.js";

const JUP_TIMEOUT_MS = 10_000;

const TECH_SYMBOLS = new Set([
  "AAPL", "MSFT", "NVDA", "GOOGL", "GOOG", "AMZN", "META", "TSLA", "AVGO",
  "ORCL", "AMD", "CRM", "ADBE", "NFLX", "INTC", "QCOM", "CSCO", "IBM", "NOW",
  "PLTR", "SNOW", "SHOP", "UBER", "ARM", "MU", "AMAT", "LRCX", "KLAC", "TXN",
  "PANW", "CRWD", "SNDK", "SKHY", "TTWO", "BOT",
]);

const POPULAR_SYMBOLS = new Set([
  "TSLA", "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "COIN", "HOOD",
  "SPY", "QQQ", "NFLX", "AMD", "PLTR", "MSTR",
]);

const ETF_TICKERS = new Set([
  "SPY", "QQQ", "VOO", "IVV", "VTI", "IWM", "DIA", "XLK", "XLF", "XLE",
  "XLV", "ARKK", "SOXX", "SMH", "GLD", "SLV", "TLT", "SHY", "DRAM",
]);

const ETF_DISPLAY_NAME_RE = /\b(etf|index\s*fund|trust|spdr|ishares|vanguard|invesco|proshares|vaneck|wisdomtree|schwab)\b/i;

function getJupiterHeaders(): Record<string, string> {
  const jupApiKey = (
    process.env.JUP_API_KEY ||
    process.env.VITE_JUP_API_KEY ||
    process.env.JUPITER_API_KEY ||
    ""
  ).trim();
  return jupApiKey ? { "x-api-key": jupApiKey } : {};
}

async function fetchLegacyJupiterQuote(
  inputMint: string,
  outputMint: string,
  rawAmount: number
): Promise<any | null> {
  const headers = getJupiterHeaders();
  const v6Url = `https://quote-api.jup.ag/v6/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${rawAmount}&slippageBps=100`;

  let res = await fetch(v6Url, { headers, signal: AbortSignal.timeout(JUP_TIMEOUT_MS) }).catch(() => null);
  if (!res || !res.ok) {
    const v2Url = `https://api.jup.ag/swap/v2/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${rawAmount}`;
    res = await fetch(v2Url, { headers, signal: AbortSignal.timeout(JUP_TIMEOUT_MS) }).catch(() => null);
  }
  if (!res || !res.ok) return null;
  const data = await res.json().catch(() => null);
  return data && data.outAmount ? data : null;
}

function stripTickerVariant(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  // Preserve lowercase x/on suffix stripping (e.g. "MSFTx", "INTCon", "Ax")
  if (/(?:x|on)$/.test(trimmed)) {
    return trimmed.slice(0, trimmed.endsWith("on") ? -2 : -1).toUpperCase();
  }
  const upper = trimmed.toUpperCase();
  const stripped = upper.replace(/(?:X|ON)$/, "");
  return stripped.length >= 2 ? stripped : upper;
}

function sortByMarketCapDesc(stocks: EnrichedSunriseToken[]): EnrichedSunriseToken[] {
  return [...stocks].sort((a, b) => {
    const aCap = typeof a.marketCap === "number" && Number.isFinite(a.marketCap) ? a.marketCap : null;
    const bCap = typeof b.marketCap === "number" && Number.isFinite(b.marketCap) ? b.marketCap : null;
    if (aCap !== null && bCap !== null) {
      if (bCap !== aCap) return bCap - aCap;
    } else if (aCap !== null || bCap !== null) {
      return aCap !== null ? -1 : 1;
    }
    if ((a.usdPrice != null) !== (b.usdPrice != null)) {
      return a.usdPrice != null ? -1 : 1;
    }
    return a.symbol.localeCompare(b.symbol);
  });
}

function isSunriseEtf(stock: EnrichedSunriseToken): boolean {
  return (
    stock.assetClass.toLowerCase().includes("etf") ||
    ETF_DISPLAY_NAME_RE.test(stock.displayName) ||
    ETF_TICKERS.has(stock.symbol.toUpperCase())
  );
}

/**
 * Resolves a stock token from the live Sunrise Equities catalog by mint or symbol/query.
 * Never falls back to an arbitrary default stock when not found.
 */
export async function resolveSunriseStock(
  symbolOrQuery?: string,
  mint?: string
): Promise<EnrichedSunriseToken | null> {
  const stocks = await listSunriseStocks();
  const cleanMint = typeof mint === "string" ? mint.trim() : "";

  if (cleanMint) {
    return stocks.find((t) => t.address === cleanMint) ?? null;
  }

  const cleanQuery = typeof symbolOrQuery === "string" ? symbolOrQuery.trim() : "";
  if (!cleanQuery) return null;

  const upper = cleanQuery.toUpperCase();
  const stripped = stripTickerVariant(cleanQuery);

  // 1. Exact symbol match
  const exact = stocks.find((t) => t.symbol.toUpperCase() === upper);
  if (exact) return exact;

  // 2. Stripped-ticker match (handles xStock/Ondo variants like TSLAx, MSFTx, INTCon)
  if (stripped) {
    const strippedExact = stocks.find((t) => t.symbol.toUpperCase() === stripped);
    if (strippedExact) return strippedExact;

    const strippedBoth = stocks.find((t) => stripTickerVariant(t.symbol) === stripped);
    if (strippedBoth) return strippedBoth;
  }

  // 3. displayName exact / prefix / contains match
  const nameExact = stocks.find((t) => t.displayName.toUpperCase() === upper);
  if (nameExact) return nameExact;

  if (upper.length >= 2) {
    const namePrefix = stocks.find((t) => t.displayName.toUpperCase().startsWith(upper));
    if (namePrefix) return namePrefix;
  }

  if (upper.length >= 3) {
    const nameContains = stocks.find((t) => t.displayName.toUpperCase().includes(upper));
    if (nameContains) return nameContains;
  }

  return null;
}

async function buildStockListResult(args: Record<string, any>) {
  const query = ((args?.query || args?.symbol || "") as string).trim().toLowerCase();
  const rawLimit = Number(args?.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 25) : 20;

  let stocks: EnrichedSunriseToken[];
  try {
    stocks = await listSunriseStocks();
  } catch (err: any) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Failed to fetch live Sunrise equities catalog: ${err?.message || "Unknown error"}`,
        },
      ],
    };
  }

  const filtered = query
    ? stocks.filter(
        (t) =>
          t.symbol.toLowerCase().includes(query) ||
          t.displayName.toLowerCase().includes(query) ||
          t.assetClass.toLowerCase().includes(query)
      )
    : stocks;

  const sorted = sortByMarketCapDesc(filtered);
  const capped = sorted.slice(0, limit).map((t) => ({
    symbol: t.symbol,
    name: t.displayName,
    mint: t.address,
    decimals: t.decimals,
    usdPrice: t.usdPrice,
    marketCap: t.marketCap,
    assetClass: t.assetClass,
  }));

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            status: "success",
            provider: "sunrise",
            searchQuery: query || "all",
            totalMatches: sorted.length,
            totalStocks: capped.length,
            availableStocks: capped,
            note: "You can buy fractional shares of any of these 190+ US stocks and ETFs via Sunrise Equities starting from $5 on Corre.",
          },
          null,
          2
        ),
      },
    ],
  };
}

export const stockTools: MCPTool[] = [
  {
    definition: {
      name: "list_available_stocks",
      description: "Search, lookup, browse, or list all 190+ available US stocks & ETFs supported on Corre via Sunrise Equities (TSLA, AAPL, NVDA, GOOGL, AMZN, META, COIN, HOOD, SPY, QQQ...)",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional search query, ticker, company name, or asset class (e.g. Tesla, Apple, NVDA, ETF)" },
          limit: { type: "number", description: "Maximum number of stocks to return (default: 20, max: 25)" },
        },
        required: [],
      },
    },
    handler: async (args: Record<string, any>, _context: MCPContext) => {
      return buildStockListResult(args);
    },
  },
  {
    definition: {
      name: "search_tokenized_stocks",
      description: "Search, lookup, and query available US stocks & ETFs, ticker symbols, market caps, and prices on Corre via Sunrise Equities (e.g. Apple, Tesla, Nvidia, ETF, etc.)",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query, ticker symbol, or asset class (e.g. Tesla, AAPL, Nvidia, ETF)" },
          limit: { type: "number", description: "Maximum number of stocks to return (default: 20, max: 25)" },
        },
        required: [],
      },
    },
    handler: async (args: Record<string, any>, _context: MCPContext) => {
      return buildStockListResult(args);
    },
  },
  {
    definition: {
      name: "get_stock_quote",
      description: "Get real-time Sunrise Equities price quote for US stocks & ETFs by ticker symbol (e.g. AAPL, TSLA, NVDA, SPY) or Solana mint address",
      inputSchema: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Stock ticker symbol e.g., TSLA, AAPL, NVDA, GOOGL" },
          stockMint: { type: "string", description: "Solana mint address (optional if symbol provided)" },
          usdcAmount: { type: "number", description: "USDC amount to spend (optional, defaults to $100 for price estimate)" },
        },
        required: [],
      },
    },
    handler: async (args: Record<string, any>, _context: MCPContext) => {
      let usdcAmount = 100;
      if (args?.usdcAmount !== undefined && args?.usdcAmount !== null) {
        const parsed = Number(args.usdcAmount);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          return {
            isError: true,
            content: [{ type: "text", text: "Invalid USDC amount. Please provide a positive number." }],
          };
        }
        usdcAmount = parsed;
      }

      const symbolQuery = typeof args?.symbol === "string" ? args.symbol.trim() : "";
      const mintQuery = typeof args?.stockMint === "string" ? args.stockMint.trim() : "";
      if (!symbolQuery && !mintQuery) {
        return {
          isError: true,
          content: [{ type: "text", text: "Please provide a stock symbol (e.g. TSLA, AAPL) or a valid stockMint." }],
        };
      }

      let stock: EnrichedSunriseToken | null;
      try {
        stock = await resolveSunriseStock(symbolQuery, mintQuery);
      } catch (err: any) {
        return {
          isError: true,
          content: [{ type: "text", text: `Failed to look up stock on Sunrise: ${err?.message || "Unknown error"}` }],
        };
      }

      if (!stock) {
        return {
          isError: true,
          content: [{ type: "text", text: `Stock '${mintQuery || symbolQuery}' not found on Sunrise Equities.` }],
        };
      }

      const rawUsdc = String(Math.round(usdcAmount * 1_000_000));
      let quoteResp: Awaited<ReturnType<typeof getSunriseQuote>> | null = null;
      let quoteErrorMsg: string | null = null;

      try {
        quoteResp = await getSunriseQuote({
          fromToken: USDC_MINT,
          toToken: stock.address,
          fromAmount: rawUsdc,
        });
      } catch (err: any) {
        quoteErrorMsg = err?.message || "Sunrise quote unavailable";
      }

      const liveQuote = quoteResp?.quote ?? null;
      if (liveQuote && liveQuote.toAmount) {
        const sharesRaw = Number(liveQuote.toAmount) / 10 ** stock.decimals;
        const estimatedShares = Number.isFinite(sharesRaw) && sharesRaw > 0 ? Number(sharesRaw.toFixed(6)) : null;
        const pricePerShareUsd =
          estimatedShares && estimatedShares > 0
            ? Number((usdcAmount / estimatedShares).toFixed(4))
            : stock.usdPrice;

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  provider: "sunrise",
                  stockName: stock.displayName,
                  symbol: stock.symbol,
                  mint: stock.address,
                  decimals: stock.decimals,
                  assetClass: stock.assetClass,
                  usdcInput: usdcAmount,
                  inputMint: liveQuote.fromToken || USDC_MINT,
                  outputMint: liveQuote.toToken || stock.address,
                  inAmount: liveQuote.fromAmount || rawUsdc,
                  outAmount: String(liveQuote.toAmount),
                  estimatedShares,
                  pricePerShareUsd,
                  quoteId: liveQuote.quoteId,
                  routeName: liveQuote.routeName,
                  expiresAt: liveQuote.expiresAt ?? null,
                  marketOpen: true,
                  quoteAvailable: true,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      if (stock.usdPrice != null && Number.isFinite(stock.usdPrice) && stock.usdPrice > 0) {
        const estimatedShares = Number((usdcAmount / stock.usdPrice).toFixed(6));
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  provider: "sunrise",
                  stockName: stock.displayName,
                  symbol: stock.symbol,
                  mint: stock.address,
                  decimals: stock.decimals,
                  assetClass: stock.assetClass,
                  usdcInput: usdcAmount,
                  estimatedShares,
                  pricePerShareUsd: stock.usdPrice,
                  priceSource: stock.priceSource,
                  marketCap: stock.marketCap,
                  marketOpen: false,
                  quoteAvailable: false,
                  unavailableRoutes: quoteResp?.unavailableRoutes ?? [],
                  note: quoteErrorMsg
                    ? `Live Sunrise quote is currently unavailable (${quoteErrorMsg}). Showing latest reference price estimate.`
                    : "Live Sunrise RFQ quote is currently unavailable (US market may be closed). Showing latest reference price estimate.",
                },
                null,
                2
              ),
            },
          ],
        };
      }

      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `Unable to fetch live quote or reference price for ${stock.symbol}. ${quoteErrorMsg || "US equity markets may be closed."}`,
          },
        ],
      };
    },
  },
  {
    definition: {
      name: "prepare_buy_stock",
      description: "Prepare a buy order for a Sunrise US stock or ETF (TSLA, AAPL, NVDA, SPY...) and generate checkout link",
      inputSchema: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Stock Ticker e.g., AAPL, TSLA, NVDA, AMZN" },
          stockMint: { type: "string", description: "Solana asset mint address (optional if symbol provided)" },
          usdcAmount: { type: "number", description: "USDC purchase amount" },
        },
        required: ["usdcAmount"],
      },
      _meta: { ui: { resourceUri: "ui://corre/transaction" }, securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (args: Record<string, any>, context: MCPContext) => {
      const { verifiedUser, getAppBaseUrl } = context;
      const { symbol, stockMint: mintInput, usdcAmount } = args as any;
      if (typeof usdcAmount !== "number" || !isFinite(usdcAmount) || usdcAmount <= 0) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid USDC amount. Please provide a positive number." }],
        };
      }

      if (!verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to authorize this purchase.");
      }

      const symbolQuery = typeof symbol === "string" ? symbol.trim() : "";
      const mintQuery = typeof mintInput === "string" ? mintInput.trim() : "";
      if (!symbolQuery && !mintQuery) {
        return {
          isError: true,
          content: [{ type: "text", text: "Please provide a stock symbol (e.g. TSLA, AAPL) or a valid stockMint." }],
        };
      }

      let stock: EnrichedSunriseToken | null;
      try {
        stock = await resolveSunriseStock(symbolQuery, mintQuery);
      } catch (err: any) {
        return {
          isError: true,
          content: [{ type: "text", text: `Failed to resolve stock on Sunrise: ${err?.message || "Unknown error"}` }],
        };
      }

      if (!stock) {
        return {
          isError: true,
          content: [{ type: "text", text: `Stock '${mintQuery || symbolQuery}' not found on Sunrise Equities.` }],
        };
      }

      const stockMint = stock.address;
      const stockSymbol = stock.symbol;
      const stockName = stock.displayName;
      const deepLink = `${getAppBaseUrl()}/invest/us-stocks/${stockMint}?amount=${usdcAmount}&action=buy`;

      let canExecuteInChat = false;
      let transactionId: string | undefined;
      const amountCheck = validateInChatAmount(usdcAmount);

      if (amountCheck.valid && verifiedUser) {
        const wallet = await lookupUserWallet(verifiedUser.privyUserId);
        if (wallet && wallet.walletAddress) {
          transactionId = generateTransactionId();
          canExecuteInChat = Boolean(wallet.walletId && wallet.walletId.length > 5);
          await storePendingTransaction({
            id: transactionId,
            type: "stock_buy",
            privyUserId: verifiedUser.privyUserId,
            walletAddress: wallet.walletAddress,
            walletId: wallet.walletId,
            usdcAmount,
            stockSymbol,
            stockName,
            stockMint,
            stockDecimals: stock.decimals,
            provider: "sunrise",
            createdAt: Date.now(),
            executed: false,
          });
        }
      }

      const resObj = {
        status: "buy_order_prepared",
        provider: "sunrise",
        user: verifiedUser.email || "Authenticated User",
        stockName,
        stockSymbol,
        stockMint,
        stockDecimals: stock.decimals,
        usdcAmount,
        checkoutUrl: deepLink,
        canExecuteInChat,
        transactionId,
        instructions: canExecuteInChat
          ? `ACTION REQUIRED BY ASSISTANT: An interactive transaction confirmation widget has been rendered directly in the chat window. DO NOT redirect the user to an external link. Instruct the user to click the "Confirm Transaction" button inside the chat widget to authorize and buy $${usdcAmount} of ${stockSymbol}.`
          : `To complete your purchase of $${usdcAmount} of ${stockSymbol}, click here: ${deepLink}`,
      };

      return {
        content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
        structuredContent: resObj,
        _meta: { ui: { resourceUri: "ui://corre/transaction" } },
      };
    },
  },
  {
    definition: {
      name: "prepare_sell_stock",
      description: "Prepare a sell order for US stock or ETF shares back to USDC",
      inputSchema: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Stock Ticker e.g., AAPL, TSLA, NVDA" },
          stockMint: { type: "string", description: "Solana asset mint address (optional if symbol provided)" },
          sharesAmount: { type: "number", description: "Number of shares to sell" },
        },
        required: ["sharesAmount"],
      },
      _meta: { ui: { resourceUri: "ui://corre/transaction" }, securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (args: Record<string, any>, context: MCPContext) => {
      const { verifiedUser, getAppBaseUrl } = context;
      const { symbol, stockMint: mintInput, sharesAmount } = args as any;
      if (typeof sharesAmount !== "number" || !isFinite(sharesAmount) || sharesAmount <= 0) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid shares amount. Please provide a positive number." }],
        };
      }

      if (!verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to authorize this sale.");
      }

      const symbolQuery = typeof symbol === "string" ? symbol.trim() : "";
      const mintQuery = typeof mintInput === "string" ? mintInput.trim() : "";
      if (!symbolQuery && !mintQuery) {
        return {
          isError: true,
          content: [{ type: "text", text: "Please provide a stock symbol (e.g. TSLA, AAPL) or a valid stockMint." }],
        };
      }

      let sunriseStock: EnrichedSunriseToken | null = null;
      try {
        sunriseStock = await resolveSunriseStock(symbolQuery, mintQuery);
      } catch (err: any) {
        return {
          isError: true,
          content: [{ type: "text", text: `Failed to resolve stock on Sunrise: ${err?.message || "Unknown error"}` }],
        };
      }

      // Fall back to US_STOCK_TOKENS ONLY when selling a legacy non-Sunrise xStock mint
      const legacyStock =
        !sunriseStock && mintQuery
          ? US_STOCK_TOKENS.find((t) => t.mint === mintQuery)
          : undefined;

      if (!sunriseStock && !legacyStock) {
        return {
          isError: true,
          content: [{ type: "text", text: `Stock '${mintQuery || symbolQuery}' not found.` }],
        };
      }

      const isSunrise = Boolean(sunriseStock);
      const stockMint = sunriseStock ? sunriseStock.address : legacyStock!.mint;
      const stockSymbol = sunriseStock ? sunriseStock.symbol : legacyStock!.symbol;
      const stockName = sunriseStock ? sunriseStock.displayName : legacyStock!.name;
      const stockDecimals = sunriseStock ? sunriseStock.decimals : getStockDecimals(stockMint);

      const deepLink = `${getAppBaseUrl()}/invest/us-stocks/${stockMint}?shares=${sharesAmount}&action=sell`;

      // Estimate USD notional value to enforce the in-chat signing cap
      let estimatedUsdc: number | null = null;
      if (isSunrise && sunriseStock) {
        if (sunriseStock.usdPrice != null && Number.isFinite(sunriseStock.usdPrice) && sunriseStock.usdPrice > 0) {
          estimatedUsdc = sharesAmount * sunriseStock.usdPrice;
        } else {
          const rawShares = Math.round(sharesAmount * 10 ** stockDecimals);
          if (rawShares > 0) {
            const quoteResp = await getSunriseQuote({
              fromToken: stockMint,
              toToken: USDC_MINT,
              fromAmount: String(rawShares),
            }).catch(() => null);
            const toAmt = quoteResp?.quote?.toAmount ? Number(quoteResp.quote.toAmount) : NaN;
            if (Number.isFinite(toAmt) && toAmt > 0) {
              estimatedUsdc = toAmt / 1_000_000;
            }
          }
        }
      } else {
        const rawShares = Math.round(sharesAmount * 10 ** stockDecimals);
        const quote = rawShares > 0 ? await fetchLegacyJupiterQuote(stockMint, USDC_MINT, rawShares) : null;
        estimatedUsdc = quote?.outAmount ? Number(quote.outAmount) / 1_000_000 : null;
      }

      const amountCheck =
        estimatedUsdc !== null && Number.isFinite(estimatedUsdc) && estimatedUsdc > 0
          ? validateInChatAmount(estimatedUsdc)
          : { valid: false, reason: "Unable to verify USD notional value for in-chat signing." };

      let canExecuteInChat = false;
      let transactionId: string | undefined;

      if (amountCheck.valid && verifiedUser) {
        const wallet = await lookupUserWallet(verifiedUser.privyUserId);
        if (wallet && wallet.walletAddress) {
          transactionId = generateTransactionId();
          canExecuteInChat = Boolean(wallet.walletId && wallet.walletId.length > 5);
          await storePendingTransaction({
            id: transactionId,
            type: "stock_sell",
            privyUserId: verifiedUser.privyUserId,
            walletAddress: wallet.walletAddress,
            walletId: wallet.walletId,
            usdcAmount: Number(estimatedUsdc!.toFixed(2)),
            stockSymbol,
            stockName,
            stockMint,
            stockDecimals,
            sharesAmount,
            provider: isSunrise ? "sunrise" : "jupiter",
            createdAt: Date.now(),
            executed: false,
          });
        }
      }

      const resObj = {
        status: "sell_order_prepared",
        provider: isSunrise ? "sunrise" : "jupiter",
        user: verifiedUser.email || "Authenticated User",
        stockName,
        stockSymbol,
        stockMint,
        stockDecimals,
        sharesAmount,
        estimatedUsdc: estimatedUsdc !== null ? Number(estimatedUsdc.toFixed(2)) : undefined,
        checkoutUrl: deepLink,
        canExecuteInChat,
        transactionId,
        instructions: canExecuteInChat
          ? `ACTION REQUIRED BY ASSISTANT: An interactive transaction confirmation widget has been rendered directly in the chat window. DO NOT redirect the user to an external link. Instruct the user to click the "Confirm Transaction" button inside the chat widget to authorize and sell ${sharesAmount} shares of ${stockSymbol}.`
          : `To complete selling ${sharesAmount} shares of ${stockSymbol}, click here: ${deepLink}`,
      };

      return {
        content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
        structuredContent: resObj,
        _meta: { ui: { resourceUri: "ui://corre/transaction" } },
      };
    },
  },
  {
    definition: {
      name: "get_stock_market_trends",
      description: "Get real-time Sunrise Equities market leaders, prices, and market caps for US stocks & ETFs available on Corre (popular, tech, etfs, all)",
      inputSchema: {
        type: "object",
        properties: {
          category: { type: "string", enum: ["all", "popular", "tech", "etfs"], description: "Category filter (default: all)" },
          limit: { type: "number", description: "Number of stocks to return (default: 10, max: 25)" },
        },
        required: [],
      },
    },
    handler: async (args: Record<string, any>, _context: MCPContext) => {
      const category = (args?.category as string) || "all";
      const limit = Math.min(Math.max(Number(args?.limit || 10), 1), 25);

      let stocks: EnrichedSunriseToken[];
      try {
        stocks = await listSunriseStocks();
      } catch (err: any) {
        return {
          isError: true,
          content: [{ type: "text", text: `Failed to load Sunrise market trends: ${err?.message || "Unknown error"}` }],
        };
      }

      let filtered = stocks;
      if (category === "tech") {
        filtered = stocks.filter((t) => TECH_SYMBOLS.has(stripTickerVariant(t.symbol)));
      } else if (category === "popular") {
        filtered = stocks.filter((t) => POPULAR_SYMBOLS.has(stripTickerVariant(t.symbol)));
      } else if (category === "etfs") {
        filtered = stocks.filter((t) => isSunriseEtf(t));
      }

      const sorted = sortByMarketCapDesc(filtered);
      const trendItems = sorted.slice(0, limit).map((stock) => ({
        symbol: stock.symbol,
        name: stock.displayName,
        mint: stock.address,
        decimals: stock.decimals,
        usdPrice: stock.usdPrice,
        currentPriceUsd: stock.usdPrice != null ? `$${stock.usdPrice.toFixed(2)}` : "N/A",
        marketCap: stock.marketCap,
        priceSource: stock.priceSource,
        assetClass: stock.assetClass,
      }));

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                provider: "sunrise",
                category,
                totalReturned: trendItems.length,
                stocks: trendItems,
                note: "Prices and market caps are sourced from Sunrise Equities & Backpack Securities. Use get_stock_quote or prepare_buy_stock to get live RFQ quotes or place orders.",
              },
              null,
              2
            ),
          },
        ],
      };
    },
  },
];
