import { Router } from "express";
import {
  getSunriseTokens,
  getSunriseTokenDetails,
  createSunriseQuote,
  executeSunriseOrder,
  getSunriseOrders,
  getSunriseOrder,
} from "../controllers/sunriseController.js";
import { validateBody } from "../lib/validate.js";
import { cacheResponse } from "../lib/responseCache.js";
import { SunriseQuoteSchema, SunriseExecuteSchema } from "../schemas/index.js";
import { requirePrivyAuth } from "../middleware/privyAuth.js";

const router = Router();

// Token catalog & fundamentals (cached for 60s on Express + inside sunriseService)
router.get("/tokens", cacheResponse(60_000), getSunriseTokens);
router.get("/tokens/:mint", cacheResponse(60_000), getSunriseTokenDetails);

// RFQ Quote & Execute (never cached)
router.post("/quotes", requirePrivyAuth, validateBody(SunriseQuoteSchema), createSunriseQuote);
router.post("/execute", requirePrivyAuth, validateBody(SunriseExecuteSchema), executeSunriseOrder);

// Order history & status lookup
router.get("/orders", requirePrivyAuth, getSunriseOrders);
router.get("/orders/:txHash", requirePrivyAuth, getSunriseOrder);

export default router;

