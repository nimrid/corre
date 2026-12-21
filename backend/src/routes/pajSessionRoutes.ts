import { Router } from "express";
import { getPajSession, upsertPajSession } from "../controllers/pajSessionController.js";
import { validateBody } from "../lib/validate.js";
import { UpsertPajSessionSchema } from "../schemas/index.js";
import { requirePrivyAuth, requireMatchingParamUser } from "../middleware/privyAuth.js";

const router = Router();

router.get("/:privyUserId", requirePrivyAuth, requireMatchingParamUser("privyUserId"), getPajSession);
router.put("/:privyUserId", requirePrivyAuth, requireMatchingParamUser("privyUserId"), validateBody(UpsertPajSessionSchema), upsertPajSession);

export default router;
