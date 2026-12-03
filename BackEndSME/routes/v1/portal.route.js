import { Router } from "express";
import rateLimit from "express-rate-limit";
import PortalController from "../../controllers/portalController.js";

const router = Router();

// Dùng express-rate-limit (có tự động thu hồi bộ nhớ theo windowMs) thay vì Map tự viết
// để tránh rò rỉ bộ nhớ (OOM) khi bị quét từ nhiều IP khác nhau.
const portalRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 phút
  max: 30, // tối đa 30 lượt tra cứu / phút / IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Bạn thao tác quá nhanh, vui lòng thử lại sau 1 phút",
  },
});

router.get("/lookup", portalRateLimit, PortalController.lookup);

export default router;
