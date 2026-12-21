import { Router } from "express";
import { getSavingsActivity, createSavingsActivity } from "../controllers/transactionController.js";
import { validateBody } from "../lib/validate.js";
import { cacheResponse } from "../lib/responseCache.js";
import { CreateSavingsSchema } from "../schemas/index.js";
import {
  requirePrivyAuth,
  requireMatchingBodyUser,
  requireMatchingParamUser,
} from "../middleware/privyAuth.js";

const router = Router();

router.get("/:privyUserId", requirePrivyAuth, requireMatchingParamUser("privyUserId"), cacheResponse(30_000), getSavingsActivity);
router.post("/", requirePrivyAuth, validateBody(CreateSavingsSchema), requireMatchingBodyUser("privyUserId"), createSavingsActivity);

export default router;
