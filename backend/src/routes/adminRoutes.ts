import { Router } from "express";
import {
  getDashboardStats,
  getUsersList,
  getNotificationAudience,
  sendAdminBroadcast,
} from "../controllers/adminController.js";
import { cacheResponse } from "../lib/responseCache.js";
import { requireAdmin } from "../middleware/adminAuth.js";

const router = Router();

router.use(requireAdmin);

router.get("/stats", cacheResponse(30_000), getDashboardStats);
router.get("/users", cacheResponse(30_000), getUsersList);
router.get("/notifications/audience", getNotificationAudience);
router.post("/notifications/broadcast", sendAdminBroadcast);

export default router;
