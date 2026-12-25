import express from "express";
import VanChuyenController from "../../controllers/vanChuyenController.js";
import { verifyToken } from "../../middleware/auth.js";
import { requireBody } from "../../middleware/validate.js";

const router = express.Router();

// Webhook công khai của hãng vận chuyển được khai báo trong routes/v1/index.ts (trước lớp phân quyền phòng ban).

router.use(verifyToken);

router.get("/tong-quan",      VanChuyenController.getTongQuan);
router.get("/calculate-fee",  VanChuyenController.calculateFee);
router.post("/push-carrier",  VanChuyenController.pushCarrier);
router.get("/",               VanChuyenController.list);
router.get("/:id",            VanChuyenController.getById);

router.post(
  "/",
  requireBody("ma_don_hang", "don_vi_van_chuyen"),
  VanChuyenController.create
);

router.put(
  "/:id/trang-thai",
  requireBody("trang_thai"),
  VanChuyenController.updateStatus
);


export default router;
