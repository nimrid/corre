import type { MCPTool, MCPContext } from "../types.js";
import { authRequiredResult } from "../auth.js";
import {
  US_STOCK_TOKENS,
  findStockToken,
  getStockDecimals,
  type USStockTokenConfig,
} from "../../config/usStockTokens.js";
import {
  lookupUserWallet,
  storePendingTransaction,
  validateInChatAmount,
  generateTransactionId,
} from "../../services/privyWalletService.js";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP_TIMEOUT_MS = 10_000;
const TECH_SYMBOLS = ["AAPL", "MSFTx", "NVDA", "GOOGL", "AMZN", "META", "SKHY", "TTWO", "BOT", "SNDK"];
const POPULAR_SYMBOLS = ["TSLA", "AAPL", "MSFTx", "NVDA", "COIN", "HOOD", "SP500"];

function getJupiterHeaders(): Record<string, string> {
  const jupApiKey = (
    process.env.JUP_API_KEY ||
    process.env.VITE_JUP_API_KEY ||
    process.env.JUPITER_API_KEY ||
    ""
  ).trim();
  return jupApiKey ? { "x-api-key": jupApiKey } : {};
}

async function fetchJupiterQuote(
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

function resolveStockToken(
  symbolInput?: unknown,
  mintInput?: unknown
): { token: USStockTokenConfig } | { error: string } {
  const symbol = typeof symbolInput === "string" ? symbolInput.trim() : "";
  const stockMint = typeof mintInput === "string" ? mintInput.trim() : "";

  if (stockMint) {
    const byMint = US_STOCK_TOKENS.find((t) => t.mint === stockMint);
    if (!byMint) {
      return { error: `Stock '${stockMint}' not found` };
    }
    if (symbol) {
      const bySymbol = findStockToken(symbol);
      if (!bySymbol || bySymbol.mint !== byMint.mint) {
        return { error: `Stock '${symbol}' does not match mint '${stockMint}'` };
      }
    }
    return { token: byMint };
  }

  if (symbol) {
    const bySymbol = findStockToken(symbol);
    if (!bySymbol) {
      return { error: `Stock '${symbol}' not found` };
    }
    return { token: bySymbol };
  }

  return { error: "Please provide a stock symbol (e.g. TSLA, AAPL) or a valid stockMint." };
}

function buildStockListResult(args: Record<string, any>) {
  const query = ((args?.query || args?.symbol || "") as string).trim().toLowerCase();
  const rawLimit = Number(args?.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 25) : 20;

  const filtered = query
    ? US_STOCK_TOKENS.filter(
        (t) => t.symbol.toLowerCase().includes(query) || t.name.toLowerCase().includes(query)
      )
    : US_STOCK_TOKENS;

  const capped = filtered.slice(0, limit);

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            status: "success",
            searchQuery: query || "all",
            totalMatches: filtered.length,
            totalStocks: capped.length,
            availableStocks: capped,
            note: "You can buy fractional shares of any of these US equities starting from $5 on Corre.",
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
      description: "Search, lookup, browse, or list all available US stocks & equities supported on Corre (TSLA, AAPL, NVDA, GOOGL, AMZN, META, COIN, HOOD, SP500...)",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional search query or company/ticker name (e.g. Tesla, Apple, NVDA, Tech)" },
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
      description: "Search, lookup, and query available US stocks, ticker symbols, and prices on Corre (e.g. search for Apple, Tesla, Nvidia, Tech stocks, etc.)",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query or ticker symbol (e.g. Tesla, AAPL, Nvidia, Tech)" },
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
      description: "Get real-time price quote for US stocks by ticker symbol (e.g. AAPL, TSLA, NVDA) or Solana mint address",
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

      const resolved = resolveStockToken(args?.symbol, args?.stockMint);
      if ("error" in resolved) {
        return {
          isError: true,
          content: [{ type: "text", text: resolved.error }],
        };
      }
      const stockConfig = resolved.token;

      const rawAmount = Math.round(usdcAmount * 1_000_000);
      const data = await fetchJupiterQuote(USDC_MINT, stockConfig.mint, rawAmount);
      if (!data) {
        return {
          isError: true,
          content: [{ type: "text", text: `Unable to fetch real-time quote for ${stockConfig.symbol}. Please try again shortly.` }],
        };
      }

      const decimals = getStockDecimals(stockConfig.mint);
      const sharesRaw = Number(data.outAmount) / 10 ** decimals;
      const estimatedShares = Number.isFinite(sharesRaw) && sharesRaw > 0 ? Number(sharesRaw.toFixed(6)) : null;
      const pricePerShareUsd =
        estimatedShares && estimatedShares > 0 ? Number((usdcAmount / estimatedShares).toFixed(4)) : null;

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                stockName: stockConfig.name,
                symbol: stockConfig.symbol,
                mint: stockConfig.mint,
                usdcInput: usdcAmount,
                inputMint: data.inputMint || USDC_MINT,
                outputMint: data.outputMint || stockConfig.mint,
                inAmount: data.inAmount || String(rawAmount),
                outAmount: String(data.outAmount),
                priceImpactPct: data.priceImpactPct ?? null,
                estimatedShares,
                pricePerShareUsd,
              },
              null,
              2
            ),
          },
        ],
      };
    },
  },
  {
    definition: {
      name: "prepare_buy_stock",
      description: "Prepare a buy order for US stock (TSLA, AAPL, NVDA...) and generate checkout link",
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

      const resolved = resolveStockToken(symbol, mintInput);
      if ("error" in resolved) {
        return {
          isError: true,
          content: [{ type: "text", text: resolved.error }],
        };
      }
      const stockConfig = resolved.token;
      const stockMint = stockConfig.mint;
      const stockSymbol = stockConfig.symbol;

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
            stockMint,
            createdAt: Date.now(),
            executed: false,
          });
        }
      }

      const resObj = {
        status: "buy_order_prepared",
        user: verifiedUser.email || "Authenticated User",
        stockName: stockConfig.name,
        stockSymbol,
        stockMint,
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
      description: "Prepare a sell order for stock shares back to USDC",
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

      const resolved = resolveStockToken(symbol, mintInput);
      if ("error" in resolved) {
        return {
          isError: true,
          content: [{ type: "text", text: resolved.error }],
        };
      }
      const stockConfig = resolved.token;
      const stockMint = stockConfig.mint;
      const stockSymbol = stockConfig.symbol;

      const deepLink = `${getAppBaseUrl()}/invest/us-stocks/${stockMint}?shares=${sharesAmount}&action=sell`;

      // Estimate USD notional value to enforce the in-chat signing cap
      const decimals = getStockDecimals(stockMint);
      const rawShares = Math.round(sharesAmount * 10 ** decimals);
      const quote = rawShares > 0 ? await fetchJupiterQuote(stockMint, USDC_MINT, rawShares) : null;
      const estimatedUsdc = quote?.outAmount ? Number(quote.outAmount) / 1_000_000 : null;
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
            stockMint,
            sharesAmount,
            createdAt: Date.now(),
            executed: false,
          });
        }
      }

      const resObj = {
        status: "sell_order_prepared",
        user: verifiedUser.email || "Authenticated User",
        stockName: stockConfig.name,
        stockSymbol,
        stockMint,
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
      description: "Get real-time market trends, top gaining US stocks, 24h performance, and volume leaders available on Corre (e.g. TSLA, AAPL, NVDA, GOOGL, AMZN, META, COIN, HOOD, SP500...)",
      inputSchema: {
        type: "object",
        properties: {
          category: { type: "string", enum: ["all", "top_gainers", "tech", "popular"], description: "Category filter (default: all)" },
          limit: { type: "number", description: "Number of stocks to return (default: 10)" },
        },
        required: [],
      },
    },
    handler: async (args: Record<string, any>, _context: MCPContext) => {
      const category = (args?.category as string) || "all";
      const limit = Math.min(Math.max(Number(args?.limit || 10), 1), 25);

      let filtered = US_STOCK_TOKENS;
      if (category === "tech") {
        filtered = US_STOCK_TOKENS.filter((t) => TECH_SYMBOLS.includes(t.symbol));
      } else if (category === "popular") {
        filtered = US_STOCK_TOKENS.filter((t) => POPULAR_SYMBOLS.includes(t.symbol));
      }

      // Fetch real current prices from Jupiter in parallel (100 USDC per stock)
      const pricePromises = filtered.slice(0, limit).map(async (stock) => {
        const stockCategory = TECH_SYMBOLS.includes(stock.symbol) ? "Tech" : "Equities";
        try {
          const data = await fetchJupiterQuote(USDC_MINT, stock.mint, 100_000_000);
          const decimals = getStockDecimals(stock.mint);
          const outAmount = data?.outAmount ? Number(data.outAmount) / 10 ** decimals : null;
          const pricePerShare = outAmount && outAmount > 0 ? (100 / outAmount).toFixed(4) : null;
          return {
            symbol: stock.symbol,
            name: stock.name,
            mint: stock.mint,
            currentPriceUsd: pricePerShare ? `$${pricePerShare}` : "N/A",
            category: stockCategory,
          };
        } catch {
          return {
            symbol: stock.symbol,
            name: stock.name,
            mint: stock.mint,
            currentPriceUsd: "N/A",
            category: stockCategory,
          };
        }
      });

      const trendItems = await Promise.all(pricePromises);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                category,
                totalReturned: trendItems.length,
                stocks: trendItems,
                note: "Prices are real-time Jupiter swap quotes for 100 USDC. Use get_stock_quote or prepare_buy_stock to get quotes for specific amounts or place orders.",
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
