import { US_STOCK_TOKENS } from "../../config/usStockTokens.js";
import { listSunriseStocks, USDC_MINT } from "../../services/sunriseService.js";

export interface LiveStockHolding {
  symbol: string;
  name: string;
  shares: number;
  stockMint: string;
  currentPriceUsd?: number;
  valueUsd?: number;
  formattedValueUsd?: string;
}

export interface LiveSolanaBalances {
  usdcBalance: number;
  solBalance: number;
  stockHoldings: LiveStockHolding[];
  totalStockValueUsd: number;
}

interface UnifiedStockEntry {
  mint: string;
  symbol: string;
  name: string;
  usdPrice: number | null;
}

/**
 * Fetches real-time Solana balances (USDC, SOL, and tokenized US stocks) directly from Solana RPC for a given wallet address.
 */
export async function fetchLiveSolanaBalances(walletAddress: string): Promise<LiveSolanaBalances> {
  let usdcBalance = 0;
  let solBalance = 0;
  let stockHoldings: LiveStockHolding[] = [];
  let totalStockValueUsd = 0;

  if (!walletAddress) return { usdcBalance, solBalance, stockHoldings, totalStockValueUsd };

  try {
    const { Connection, PublicKey } = await import("@solana/web3.js");
    const rawRpc =
      process.env.SOLANA_RPC_URL ||
      process.env.HELIUS_RPC_URL ||
      process.env.VITE_SOLANA_RPC ||
      process.env.VITE_HELIUS_RPC_URL ||
      "https://api.mainnet-beta.solana.com";
    const rpcUrl = rawRpc.replace(/^['"]|['"]$/g, "").trim();
    const connection = new Connection(rpcUrl, "confirmed");
    const ownerPk = new PublicKey(walletAddress);

    // 1. Fetch SOL balance, SPL Token accounts, Token-2022 accounts, and Sunrise stock catalog in parallel
    const [solLamports, tokenAccounts, token2022Accounts, sunriseStocks] = await Promise.all([
      connection.getBalance(ownerPk).catch(() => 0),
      connection.getParsedTokenAccountsByOwner(ownerPk, { programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") }).catch(() => ({ value: [] })),
      connection.getParsedTokenAccountsByOwner(ownerPk, { programId: new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb") }).catch(() => ({ value: [] })),
      listSunriseStocks().catch(() => []),
    ]);

    solBalance = Number((solLamports / 1_000_000_000).toFixed(4));

    // 2. Build unified mint lookup map: legacy US_STOCK_TOKENS + live Sunrise catalog (Sunrise takes priority)
    const mintLookup = new Map<string, UnifiedStockEntry>();
    for (const legacy of US_STOCK_TOKENS) {
      mintLookup.set(legacy.mint, {
        mint: legacy.mint,
        symbol: legacy.symbol,
        name: legacy.name,
        usdPrice: null,
      });
    }
    for (const s of sunriseStocks) {
      mintLookup.set(s.address, {
        mint: s.address,
        symbol: s.symbol,
        name: s.displayName,
        usdPrice:
          typeof s.usdPrice === "number" && Number.isFinite(s.usdPrice) && s.usdPrice > 0
            ? s.usdPrice
            : null,
      });
    }

    const allAccounts = [...tokenAccounts.value, ...token2022Accounts.value];
    const rawStockHoldings: {
      mint: string;
      shares: number;
      symbol: string;
      name: string;
      usdPrice: number | null;
    }[] = [];

    for (const acc of allAccounts) {
      const info = acc?.account?.data?.parsed?.info;
      const mint = info?.mint;
      const uiAmount = Number(info?.tokenAmount?.uiAmount || 0);

      if (mint === USDC_MINT) {
        usdcBalance += uiAmount;
      } else if (uiAmount > 0.000001 && typeof mint === "string") {
        const stockEntry = mintLookup.get(mint);
        if (stockEntry) {
          rawStockHoldings.push({
            mint,
            shares: uiAmount,
            symbol: stockEntry.symbol,
            name: stockEntry.name,
            usdPrice: stockEntry.usdPrice,
          });
        }
      }
    }

    usdcBalance = Number(usdcBalance.toFixed(2));

    // 3. Value holdings using Sunrise usdPrice first, falling back to Jupiter only when usdPrice is null
    const apiKey = (process.env.JUP_API_KEY || process.env.VITE_JUP_API_KEY || "").trim();
    const headers: Record<string, string> = {};
    if (apiKey) headers["x-api-key"] = apiKey;

    const enrichedHoldings = await Promise.all(
      rawStockHoldings.map(async (holding) => {
        if (holding.usdPrice != null && holding.usdPrice > 0) {
          const valueUsd = Number((holding.shares * holding.usdPrice).toFixed(2));
          const pricePerShare = Number(holding.usdPrice.toFixed(2));
          return {
            symbol: holding.symbol,
            name: holding.name,
            shares: holding.shares,
            stockMint: holding.mint,
            currentPriceUsd: pricePerShare,
            valueUsd,
            formattedValueUsd: `$${valueUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}`,
          };
        }

        try {
          const url = `https://api.jup.ag/tokens/v2/search?query=${encodeURIComponent(holding.mint)}`;
          const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
          if (res.ok) {
            const data: any = await res.json();
            const tokenData = Array.isArray(data) && data.length > 0 ? data[0] : null;
            const rawPrice = typeof tokenData?.usdPrice === "number" ? tokenData.usdPrice : null;
            if (rawPrice && rawPrice > 0) {
              const valueUsd = Number((holding.shares * rawPrice).toFixed(2));
              const pricePerShare = Number(rawPrice.toFixed(2));
              return {
                symbol: holding.symbol,
                name: holding.name,
                shares: holding.shares,
                stockMint: holding.mint,
                currentPriceUsd: pricePerShare,
                valueUsd,
                formattedValueUsd: `$${valueUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}`,
              };
            }
          }
        } catch (err) {
          console.warn(`[MCP Balance] Error fetching price for ${holding.symbol}:`, err);
        }

        return {
          symbol: holding.symbol,
          name: holding.name,
          shares: holding.shares,
          stockMint: holding.mint,
        };
      })
    );

    stockHoldings = enrichedHoldings;
    totalStockValueUsd = Number(
      stockHoldings.reduce((sum, h) => sum + (h.valueUsd || 0), 0).toFixed(2)
    );
  } catch (err) {
    console.warn("[MCP Balance] Error fetching live Solana balances:", err);
  }

  return { usdcBalance, solBalance, stockHoldings, totalStockValueUsd };
}
