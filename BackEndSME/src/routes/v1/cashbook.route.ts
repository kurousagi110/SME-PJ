import express from "express";
import SoQuyController from "../../controllers/soQuyController.js";
import { verifyToken, verifyFinanceManager } from "../../middleware/auth.js";
import { requireBody, validateBody } from "../../middleware/validate.js";
import PaymentController from "../../controllers/paymentController.js";
import { assignPaymentSchema } from "../../validators/payment.schema.js";
import { closePeriodSchema } from "../../validators/cashbook.schema.js";

const router = express.Router();

router.use(verifyToken);

/* ─── 1. Thống kê & danh sách ─── */
router.get("/tong-quan", SoQuyController.getTongQuan);
router.get("/cong-no",   SoQuyController.getCongNo);
router.get("/",          SoQuyController.list);
router.get("/ky-ke-toan", SoQuyController.listPeriods); // phải đứng trước "/:id"
router.get("/unmatched-payments", PaymentController.listUnmatched);
router.get("/:id",       SoQuyController.getById);

/* ─── 2. Tạo phiếu & Hủy phiếu ─── */
router.post(
  "/",
  requireBody("loai_phieu", "so_tien"),
  SoQuyController.create
);

router.put("/:id/huy", verifyFinanceManager, SoQuyController.cancel);

/* ─── 3. Quản lý kỳ kế toán & Chốt sổ ─── */
router.post("/ky-ke-toan/chot-so", verifyFinanceManager, validateBody(closePeriodSchema), SoQuyController.closePeriod);
router.post("/ky-ke-toan/:ky/mo-khoa", verifyFinanceManager, SoQuyController.reopenPeriod);

/* ─── 4. Đối soát tiền chuyển khoản chưa khớp ─── */
router.post(
  "/unmatched-payments/assign",
  verifyFinanceManager,
  validateBody(assignPaymentSchema),
  PaymentController.assignUnmatched
);

export default router;
