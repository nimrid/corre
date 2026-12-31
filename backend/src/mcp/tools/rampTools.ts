import type { MCPTool } from "../types.js";
import { authRequiredResult } from "../auth.js";
import { pool } from "../../db.js";
import { fetchLiveNairaRate } from "../helpers/rates.js";
import { lookupUserWallet, storePendingTransaction, validateInChatAmount, generateTransactionId } from "../../services/privyWalletService.js";
import { fetchSupportedBanks, resolveBank, saveBank, fetchSavedBankAccounts, createOfframp } from "../helpers/pajSession.js";
import { Currency, Chain } from "paj_ramp";
import { calculatePlatformFee } from "../../config/feeConfig.js";
import { PublicKey } from "@solana/web3.js";

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const NUBAN_REGEX = /^\d{10}$/;

function isValidSolanaPubkey(address: unknown): address is string {
  if (typeof address !== "string" || !address.trim()) return false;
  try {
    new PublicKey(address.trim());
    return true;
  } catch {
    return false;
  }
}

export const rampTools: MCPTool[] = [
  {
    definition: {
      name: "get_naira_exchange_rate",
      description: "Get real-time NGN/USDC onramp exchange rate and calculate estimated USDC for a Naira (NGN) amount",
      inputSchema: {
        type: "object",
        properties: {
          nairaAmount: { type: "number", description: "Amount in Naira (NGN) to calculate estimated USDC" },
          usdcAmount: { type: "number", description: "Target USDC amount to calculate required Naira (NGN)" },
        },
      },
    },
    handler: async (args) => {
      const { nairaAmount, usdcAmount } = args as { nairaAmount?: number; usdcAmount?: number };

      if (nairaAmount !== undefined && (typeof nairaAmount !== "number" || !isFinite(nairaAmount) || nairaAmount <= 0)) {
        return { isError: true, content: [{ type: "text", text: "Invalid Naira amount. Please provide a positive number." }] };
      }
      if (usdcAmount !== undefined && (typeof usdcAmount !== "number" || !isFinite(usdcAmount) || usdcAmount <= 0)) {
        return { isError: true, content: [{ type: "text", text: "Invalid USDC amount. Please provide a positive number." }] };
      }

      const rate = await fetchLiveNairaRate("onRamp");

      let calculatedUSDC: number | undefined;
      let calculatedNGN: number | undefined;
      let platformFeeUsdc: number | undefined;

      if (nairaAmount) {
        const grossUsdc = nairaAmount / rate;
        platformFeeUsdc = calculatePlatformFee(grossUsdc);
        calculatedUSDC = Number(Math.max(0, grossUsdc - platformFeeUsdc).toFixed(2));
      }
      if (usdcAmount) {
        platformFeeUsdc = calculatePlatformFee(usdcAmount);
        calculatedNGN = Math.ceil((usdcAmount + platformFeeUsdc) * rate);
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                currency: "NGN",
                targetAsset: "USDC",
                rateNgnPerUsdc: rate,
                formattedRate: `₦${rate.toLocaleString()} / USDC`,
                nairaInput: nairaAmount,
                estimatedUsdcReceived: calculatedUSDC,
                targetUsdcInput: usdcAmount,
                requiredNairaInput: calculatedNGN,
                platformFeeUsdc,
                minNairaAmount: 1000,
                feePolicy: "Platform & network processing fee is 1% of volume (min 0.50 USDC, max 25.00 USDC) and is included in these estimates.",
                instructions: "You can purchase USDC directly using your local Naira bank account on Corre.",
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
      name: "prepare_buy_usdc_naira",
      description: "Prepare an order intent to purchase USDC directly with Naira (NGN) via local bank transfer and generate checkout link",
      inputSchema: {
        type: "object",
        properties: {
          nairaAmount: { type: "number", description: "Amount of Naira (NGN) to spend (minimum ₦1,000)" },
        },
        required: ["nairaAmount"],
      },
      _meta: { ui: { resourceUri: "ui://corre/transaction" }, securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (args, context) => {
      // Onramp prepares a payment link for a specific user. Require authentication.
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to purchase USDC with Naira.");
      }

      const identifier = context.verifiedUser.email || context.verifiedUser.privyUserId;
      const { nairaAmount } = args as { nairaAmount: number };

      if (!nairaAmount || typeof nairaAmount !== "number" || !isFinite(nairaAmount) || nairaAmount <= 0) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid Naira amount. Please provide a positive number." }],
        };
      }

      if (nairaAmount < 1000) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Minimum amount to purchase USDC with Naira is ₦1,000.",
            },
          ],
        };
      }

      const rate = await fetchLiveNairaRate("onRamp");
      const grossUsdc = nairaAmount / rate;
      const platformFee = calculatePlatformFee(grossUsdc);

      const estimatedUSDC = Math.max(0, grossUsdc - platformFee).toFixed(2);
      const deepLink = `${context.getAppBaseUrl()}/buy-usdc/naira?amount=${nairaAmount}`;

      const resObj = {
        status: "onramp_order_prepared",
        user: identifier || "Authenticated User",
        paymentCurrency: "NGN (Naira)",
        nairaAmount,
        formattedNaira: `₦${nairaAmount.toLocaleString()}`,
        rateNgnPerUsdc: rate,
        estimatedUsdcReceived: Number(estimatedUSDC),
        platformFee: `${platformFee.toFixed(2)} USDC`,
        paymentMethod: "Local Bank Transfer",
        canExecuteInChat: false,
        checkoutUrl: deepLink,
        feePolicy: `${platformFee.toFixed(2)} USDC platform & network processing fee (1%, min 0.50, max 25.00 USDC) is included in the estimated amount.`,
        instructions: `To complete buying ~$${estimatedUSDC} USDC with ₦${nairaAmount.toLocaleString()}, click here: ${deepLink}`,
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
      name: "get_offramp_exchange_rate",
      description: "Get real-time USDC/NGN offramp exchange rate and calculate estimated Naira (NGN) received for selling USDC to a bank account",
      inputSchema: {
        type: "object",
        properties: {
          usdcAmount: { type: "number", description: "USDC amount to sell/offramp" },
        },
      },
    },
    handler: async (args) => {
      const { usdcAmount } = args as { usdcAmount?: number };

      if (usdcAmount !== undefined && (typeof usdcAmount !== "number" || !isFinite(usdcAmount) || usdcAmount <= 0)) {
        return { isError: true, content: [{ type: "text", text: "Invalid USDC amount. Please provide a positive number." }] };
      }

      const rate = await fetchLiveNairaRate("offRamp");

      let calculatedNaira: number | undefined;
      let platformFeeUsdc: number | undefined;
      if (usdcAmount) {
        platformFeeUsdc = calculatePlatformFee(usdcAmount);
        calculatedNaira = Math.floor(Math.max(0, usdcAmount - platformFeeUsdc) * rate);
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "success",
                sourceAsset: "USDC",
                targetCurrency: "NGN (Naira)",
                rateNgnPerUsdc: rate,
                formattedRate: `₦${rate.toLocaleString()} / USDC`,
                usdcInput: usdcAmount,
                estimatedNairaReceived: calculatedNaira ? `₦${calculatedNaira.toLocaleString()}` : undefined,
                rawNairaAmount: calculatedNaira,
                platformFeeUsdc,
                supportedPayoutMethods: ["Local Bank Transfer (Nigeria / Africa)"],
                feePolicy: "Platform & network fee is 1% of volume (min 0.50 USDC, max 25.00 USDC) and is subtracted before rate conversion.",
                instructions: "If the user wants to proceed, DO NOT ask for bank details immediately. First, call get_saved_bank_accounts to see if they have saved accounts. If they do, ask which one to use. If not, guide them to save a bank account first.",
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
      name: "prepare_offramp_usdc",
      description: "Prepare an offramp order intent to withdraw/sell USDC directly to a local bank account. IMPORTANT: Do NOT ask the user for bank details manually. Always call get_saved_bank_accounts first. If they have a saved account, use its bankId and accountNumber here. If not, help them save one first.",
      inputSchema: {
        type: "object",
        properties: {
          usdcAmount: { type: "number", description: "Amount of USDC to sell/offramp (minimum 2 USDC)" },
          bankId: { type: "string", description: "Bank institution ID from get_supported_banks or get_saved_bank_accounts" },
          accountNumber: { type: "string", description: "10-digit Nigerian bank account number (NUBAN)" },
        },
        required: ["usdcAmount"],
      },
      _meta: { ui: { resourceUri: "ui://corre/transaction" }, securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (args, context) => {
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to withdraw USDC to your bank.");
      }
      const identifier = context.verifiedUser.email || context.verifiedUser.privyUserId;
      const { usdcAmount, bankId, accountNumber } = args as { usdcAmount: number; bankId?: string; accountNumber?: string };

      if (typeof usdcAmount !== "number" || !isFinite(usdcAmount) || usdcAmount < 2) {
        return {
          isError: true,
          content: [{ type: "text", text: "Minimum offramp amount is 2 USDC. Please provide a valid amount of at least 2 USDC." }],
        };
      }

      if (accountNumber && !NUBAN_REGEX.test(accountNumber)) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid account number. Must be a 10-digit NUBAN." }],
        };
      }

      const rate = await fetchLiveNairaRate("offRamp");
      const platformFee = calculatePlatformFee(usdcAmount);
      const estimatedNaira = Math.floor(Math.max(0, usdcAmount - platformFee) * rate);
      const deepLink = `${context.getAppBaseUrl()}/send/bank/africa?amount=${usdcAmount}`;
      const amountCheck = validateInChatAmount(usdcAmount);

      // Gate > $500 (or missing bank details) BEFORE creating a live PAJ order so we don't strand orders
      if (!amountCheck.valid || !bankId || !accountNumber) {
        const resObj = {
          status: "offramp_order_prepared",
          user: identifier || "Authenticated User",
          usdcAmount,
          rateNgnPerUsdc: rate,
          estimatedNairaReceived: `₦${estimatedNaira.toLocaleString()}`,
          platformFee: `${platformFee.toFixed(2)} USDC`,
          payoutMethod: "Local Bank Transfer",
          canExecuteInChat: false,
          checkoutUrl: deepLink,
          feePolicy: "PAJ platform & network fees are calculated upon order creation on the checkout page.",
          instructions: !amountCheck.valid
            ? `${amountCheck.reason} To complete withdrawing $${usdcAmount} USDC to your bank account (~₦${estimatedNaira.toLocaleString()}), click here: ${deepLink}`
            : `To complete withdrawing $${usdcAmount} USDC to your bank account (~₦${estimatedNaira.toLocaleString()}), click here: ${deepLink}`,
        };

        return {
          content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
          structuredContent: resObj,
          _meta: { ui: { resourceUri: "ui://corre/transaction" } },
        };
      }

      const wallet = await lookupUserWallet(context.verifiedUser.privyUserId);
      if (!wallet || !wallet.walletAddress) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "No Corre Solana wallet found for your account. Please create or connect a wallet first before withdrawing USDC.",
            },
          ],
        };
      }

      const rawPublicBackendBase = (
        process.env.BACKEND_PUBLIC_URL ||
        process.env.RENDER_EXTERNAL_URL ||
        process.env.BACKEND_URL ||
        process.env.APP_URL ||
        ""
      ).trim().replace(/\/+$/, "");
      const publicBackendBase =
        !rawPublicBackendBase || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(rawPublicBackendBase)
          ? "https://defi-corre.onrender.com"
          : rawPublicBackendBase;
      const baseWebhookUrl = `${publicBackendBase}/webhook/paj-ramp`;
      const webhookSecret = (process.env.PAJ_WEBHOOK_SECRET || "").trim();
      const webhookUrl = webhookSecret
        ? `${baseWebhookUrl}?secret=${encodeURIComponent(webhookSecret)}`
        : baseWebhookUrl;

      let bankName = "Unknown Bank";
      let accountName = "Unknown Account";
      let finalBankInstId = bankId;

      try {
        const savedAccounts = await fetchSavedBankAccounts(context.verifiedUser.privyUserId);
        const matchedAccount = savedAccounts.find(
          (a) =>
            a.accountNumber === accountNumber &&
            (a.id === bankId || a.bankId === bankId || a.bank?.includes(bankId))
        );
        if (matchedAccount) {
          bankName = matchedAccount.bank || bankName;
          accountName = matchedAccount.accountName || accountName;

          // Resolve the actual bank institution ID from the bank name
          const banks = await fetchSupportedBanks(context.verifiedUser.privyUserId);
          const matchedBankInst = banks.find((b) => b.name?.toLowerCase() === matchedAccount.bank?.toLowerCase());
          if (matchedBankInst && (matchedBankInst.id || matchedBankInst.code)) {
            finalBankInstId = matchedBankInst.id || matchedBankInst.code;
          }
        }
      } catch (err) {
        console.warn("Failed to fetch saved accounts for UI enrichment:", err);
      }

      let order: Awaited<ReturnType<typeof createOfframp>>;
      try {
        order = await createOfframp(context.verifiedUser.privyUserId, {
          bank: finalBankInstId,
          accountNumber,
          currency: Currency.NGN,
          amount: usdcAmount,
          mint: USDC_MINT,
          chain: Chain.SOLANA,
          webhookURL: webhookUrl,
          fee: platformFee,
        });
      } catch (err: any) {
        const msg = String(err?.response?.data?.message || err?.message || "Failed to create PAJ offramp order");
        if (/\b(kyc|bvn|nin|government\s*id|gov\s*id|identity\s*verif|verify\s*your\s*(identity|government\s*id|id)|id\s*verif|tier\s*limit)/i.test(msg)) {
          const kycUrl = `${context.getAppBaseUrl()}/send/bank/africa`;
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: `PAJ Ramp requires one-time identity verification (BVN or NIN) before creating this withdrawal. For your security, please do not share your BVN/NIN in chat — complete verification directly in the Corre app: ${kycUrl}`,
              },
            ],
          };
        }
        throw err;
      }

      if (!isValidSolanaPubkey(order?.address)) {
        return {
          isError: true,
          content: [{ type: "text", text: "PAJ Ramp returned an invalid deposit wallet address. Please try again." }],
        };
      }

      // Persist order ownership immediately so get_offramp_order_status can enforce privy_user_id checks
      await pool.query(
        `INSERT INTO paj_offramp_orders
         (id, privy_user_id, account_number, bank, currency, amount_usdc, amount_fiat, rate, fee, status, raw_payload, updated_at)
         VALUES ($1, $2, $3, $4, 'NGN', $5, $6, $7, $8, 'INIT', $9, NOW())
         ON CONFLICT (id) DO UPDATE
           SET privy_user_id = COALESCE(paj_offramp_orders.privy_user_id, EXCLUDED.privy_user_id),
               updated_at    = NOW()`,
        [
          order.id,
          context.verifiedUser.privyUserId,
          accountNumber,
          bankName !== "Unknown Bank" ? bankName : finalBankInstId,
          usdcAmount,
          estimatedNaira,
          rate,
          platformFee,
          order,
        ]
      );

      const transactionId = generateTransactionId();
      const canExecuteInChat = Boolean(wallet.walletId && wallet.walletId.length > 5);
      await storePendingTransaction({
        id: transactionId,
        type: "offramp",
        privyUserId: context.verifiedUser.privyUserId,
        walletAddress: wallet.walletAddress,
        walletId: wallet.walletId,
        usdcAmount,
        recipientAddress: order.address.trim(),
        createdAt: Date.now(),
        executed: false,
        offrampOrderId: order.id,
      });

      const resObj = {
        status: "offramp_order_prepared",
        user: identifier || "Authenticated User",
        usdcAmount,
        rateNgnPerUsdc: rate,
        estimatedNairaReceived: `₦${estimatedNaira.toLocaleString()}`,
        payoutMethod: "Local Bank Transfer",
        bankId,
        accountNumber,
        bankName,
        accountName,
        platformFee: `${platformFee.toFixed(2)} USDC`,
        orderId: order.id,
        checkoutUrl: deepLink,
        canExecuteInChat,
        transactionId,
        instructions: canExecuteInChat
          ? `ACTION REQUIRED BY ASSISTANT: An interactive transaction confirmation widget has been rendered directly in the chat window. DO NOT redirect the user to an external link.`
          : `Please complete the withdrawal via the external checkout flow: ${deepLink}`,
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
      name: "prepare_transfer_usdc",
      description: "Prepare a USDC token transfer on Solana. Renders an interactive transaction confirmation widget directly in chat for 1-click in-chat signing.",
      inputSchema: {
        type: "object",
        properties: {
          recipientAddress: { type: "string", description: "Destination Solana wallet address" },
          usdcAmount: { type: "number", description: "Amount of USDC to send" },
        },
        required: ["recipientAddress", "usdcAmount"],
      },
      _meta: { ui: { resourceUri: "ui://corre/transaction" }, securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (args, context) => {
      const { recipientAddress, usdcAmount } = args as {
        recipientAddress: string;
        usdcAmount: number;
      };

      if (!isValidSolanaPubkey(recipientAddress)) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid Solana wallet address. Must be a valid base58 public key." }],
        };
      }
      if (typeof usdcAmount !== "number" || !isFinite(usdcAmount) || usdcAmount <= 0) {
        return {
          isError: true,
          content: [{ type: "text", text: "Invalid USDC amount. Please provide a positive number." }],
        };
      }

      const trimmedRecipient = recipientAddress.trim();
      const deepLink = `${context.getAppBaseUrl()}/send/wallet?address=${encodeURIComponent(trimmedRecipient)}&amount=${usdcAmount}&token=USDC`;

      // Gate BEFORE anything is prepared. Return the standard MCP auth
      // challenge so the HOST (ChatGPT/Claude) shows its NATIVE reconnect
      // dialog. No transaction is prepared or stored for an unauthed user.
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to authorize this transfer.");
      }

      let canExecuteInChat = false;
      let transactionId: string | undefined;
      const amountCheck = validateInChatAmount(usdcAmount);

      if (amountCheck.valid && context.verifiedUser) {
        const wallet = await lookupUserWallet(context.verifiedUser.privyUserId);
        if (wallet && wallet.walletAddress) {
          transactionId = generateTransactionId();
          canExecuteInChat = Boolean(wallet.walletId && wallet.walletId.length > 5);
          await storePendingTransaction({
            id: transactionId,
            type: "transfer",
            privyUserId: context.verifiedUser.privyUserId,
            walletAddress: wallet.walletAddress,
            walletId: wallet.walletId,
            usdcAmount,
            recipientAddress: trimmedRecipient,
            createdAt: Date.now(),
            executed: false,
          });
        }
      }

      const resObj = {
        status: "transfer_prepared",
        sender: context.verifiedUser.email || "Authenticated User",
        recipientAddress: trimmedRecipient,
        usdcAmount,
        chain: "Solana",
        asset: "USDC",
        checkoutUrl: deepLink,
        canExecuteInChat,
        transactionId,
        instructions: canExecuteInChat
          ? `ACTION REQUIRED BY ASSISTANT: An interactive transaction confirmation widget has been rendered directly in the chat window. DO NOT redirect the user to an external link or say that in-chat transfer is unsupported. Instruct the user to click the "Confirm Transaction" button inside the chat widget to authorize and broadcast the transfer.`
          : `To complete sending $${usdcAmount} USDC to ${trimmedRecipient}, click here: ${deepLink}`,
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
      name: "get_supported_banks",
      description: "Get a list of supported Nigerian banks for Naira offramp withdrawals. Use this to help users select their bank when setting up a bank account for USDC withdrawal.",
      inputSchema: {
        type: "object",
        properties: {
          search: { type: "string", description: "Optional bank name search filter (e.g. Access, GTBank, Kuda, OPay, Zenith)" },
        },
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] }
    },
    handler: async (args, context) => {
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account.");
      }
      try {
        const search = ((args?.search || "") as string).trim().toLowerCase();
        const allBanks = await fetchSupportedBanks(context.verifiedUser.privyUserId);
        const filtered = search
          ? allBanks.filter((b) => (b.name || "").toLowerCase().includes(search))
          : allBanks;
        const capped = filtered.slice(0, 30);

        const resObj = {
          status: "success",
          searchQuery: search || undefined,
          totalBanks: filtered.length,
          returnedCount: capped.length,
          banks: capped.map(b => ({ id: b.id || b.code, name: b.name })),
          instructions: filtered.length > 30
            ? "Showing top 30 matching banks. Pass a `search` parameter to narrow results, then use validate_bank_account with the bank ID and a 10-digit account number."
            : "Select a bank from the list above, then use validate_bank_account with the bank ID and a 10-digit account number."
        };
        return {
          content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
          structuredContent: resObj
        };
      } catch (err: any) {
        return { isError: true, content: [{ type: "text", text: err.message || "Failed to fetch supported banks" }] };
      }
    }
  },
  {
    definition: {
      name: "validate_bank_account",
      description: "Validate and resolve a Nigerian bank account number (NUBAN). Returns the verified account holder name. Use after getting the bank ID from get_supported_banks.",
      inputSchema: {
        type: "object",
        properties: {
          bankId: { type: "string" },
          accountNumber: { type: "string" }
        },
        required: ["bankId", "accountNumber"]
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] }
    },
    handler: async (args, context) => {
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account.");
      }
      const { bankId, accountNumber } = args as { bankId: string; accountNumber: string };
      if (!accountNumber || !NUBAN_REGEX.test(accountNumber)) {
        return { isError: true, content: [{ type: "text", text: "Invalid account number. Must be a 10-digit NUBAN." }] };
      }
      try {
        const result = await resolveBank(context.verifiedUser.privyUserId, bankId, accountNumber);
        const resObj = {
          status: "account_verified",
          bankId,
          accountNumber,
          accountName: result.accountName,
          resolvedBankId: result.bank?.id || bankId,
          instructions: "Account verified! You can now use prepare_offramp_usdc with these bank details, or save_bank_account to save for future use."
        };
        return {
          content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
          structuredContent: resObj
        };
      } catch (err: any) {
        return { isError: true, content: [{ type: "text", text: "Failed to verify account: " + err.message }] };
      }
    }
  },
  {
    definition: {
      name: "get_saved_bank_accounts",
      description: "Get the user's saved Nigerian bank accounts for Naira offramp withdrawals.",
      inputSchema: { type: "object", properties: {} },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] }
    },
    handler: async (_args, context) => {
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account.");
      }
      try {
        const accounts = await fetchSavedBankAccounts(context.verifiedUser.privyUserId);
        const resObj = {
          status: "success",
          totalAccounts: accounts.length,
          accounts: accounts.map(a => ({ id: a.id, accountName: a.accountName, bank: a.bank, accountNumber: a.accountNumber })),
          instructions: accounts.length > 0 
            ? "Select a saved account to use for offramp, or add a new bank account." 
            : "No saved bank accounts found. YOU MUST NOW PROMPT THE USER to provide their Bank Name and 10-digit Account Number so you can save it for them. Once they provide it, use get_supported_banks and validate_bank_account to add it."
        };
        return {
          content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
          structuredContent: resObj
        };
      } catch (err: any) {
        return { isError: true, content: [{ type: "text", text: err.message || "Failed to fetch saved bank accounts" }] };
      }
    }
  },
  {
    definition: {
      name: "save_bank_account",
      description: "Save a validated Nigerian bank account for future Naira offramp withdrawals.",
      inputSchema: {
        type: "object",
        properties: {
          bankId: { type: "string" },
          accountNumber: { type: "string" }
        },
        required: ["bankId", "accountNumber"]
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] }
    },
    handler: async (args, context) => {
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account.");
      }
      const { bankId, accountNumber } = args as { bankId: string; accountNumber: string };
      if (!accountNumber || !NUBAN_REGEX.test(accountNumber)) {
        return { isError: true, content: [{ type: "text", text: "Invalid account number. Must be a 10-digit NUBAN." }] };
      }
      try {
        await saveBank(context.verifiedUser.privyUserId, bankId, accountNumber);
        const resObj = {
          status: "account_saved",
          bankId,
          accountNumber,
          instructions: "Bank account saved successfully. You can now use prepare_offramp_usdc to withdraw USDC to this account."
        };
        return {
          content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
          structuredContent: resObj
        };
      } catch (err: any) {
        return { isError: true, content: [{ type: "text", text: "Failed to save account: " + err.message }] };
      }
    }
  },
  {
    definition: {
      name: "get_offramp_order_status",
      description: "Check the status of a Naira offramp withdrawal order. Use this to track the progress of a USDC to Naira bank transfer.",
      inputSchema: {
        type: "object",
        properties: {
          orderId: { type: "string" }
        },
        required: ["orderId"]
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] }
    },
    handler: async (args, context) => {
      if (!context.verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account.");
      }
      const { orderId } = args as { orderId: string };
      try {
        const result = await pool.query(
          "SELECT id, status, amount_usdc, amount_fiat, rate, fee, updated_at FROM paj_offramp_orders WHERE id = $1 AND privy_user_id = $2",
          [orderId, context.verifiedUser.privyUserId]
        );
        if (result.rows.length === 0) {
          return { isError: true, content: [{ type: "text", text: "Order not found" }] };
        }
        const resObj = {
          status: "success",
          order: result.rows[0]
        };
        return {
          content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
          structuredContent: resObj
        };
      } catch (err: any) {
        return { isError: true, content: [{ type: "text", text: err.message || "Failed to fetch order status" }] };
      }
    }
  }
];
