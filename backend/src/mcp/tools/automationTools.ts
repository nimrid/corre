import type { MCPTool, MCPContext } from "../types.js";
import { authRequiredResult } from "../auth.js";
import { executePendingTransaction } from "../../services/privyWalletService.js";

export const automationTools: MCPTool[] = [
  {
    definition: {
      name: "execute_transaction",
      description:
        "Execute a previously prepared transaction directly via in-chat signing. " +
        "Supports all prepared transaction types: transfer, savings_deposit, savings_withdraw, stock_buy, stock_sell, and offramp. " +
        "Requires a valid transactionId from a prepare_* tool.",
      inputSchema: {
        type: "object",
        properties: {
          transactionId: { type: "string", description: "The transaction ID returned by a prepare_* tool" },
        },
        required: ["transactionId"],
      },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: [] }] },
    },
    handler: async (args: Record<string, any>, context: MCPContext) => {
      const { verifiedUser } = context;
      const { transactionId } = args as { transactionId: string };

      // 🔒 Executing a pending transaction signs and broadcasts real funds via
      // the user's delegated Privy wallet. Require a verified session and pass
      // the authenticated identity so ownership of the pending tx is enforced.
      if (!verifiedUser) {
        return authRequiredResult("Please sign in to your Corre account to authorize this transaction.");
      }

      console.log(`[MCP] Executing in-chat transaction "${transactionId || 'latest'}" for user "${verifiedUser.privyUserId}"`);

      const txResult = await executePendingTransaction(transactionId || "", verifiedUser.privyUserId);

      if (txResult.success) {
        const resObj = {
          status: "transaction_executed",
          success: true,
          txSignature: txResult.txSignature,
          solscanUrl: txResult.solscanUrl,
          message: `✅ Transaction confirmed! View on Solscan: ${txResult.solscanUrl}`,
        };

        return {
          content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
          structuredContent: resObj,
          _meta: { ui: { resourceUri: "ui://corre/transaction" } },
        };
      } else {
        const resObj = {
          status: txResult.authorizeUrl ? "authorization_required" : "transaction_failed",
          success: false,
          error: txResult.error,
          ...(txResult.authorizeUrl ? { authorizeUrl: txResult.authorizeUrl } : {}),
          message: txResult.authorizeUrl
            ? `🔐 ${txResult.error} Authorize here: ${txResult.authorizeUrl}`
            : `❌ Transaction failed: ${txResult.error}`,
        };

        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify(resObj, null, 2) }],
          structuredContent: resObj,
          _meta: { ui: { resourceUri: "ui://corre/transaction" } },
        };
      }
    },
  },
];
