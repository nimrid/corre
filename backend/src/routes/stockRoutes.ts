import { Router } from "express";
import {
  getStockHistory,
  getStockHoldings,
  createStockPurchase,
  createStockSale,
} from "../controllers/stockController.js";
import { validateBody } from "../lib/validate.js";
import { cacheResponse } from "../lib/responseCache.js";
import { StockTradeSchema } from "../schemas/index.js";
import {
  requirePrivyAuth,
  requireMatchingBodyUser,
  requireMatchingParamUser,
} from "../middleware/privyAuth.js";

const router = Router();

// History changes only on trades; write handlers call invalidateCache()
router.get("/history/:privyUserId", requirePrivyAuth, requireMatchingParamUser("privyUserId"), cacheResponse(30_000), getStockHistory);
// Holdings are kept in a summary table — still short-cache for safety
router.get("/holdings/:privyUserId", requirePrivyAuth, requireMatchingParamUser("privyUserId"), cacheResponse(10_000), getStockHoldings);
router.post("/purchases", requirePrivyAuth, validateBody(StockTradeSchema), requireMatchingBodyUser("privyUserId"), createStockPurchase);
router.post("/sales", requirePrivyAuth, validateBody(StockTradeSchema), requireMatchingBodyUser("privyUserId"), createStockSale);

export default router;
