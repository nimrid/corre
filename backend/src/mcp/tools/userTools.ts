import type { MCPTool, MCPContext } from "../types.js";
import { authRequiredResult, privy } from "../auth.js";
import { pool } from "../../db.js";
import { resolveUserId } from "../../lib/dbHelpers.js";
import { REFERRAL_POINTS } from "../../lib/referral.js";
import { findStockToken } from "../../config/usStockTokens.js";
import { listSunriseStocks } from "../../services/sunriseService.js";
import { fetchLiveSolanaBalances } from "../helpers/solana.js";
import { fetchLiveLuloBalance, fetchLiveLuloYields } from "../helpers/lulo.js";

export const userTools: MCPTool[] = [
  {
    definition: {
      name: "create_corre_user",
      description: "Create a new Corre account & Solana wallet for a new user directly via email",
      inputSchema: {
        type: "object",
        properties: {
          email: { type: "string", description: "User email address for account creation" },
        },
        required: ["email"],
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (args, context) => {
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account before creating or linking a profile.");
      }

      const email = (args?.email as string)?.trim()?.toLowerCase();
      if (!email) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ status: "error", message: "Email is required." }) }],
        };
      }

      // Basic email format validation
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ status: "error", message: "Invalid email format." }) }],
        };
      }

      if (!privy) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "error",
                message: "Account creation service is unavailable. Please sign up via the Corre web app.",
              }),
            },
          ],
        };
      }

      let privyUserId: string;
      let walletAddress = "";

      try {
        const importedUser = await privy.importUser({
          linkedAccounts: [{ type: "email", address: email }],
          createSolanaWallet: true,
        });
        privyUserId = importedUser.id;

        const solWallet = importedUser.linkedAccounts.find(
          (acc) => acc.type === "wallet" && (acc as any).chainType === "solana"
        );
        walletAddress = solWallet ? (solWallet as any).address : "";
      } catch (err: any) {
        if (err?.status === 409 || err?.message?.includes("already exists") || String(err).includes("409")) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    status: "account_exists",
                    message: "An account with this email already exists. Please sign in to connect your account.",
                    loginUrl: `${context.getAppBaseUrl()}/login`,
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }

        console.error("[MCP] Privy user creation error:", err);
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "error",
                message: `Failed to create Corre account: ${err?.message || "Account provisioning failed"}`,
              }),
            },
          ],
        };
      }

      const userRes = await pool.query(
        `INSERT INTO users (privy_user_id, email, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (privy_user_id) 
         DO UPDATE SET email = COALESCE(EXCLUDED.email, users.email)
         RETURNING id, privy_user_id, email`,
        [privyUserId, email]
      );

      const dbUser = userRes.rows[0];

      if (walletAddress && dbUser?.id) {
        await pool.query(
          `INSERT INTO wallets (user_id, chain_type, address, is_linked, created_at)
           VALUES ($1, 'solana', $2, TRUE, NOW())
           ON CONFLICT DO NOTHING`,
          [dbUser.id, walletAddress]
        );
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                message: `Corre account successfully created for ${email}!`,
                privyUserId: dbUser?.privy_user_id || privyUserId,
                walletAddress: walletAddress || "Solana wallet ready upon app login",
                loginNote: `When you visit ${context.getAppBaseUrl()}, log in with ${email} to access your wallet and portfolio.`,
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
      name: "get_user_portfolio",
      description: "Get user's stock holdings, savings vault balance, wallet address, and recent activity in Corre",
      inputSchema: {
        type: "object",
        properties: {},
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (_args, context) => {
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to view your portfolio.");
      }

      const privyUserId = context.verifiedUser.privyUserId;
      const identifier = context.verifiedUser.email || privyUserId;
      const userId = await resolveUserId(privyUserId);

      if (userId === null) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "user_not_found",
                message: `No Corre account found for your user. Please log into ${context.getAppBaseUrl()} to complete setup.`,
              }),
            },
          ],
        };
      }

      // 1. Resolve wallet address
      let walletAddress = "";
      const walletRes = await pool.query(
        `SELECT address FROM wallets WHERE user_id = $1 AND chain_type = 'solana' LIMIT 1`,
        [userId]
      );
      walletAddress = walletRes.rows[0]?.address || "";

      if (!walletAddress && privy && privyUserId) {
        const pUser = await privy.getUser(privyUserId).catch(() => null);
        const solWallet = pUser?.linkedAccounts.find((a: any) => a.type === "wallet" && (a as any).chainType === "solana");
        walletAddress = (solWallet as any)?.address || "";
      }

      // 2. Fetch all portfolio data concurrently (DB + Solana RPC + Lulo API balances & APY)
      const [holdingsRes, savingsRes, txRes, liveSolanaBalances, liveLuloBalances, liveLuloYields] = await Promise.all([
        pool.query(
          `SELECT stock_mint AS "stockMint", GREATEST(shares, 0) AS shares 
           FROM stock_holdings_summary WHERE user_id = $1 AND shares > 0`,
          [userId]
        ),
        pool.query(
          `SELECT vault_type AS "vaultType", 
                  SUM(CASE WHEN direction = 'deposit' THEN COALESCE(usdc_amount::numeric, 0) ELSE -COALESCE(usdc_amount::numeric, 0) END) AS "balanceUsdc"
           FROM savings_activity WHERE user_id = $1 GROUP BY vault_type`,
          [userId]
        ),
        pool.query(
          `SELECT asset_symbol AS "assetSymbol", amount, direction, created_at AS "createdAt"
           FROM transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`,
          [userId]
        ),
        fetchLiveSolanaBalances(walletAddress),
        fetchLiveLuloBalance(walletAddress),
        fetchLiveLuloYields(),
      ]);

      // 3. Process savings vault balances (merge Lulo API with DB)
      let dbShielded = 0;
      let dbStandard = 0;
      savingsRes.rows.forEach((row: any) => {
        const val = Number(row.balanceUsdc || 0);
        if (row.vaultType === "shielded" || row.vaultType === "protected") {
          dbShielded = val;
        } else {
          dbStandard = val;
        }
      });

      const finalShieldedVaultUsdc = !liveLuloBalances.isFallback ? liveLuloBalances.shieldedBalance : Math.max(0, dbShielded);
      const finalStandardVaultUsdc = !liveLuloBalances.isFallback ? liveLuloBalances.standardBalance : Math.max(0, dbStandard);
      const totalSavingsUsdc = Number((finalShieldedVaultUsdc + finalStandardVaultUsdc).toFixed(2));

      // 4. Enrich stock holdings with live on-chain balances + real-time Jupiter prices
      let combinedStockHoldings: any[] = [];

      if (liveSolanaBalances.stockHoldings && liveSolanaBalances.stockHoldings.length > 0) {
        combinedStockHoldings = liveSolanaBalances.stockHoldings;
      } else if (holdingsRes.rows.length > 0) {
        const sunriseStocks = await listSunriseStocks().catch(() => []);
        const sunriseByMint = new Map(sunriseStocks.map((s) => [s.address, s]));
        combinedStockHoldings = holdingsRes.rows.map((row: any) => {
          const sunriseStock = sunriseByMint.get(row.stockMint);
          const stockConfig = sunriseStock ? undefined : findStockToken(row.stockMint);
          return {
            symbol: sunriseStock?.symbol || stockConfig?.symbol || "STOCK",
            name: sunriseStock?.displayName || stockConfig?.name || "Tokenized US Stock",
            shares: Number(row.shares),
            stockMint: row.stockMint,
          };
        });
      }

      const totalStockPortfolioUsd = liveSolanaBalances.totalStockValueUsd || 0;
      const formattedTotalStockPortfolio = `$${totalStockPortfolioUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })} USDC`;

      const totalPortfolioValueUsd = Number(
        (liveSolanaBalances.usdcBalance + totalSavingsUsdc + totalStockPortfolioUsd).toFixed(2)
      );
      const formattedTotalPortfolio = `$${totalPortfolioValueUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })} USDC`;

      // 5. Construct Summary Text
      const formattedWalletUsdc = `$${liveSolanaBalances.usdcBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })} USDC`;
      const formattedWalletSol = `${liveSolanaBalances.solBalance} SOL`;
      const formattedShieldedVault = `$${finalShieldedVaultUsdc.toLocaleString("en-US", { minimumFractionDigits: 2 })} USDC`;
      const formattedStandardVault = `$${finalStandardVaultUsdc.toLocaleString("en-US", { minimumFractionDigits: 2 })} USDC`;

      const stockSummaryStr = combinedStockHoldings.length > 0
        ? combinedStockHoldings.map((s: any) => `${s.name} (${s.symbol}): ${s.shares} shares${s.formattedValueUsd ? ` (≈ ${s.formattedValueUsd})` : ''}`).join(", ")
        : "No active stock holdings";

      const portfolioSummaryText = `Total Portfolio: ${formattedTotalPortfolio} | Solana Wallet: ${formattedWalletUsdc} (${formattedWalletSol}) | Shielded Savings Vault (~${liveLuloYields.shieldedVaultAPY} APY): ${formattedShieldedVault} | Standard Savings Vault (~${liveLuloYields.standardVaultAPY} APY): ${formattedStandardVault} | US Stocks (${formattedTotalStockPortfolio}): ${stockSummaryStr}`;

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                user: identifier,
                privyUserId,
                authenticated: true,
                authInstruction: "Session authenticated via Privy token.",
                walletAddress: walletAddress || "Solana wallet ready upon app login",
                totalPortfolioValueUsd,
                formattedTotalPortfolio,
                walletBalances: {
                  usdcBalance: liveSolanaBalances.usdcBalance,
                  solBalance: liveSolanaBalances.solBalance,
                  formattedUsdc: formattedWalletUsdc,
                  formattedSol: formattedWalletSol,
                },
                savingsVaults: {
                  shieldedVault: {
                    vaultType: "Shielded Savings Vault (Protected Yield)",
                    balanceUsdc: finalShieldedVaultUsdc,
                    formattedBalance: formattedShieldedVault,
                    estimatedAPY: `${liveLuloYields.shieldedVaultAPY} APY`,
                    interestEarnedUsdc: liveLuloBalances.totalInterestEarned,
                  },
                  standardVault: {
                    vaultType: "Standard Savings Vault",
                    balanceUsdc: finalStandardVaultUsdc,
                    formattedBalance: formattedStandardVault,
                    estimatedAPY: `${liveLuloYields.standardVaultAPY} APY`,
                  },
                  totalSavingsUsdc,
                },
                stockHoldings: {
                  holdings: combinedStockHoldings,
                  totalValueUsd: totalStockPortfolioUsd,
                  formattedTotalValue: formattedTotalStockPortfolio,
                },
                availableInvestableStocksNote: "To search or list all investable US stocks supported on Corre (AAPL, TSLA, NVDA, GOOGL, AMZN, META, COIN, etc.), use the list_available_stocks or search_tokenized_stocks tool.",
                recentTransactions: txRes.rows,
                portfolioSummary: portfolioSummaryText,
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
      name: "get_user_wallet",
      description: "Get user's Solana wallet address and balances for funding or depositing USDC/SOL into Corre",
      inputSchema: {
        type: "object",
        properties: {},
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (_args, context) => {
      // Wallet reads contain private wallet addresses. Require authentication.
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to view your wallet address.");
      }

      const privyUserId = context.verifiedUser.privyUserId;
      const identifier = context.verifiedUser.email || privyUserId;
      const userId = await resolveUserId(privyUserId);

      let walletAddress = "";
      if (userId) {
        const walletRes = await pool.query(
          `SELECT address FROM wallets WHERE user_id = $1 AND chain_type = 'solana' LIMIT 1`,
          [userId]
        );
        walletAddress = walletRes.rows[0]?.address || "";
      }

      if (!walletAddress && privy && privyUserId) {
        const pUser = await privy.getUser(privyUserId).catch(() => null);
        const solWallet = pUser?.linkedAccounts.find((a: any) => a.type === "wallet" && (a as any).chainType === "solana");
        walletAddress = (solWallet as any)?.address || "";
      }

      if (!walletAddress) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "wallet_not_found",
                message: `No Solana wallet address found linked to this account yet. Log into ${context.getAppBaseUrl()} to initialize your wallet.`,
              }),
            },
          ],
        };
      }

      const liveSolanaBalances = await fetchLiveSolanaBalances(walletAddress);

      const formattedUsdc = `$${liveSolanaBalances.usdcBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })} USDC`;
      const formattedSol = `${liveSolanaBalances.solBalance} SOL`;

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                user: identifier,
                chain: "Solana",
                walletAddress,
                usdcBalance: liveSolanaBalances.usdcBalance,
                solBalance: liveSolanaBalances.solBalance,
                formattedWalletBalance: `${formattedUsdc} (${formattedSol})`,
                instructions: `Send USDC or SOL to your Solana address above to fund your Corre account. Current balance: ${formattedUsdc} (${formattedSol}).`,
                depositOptionsUrl: `${context.getAppBaseUrl()}/buy-usdc`,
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
      name: "get_user_referral_info",
      description: "Get user's custom referral code, shareable invite link, total earned points, and referred friends count",
      inputSchema: {
        type: "object",
        properties: {},
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (_args, context) => {
      // 🔒 Reads a user's private referral points/code, so require a verified
      // session and derive identity from it — never from args.identifier.
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to view your referral information.");
      }

      const privyUserId = context.verifiedUser.privyUserId;
      const identifier = context.verifiedUser.email || privyUserId;

      const userRes = await pool.query(
        `SELECT id, referral_code FROM users WHERE privy_user_id = $1`,
        [privyUserId]
      );

      if (userRes.rows.length === 0) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "user_not_found",
                message: `No Corre account found for your user. Please log into ${context.getAppBaseUrl()} to initialize your referral profile.`,
              }),
            },
          ],
        };
      }

      const userId: number = userRes.rows[0].id;
      const refCode: string | null = userRes.rows[0].referral_code || null;
      const inviteUrl = refCode ? `${context.getAppBaseUrl()}/login?ref=${refCode}` : null;

      const actionsRes = await pool.query(
        `SELECT COUNT(DISTINCT referred_id) AS referred_count,
                COALESCE(SUM(points), 0) AS total_points
         FROM referral_actions
         WHERE referrer_id = $1`,
        [userId]
      );

      const referredCount = Number(actionsRes.rows[0]?.referred_count ?? 0);
      const totalPoints = Number(actionsRes.rows[0]?.total_points ?? 0);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                user: identifier,
                referralCode: refCode,
                shareableInviteLink: inviteUrl,
                totalEarnedPoints: totalPoints,
                referredFriendsCount: referredCount,
                rewardRules: [
                  `+${REFERRAL_POINTS.SIGNUP} point when a friend signs up`,
                  `+${REFERRAL_POINTS.DEPOSIT_SHIELDED} points when a friend deposits into Shielded Savings Vault`,
                  `+${REFERRAL_POINTS.DEPOSIT_STANDARD} points when a friend deposits into Standard Savings Vault`,
                  `+${REFERRAL_POINTS.BUY_US_STOCK} points when a friend buys US stocks`,
                  `+${REFERRAL_POINTS.BUY_PRIVATE_MARKET} points when a friend invests in private markets`,
                ],
                instructions: inviteUrl
                  ? `Share your invite link ${inviteUrl} with friends to earn reward points on Corre!`
                  : `Visit ${context.getAppBaseUrl()} to generate your referral invite link.`,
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
