import { Router } from "express";
import {
  getPendingWithdrawals,
  createPendingWithdrawal,
  completePendingWithdrawal,
} from "../controllers/withdrawalController.js";
import { validateBody, validateQuery } from "../lib/validate.js";
import {
  CreateWithdrawalSchema,
  CompleteWithdrawalSchema,
  PendingWithdrawalsQuerySchema,
} from "../schemas/index.js";
import { requirePrivyAuth, requireMatchingBodyUser } from "../middleware/privyAuth.js";

const router = Router();

router.get("/pending", requirePrivyAuth, validateQuery(PendingWithdrawalsQuerySchema), getPendingWithdrawals);
router.post("/pending", requirePrivyAuth, validateBody(CreateWithdrawalSchema), requireMatchingBodyUser("privyUserId", false), createPendingWithdrawal);
router.post("/complete", requirePrivyAuth, validateBody(CompleteWithdrawalSchema), requireMatchingBodyUser("privyUserId"), completePendingWithdrawal);

export default router;
