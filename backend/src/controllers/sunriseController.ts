import type { Request, Response } from "express";
import {
  listSunriseStocks,
  getSunriseStockByMint,
  getSunriseQuote,
  executeSunriseQuote,
  listSunriseOrders,
  getSunriseOrderByTx,
  SunriseApiError,
} from "../services/sunriseService.js";
import {
  checkCircuitBreaker,
  checkGasSponsorshipEligibility,
} from "../middleware/gasSponsorship.js";
import { assertWalletOwnedByUser } from "./withdrawalController.js";

function handleSunriseError(res: Response, err: unknown, fallbackMsg: string) {
  if (err instanceof SunriseApiError) {
    return res.status(err.status).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
      requestId: err.requestId,
    });
  }
  console.error(`[SunriseController] ${fallbackMsg}:`, err);
  return res.status(500).json({
    success: false,
    error: {
      code: "internal_error",
      message: fallbackMsg,
    },
  });
}

/**
 * GET /sunrise/tokens
 * Returns all Backpack Securities tokenized stocks listed on Sunrise.
 */
export async function getSunriseTokens(req: Request, res: Response) {
  try {
    const forceRefresh = req.query.refresh === "true";
    const tokens = await listSunriseStocks(forceRefresh);
    return res.json({
      success: true,
      data: {
        count: tokens.length,
        tokens,
      },
    });
  } catch (err) {
    return handleSunriseError(res, err, "Failed to load Sunrise stocks");
  }
}

/**
 * GET /sunrise/tokens/:mint
 * Returns full Sunrise token metadata + stock fundamentals for one mint.
 */
export async function getSunriseTokenDetails(req: Request, res: Response) {
  const { mint } = req.params;
  if (!mint) {
    return res.status(400).json({
      success: false,
      error: { code: "invalid_request", message: "Token mint address is required" },
    });
  }

  try {
    const forceRefresh = req.query.refresh === "true";
    const token = await getSunriseStockByMint(mint, forceRefresh);
    return res.json({
      success: true,
      data: { token },
    });
  } catch (err) {
    return handleSunriseError(res, err, "Failed to load stock details");
  }
}

/**
 * POST /sunrise/quotes
 * Fetches a Sunrise quote (with integrator fee when enabled + optional server-side gas sponsorship).
 */
export async function createSunriseQuote(req: Request, res: Response) {
  const {
    fromToken,
    toToken,
    fromAmount,
    fromAddress,
    toAddress,
    amountUSD,
    sponsorGas = true,
  } = req.body as {
    fromToken: string;
    toToken: string;
    fromAmount: string;
    fromAddress?: string;
    toAddress?: string;
    amountUSD?: number;
    sponsorGas?: boolean;
  };
  const privyUserId = req.privyUserId;

  try {
    if (fromAddress) {
      const owned = await assertWalletOwnedByUser(privyUserId, fromAddress);
      if (!owned) {
        return res.status(403).json({
          success: false,
          error: {
            code: "forbidden",
            message: "Forbidden: wallet does not belong to authenticated user",
          },
        });
      }
    }

    // Check gas sponsorship eligibility when sponsorship is requested and wallet is provided
    let canSponsor = Boolean(sponsorGas && fromAddress);
    let sponsorshipReason: string | undefined;

    if (canSponsor) {
      try {
        const circuit = await checkCircuitBreaker();
        if (!circuit.enabled) {
          canSponsor = false;
          sponsorshipReason = circuit.reason;
        } else if (privyUserId) {
          const eligibility = await checkGasSponsorshipEligibility(
            privyUserId,
            typeof amountUSD === "number" && Number.isFinite(amountUSD) ? amountUSD : 0,
          );
          if (!eligibility.allowed || eligibility.sponsorshipAllowed === false) {
            canSponsor = false;
            sponsorshipReason = eligibility.reason;
          }
        }
      } catch (err) {
        // Fail closed on sponsorship so user can still proceed paying own gas
        console.warn("[Sunrise] Gas sponsorship check failed, falling back to user-paid gas:", err);
        canSponsor = false;
        sponsorshipReason = "Gas sponsorship temporarily unavailable";
      }
    }

    const result = await getSunriseQuote({
      fromToken,
      toToken,
      fromAmount,
      fromAddress,
      toAddress: toAddress ?? fromAddress,
      sponsorGas: canSponsor,
    });

    return res.json({
      success: true,
      data: {
        ...result,
        sponsorshipReason,
      },
    });
  } catch (err) {
    return handleSunriseError(res, err, "Failed to fetch Sunrise quote");
  }
}

/**
 * POST /sunrise/execute
 * Submits a signed Sunrise transaction and returns live execution/order status.
 */
export async function executeSunriseOrder(req: Request, res: Response) {
  const { quoteId, routeName, providerRequestId, signedTransaction } = req.body as {
    quoteId: string;
    routeName: string;
    providerRequestId?: string;
    signedTransaction: string;
  };

  try {
    const result = await executeSunriseQuote({
      quoteId,
      routeName,
      providerRequestId,
      signedTransaction,
    });

    if (result.retryAfter) {
      res.setHeader("Retry-After", result.retryAfter);
    }

    return res.status(result.statusCode).json(result.payload);
  } catch (err) {
    return handleSunriseError(res, err, "Failed to execute Sunrise order");
  }
}

/**
 * GET /sunrise/orders?walletAddress=...&status=...&cursor=...
 * Lists a wallet's Sunrise RFQ order history.
 */
export async function getSunriseOrders(req: Request, res: Response) {
  const walletAddress = typeof req.query.walletAddress === "string" ? req.query.walletAddress.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status.trim() : undefined;
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor.trim() : undefined;

  if (!walletAddress) {
    return res.status(400).json({
      success: false,
      error: { code: "invalid_request", message: "walletAddress query parameter is required" },
    });
  }

  try {
    const owned = await assertWalletOwnedByUser(req.privyUserId, walletAddress);
    if (!owned) {
      return res.status(403).json({
        success: false,
        error: {
          code: "forbidden",
          message: "Forbidden: wallet does not belong to authenticated user",
        },
      });
    }

    const data = await listSunriseOrders({ walletAddress, status, cursor });
    return res.json({ success: true, data });
  } catch (err) {
    return handleSunriseError(res, err, "Failed to load Sunrise orders");
  }
}

/**
 * GET /sunrise/orders/:txHash
 * Looks up a specific Sunrise RFQ order by transaction signature.
 */
export async function getSunriseOrder(req: Request, res: Response) {
  const { txHash } = req.params;
  if (!txHash) {
    return res.status(400).json({
      success: false,
      error: { code: "invalid_request", message: "txHash parameter is required" },
    });
  }

  try {
    const data = await getSunriseOrderByTx(txHash);
    return res.json({ success: true, data });
  } catch (err) {
    return handleSunriseError(res, err, "Failed to load Sunrise order");
  }
}

