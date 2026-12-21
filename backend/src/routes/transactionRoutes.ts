import { Router } from "express";
import { getTransactions, createTransaction } from "../controllers/transactionController.js";
import { getOnchainTransactions, getArcOnchainTransactions } from "../controllers/onchainTransactionController.js";
import { validateBody } from "../lib/validate.js";
import { cacheResponse } from "../lib/responseCache.js";
import { CreateTransactionSchema } from "../schemas/index.js";
import {
  requirePrivyAuth,
  requireMatchingBodyUser,
  requireMatchingParamUser,
} from "../middleware/privyAuth.js";

const router = Router();

// On-chain USDC transfer history (Arc via Alchemy or Solana via Helius) — cache for 30s
// MUST be before the catch-all /:privyUserId route
router.get(
  "/onchain/arc/:walletAddress",
  requirePrivyAuth,
  cacheResponse(30_000, (req) => `${req.privyUserId ?? "anon"}:${req.originalUrl}`),
  getArcOnchainTransactions,
);
router.get(
  "/onchain/:walletAddress",
  requirePrivyAuth,
  cacheResponse(30_000, (req) => `${req.privyUserId ?? "anon"}:${req.originalUrl}`),
  getOnchainTransactions,
);

// Cache history for 30s — data only changes when the user makes a new tx
router.get("/:privyUserId", requirePrivyAuth, requireMatchingParamUser("privyUserId"), cacheResponse(30_000), getTransactions);
router.post("/", requirePrivyAuth, validateBody(CreateTransactionSchema), requireMatchingBodyUser("privyUserId"), createTransaction);

export default router;
