import { Router } from "express";
import { upsertUser, getUserReferral, updateUserReferralCode } from "../controllers/userController.js";
import { validateBody } from "../lib/validate.js";
import { UpsertUserSchema } from "../schemas/index.js";
import {
  requirePrivyAuth,
  requireMatchingBodyUser,
  requireMatchingParamUser,
} from "../middleware/privyAuth.js";

const router = Router();

router.post(
  "/upsert",
  requirePrivyAuth,
  validateBody(UpsertUserSchema),
  requireMatchingBodyUser("privyUserId"),
  upsertUser,
);
router.get(
  "/:privyUserId/referral",
  requirePrivyAuth,
  requireMatchingParamUser("privyUserId"),
  getUserReferral,
);
router.put(
  "/:privyUserId/referral",
  requirePrivyAuth,
  requireMatchingParamUser("privyUserId"),
  updateUserReferralCode,
);

export default router;
