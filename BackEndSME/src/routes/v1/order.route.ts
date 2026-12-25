// Refactored: 2026-04-02 | Issues fixed: R1, R2, R3, R4 | Phase 2 – Routes v1
// R1: Mounted under /api/v1/don-hang
// R3: Removed inline anonymous middleware that mutated req.body/req.query → named middleware functions
// R4: POST /:id/status → PATCH | POST /:id/restore → PATCH

import EInvoiceController from "../../controllers/eInvoiceController.js";
import { validateBody } from "../../middleware/validate.js";
import { issueInvoiceSchema } from "../../validators/einvoice.schema.js";
import express from "express";
import DonHangController from "../../controllers/donHangControllers.js";
import {
  verifyToken,
  verifyAdmin,
  verifyApprover,
  verifyOrderStatusApprover,
  verifyProductionManager,
} from "../../middleware/auth.js";

const router = express.Router();

/* ─── R3 fix: named functions instead of inline anonymous middleware ─── */
function setLoaiSale(req, _res, next)           { req.body = { ...(req.body || {}), loai_don: "sale" };             next(); }
function setLoaiProdReceipt(req, _res, next)    { req.body = { ...(req.body || {}), loai_don: "prod_receipt" };     next(); }
function setLoaiPurchaseReceipt(req, _res, next){ req.body = { ...(req.body || {}), loai_don: "purchase_receipt" }; next(); }
function filterProdReceipt(req, _res, next)     { req.query = { ...(req.query || {}), loai_don: "prod_receipt" };   next(); }

/* ─── 3 LOẠI CHỨNG TỪ ───
 * SECURITY / WORKFLOW: each order type requires its own role:
 *   • sale: any authenticated user can draft a sale order (sales staff /
 *     floor workers). Once created, status transitions are gated by
 *     verifyApprover (PATCH /:id/status).
 *   • prod_receipt: Trưởng xưởng + Admin — these orders reduce material
 *     stock atomically and represent production output. Floor workers
 *     must not be able to inject finished-goods receipts.
 *   • purchase_receipt: Thủ kho + Admin — these orders raise material
 *     stock and record supplier cost. Locking to approver role matches
 *     the existing `verifyApprover` policy used for stock-adjust approval.
 */
router.post("/sales",               verifyToken, setLoaiSale,             DonHangController.create);
router.post("/pos",                 verifyToken, setLoaiSale,             DonHangController.createPOS);
router.post("/validate-coupon",     verifyToken,                          DonHangController.validateCoupon);
router.post("/smart-cart-insights", verifyToken,                          DonHangController.getSmartCartInsights);
router.post("/receipts/production", verifyToken, verifyProductionManager, setLoaiProdReceipt,      DonHangController.create);
router.post("/receipts/purchase",   verifyToken, verifyApprover,          setLoaiPurchaseReceipt,   DonHangController.create);

/* ─── PRODUCTION RECEIPT LIST & NEEDS ─── */
router.get("/receipts/production",          verifyToken, filterProdReceipt, DonHangController.list);
router.get("/receipts/production/:id/needs", verifyToken, DonHangController.productionNeeds);

/* ─── API gốc (POST / = sale) ─── */
router.post("/", verifyToken, DonHangController.create);

/* ─── LIST / GET ─── */
router.get("/",               verifyToken, DonHangController.list);
router.get("/code/:ma_dh",    verifyToken, DonHangController.getByCode);
router.get("/stats/revenue",  verifyToken, DonHangController.revenueStats);
router.get("/:id",            verifyToken, DonHangController.getById);

/* ─── ITEMS & GIÁ (write paths — chỉ admin) ─── */
router.put("/:id/items",    verifyToken, verifyAdmin, DonHangController.updateItems);
router.post("/:id/items",   verifyToken, verifyAdmin, DonHangController.addItem);
router.delete("/:id/items", verifyToken, verifyAdmin, DonHangController.removeItem);

router.post("/:id/discount",     verifyToken, verifyAdmin, DonHangController.applyDiscount);
router.post("/:id/tax",          verifyToken, verifyAdmin, DonHangController.applyTax);
router.post("/:id/shipping-fee", verifyToken, verifyAdmin, DonHangController.setShippingFee);

router.post("/:id/payment",          verifyToken, verifyAdmin, DonHangController.updatePayment);
router.post("/:id/thanh-toan-mua",   verifyToken, verifyApprover, DonHangController.thanhToanDonMua);
router.patch("/:id/note",            verifyToken, verifyAdmin, DonHangController.updateNote);

/* ─── TRẠNG THÁI (Approver / Trưởng phòng KD / Trưởng xưởng + Admin — duyệt phiếu) ─── */
router.patch("/:id/status", verifyToken, verifyOrderStatusApprover, DonHangController.updateStatus);

/* ─── XOÁ / KHÔI PHỤC — chỉ admin ─── */
router.delete("/:id",        verifyToken, verifyAdmin, DonHangController.softDelete);
router.patch("/:id/restore", verifyToken, verifyAdmin, DonHangController.restore);
router.delete("/:id/hard",   verifyToken, verifyAdmin, DonHangController.hardDelete);

/* ─── WORKFLOW HANDOVERS & COMMENTS ─── */
router.post("/:id/chuyen-san-xuat",   verifyToken, DonHangController.chuyenSangSanXuat);
router.post("/:id/ban-giao-kho",      verifyToken, verifyApprover, DonHangController.banGiaoNhapKho);
router.post("/:id/chuyen-van-chuyen", verifyToken, DonHangController.chuyenSangVanChuyen);
router.post("/:id/comments",          verifyToken, DonHangController.themBinhLuan);
router.post("/:id/e-invoice",         verifyToken, verifyApprover, validateBody(issueInvoiceSchema), EInvoiceController.issue);

export default router;

