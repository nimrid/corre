import { Router } from "express";
import rateLimit from "express-rate-limit";
import { checkGasSponsorship, getGasSponsorshipStats, sponsorTransaction } from "../controllers/gasSponsorshipController.js";
import { validateBody } from "../lib/validate.js";
import { cacheResponse } from "../lib/responseCache.js";
import { GasSponsorshipCheckSchema } from "../schemas/index.js";
import { requirePrivyAuth, requireMatchingBodyUser } from "../middleware/privyAuth.js";
import { requireAdmin } from "../middleware/adminAuth.js";

const router = Router();

// Stricter per-IP limit as a defense-in-depth guard against fee-payer draining.
const sponsorLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sponsorship requests. Please slow down." },
});

router.post("/check", requirePrivyAuth, validateBody(GasSponsorshipCheckSchema), requireMatchingBodyUser("privyUserId"), checkGasSponsorship);
// Stats endpoint hits 3 DB queries per call — cache for 60s (monitoring dashboard)
router.get("/stats", requireAdmin, cacheResponse(60_000), getGasSponsorshipStats);
router.post("/sponsor-transaction", requirePrivyAuth, sponsorLimiter, sponsorTransaction);

export default router;
