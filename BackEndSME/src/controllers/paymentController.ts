// @ts-nocheck — Pending incremental strict-type hardening
import asyncHandler from "../middleware/asyncHandler.js";
import { sendSuccess } from "../utils/response.js";
import ApiError from "../utils/ApiError.js";
import { PaymentService } from "../services/paymentService.js";
import DonHangDAO from "../models/donHangDAO.js";
import PaymentWebhookService from "../services/paymentWebhookService.js";
import { paymentWebhookSchema, toIncomingPayment } from "../validators/payment.schema.js";
import { getIO, notifyDepartment } from "../utils/socketManager.js";
import logger from "../utils/logger.js";
import { logAction } from "../utils/auditLogger.js";
import { performedByOf } from "../utils/auditIdentity.js";
import { timingSafeEqualStrings } from "../utils/securityHelpers.js";

export default class PaymentController {
  /**
   * Sinh mã VietQR kèm thông tin đơn hàng
   * GET /api/v1/payments/vietqr?orderCode=DH-xxx&amount=100000
   */
  static generateQR = asyncHandler(async (req, res) => {
    const { orderCode, amount } = req.query;

    if (!orderCode) {
      throw ApiError.badRequest("Thiếu mã đơn hàng (orderCode)");
    }

    let targetAmount = Number(amount) || 0;

    // Nếu không truyền amount, tự động tra cứu từ đơn hàng
    if (!targetAmount) {
      const order = await DonHangDAO.getByCode(orderCode);
      if (order && !order.error) {
        targetAmount = order.tong_tien || 0;
      }
    }

    const qrData = PaymentService.generateVietQR({
      orderCode,
      amount: targetAmount,
    });
    if (!qrData) {
      throw ApiError.conflict(
        "Chưa khai tài khoản nhận tiền. Vào Cấu hình hệ thống, mục Doanh nghiệp & VietQR để nhập số tài khoản của cửa hàng.",
        "VIETQR_NOT_CONFIGURED"
      );
    }

    return sendSuccess(res, qrData, "Tạo mã VietQR thành công");
  });

  /**
   * Webhook xử lý biến động số dư từ SePAY / Casso / Ngân hàng
   * POST /api/v1/payments/webhook
   */
  static handleWebhook = asyncHandler(async (req, res) => {
    const payload = req.body || {};
    logger.info("[Payment Webhook] Nhận thông báo giao dịch", { payload });

    // 1. Xác thực Webhook Secret (Fail-closed trong production nếu thiếu PAYMENT_WEBHOOK_SECRET)
    const configuredSecret = process.env.PAYMENT_WEBHOOK_SECRET || "";
    if (!configuredSecret) {
      if (process.env.NODE_ENV === "production") {
        logger.error("[Payment Webhook] Từ chối vì chưa cấu hình PAYMENT_WEBHOOK_SECRET trong production");
        throw ApiError.serviceUnavailable("Cổng webhook thanh toán chưa được cấu hình khóa bảo mật");
      }
    } else {
      const incomingSecret = String(
        req.headers["x-api-key"] ||
          req.headers["authorization"]?.replace(/^Bearer\s+|^Apikey\s+/i, "") ||
          req.query?.secret ||
          ""
      );

      if (!timingSafeEqualStrings(incomingSecret, configuredSecret)) {
        logger.warn("[Payment Webhook] Từ chối truy cập do sai secret/token");
        throw ApiError.unauthorized("Chữ ký hoặc mã khóa webhook không hợp lệ", "INVALID_WEBHOOK_SECRET");
      }
    }

    const parsed = paymentWebhookSchema.safeParse(payload);
    if (!parsed.success) {
      throw ApiError.badRequest("Payload webhook thanh toán không hợp lệ", "VALIDATION_ERROR", parsed.error.issues);
    }
    const payment = toIncomingPayment(parsed.data);
    if (!payment) {
      return sendSuccess(res, { processed: false, reason: "Không phải giao dịch tiền vào" });
    }

    const outcome = await PaymentWebhookService.process(payment);

    if (outcome.status === "duplicate") {
      return sendSuccess(res, {
        processed: true,
        idempotent: true,
        message: "Giao dịch đã được ghi nhận trước đó",
        orderCode: outcome.targetCode,
      });
    }

    if (outcome.status === "unmatched") {
      const reason = PaymentWebhookService.describeReason(outcome.reason);
      logger.warn("[Payment Webhook] Đưa vào danh sách chờ đối soát", { transId: payment.transId, reason });
      notifyDepartment("ke_toan", {
        type: "PAYMENT_UNMATCHED",
        title: "Khoản tiền cần đối soát",
        message: `Nhận ${payment.amount.toLocaleString("vi-VN")} đ (GD: ${payment.transId}): ${reason}`,
        lien_ket: "/cashbook",
      });
      return sendSuccess(res, { processed: false, reason });
    }

    PaymentController.announcePayment(outcome, payment.transId);
    logAction(
      "PAYMENT_WEBHOOK_RECEIVED",
      "payments",
      outcome.targetId,
      `Nhận ${outcome.amount.toLocaleString("vi-VN")} đ cho ${outcome.targetCode} (GD: ${payment.transId}, phiếu thu ${outcome.receiptCode})`,
      { tai_khoan: "system_payment", ho_ten: "Cổng Thanh Toán Tự Động" },
      req.ip
    );

    return sendSuccess(
      res,
      {
        processed: true,
        type: outcome.type,
        orderCode: outcome.targetCode,
        amount: outcome.amount,
        isFullPaid: outcome.isFullPaid,
        surplus: outcome.surplus,
        allocations: outcome.allocations,
        phieuThu: outcome.receiptCode,
      },
      "Xử lý thanh toán webhook thành công"
    );
  });

  /** GET /api/v1/cashbook/unmatched-payments — Các khoản tiền vào chưa khớp chứng từ */
  static listUnmatched = asyncHandler(async (req, res) => {
    const status = req.query.status === "resolved" ? "resolved" : "pending";
    const items = await PaymentWebhookService.listUnmatched(status);
    return sendSuccess(res, { items }, "Lấy danh sách khoản tiền chờ đối soát thành công");
  });

  /** POST /api/v1/cashbook/unmatched-payments/assign — Gán khoản tiền vào đơn hàng/hợp đồng */
  static assignUnmatched = asyncHandler(async (req, res) => {
    const { id, ma_chung_tu } = req.body;
    const outcome = await PaymentWebhookService.assignUnmatched(id, ma_chung_tu, req.user);
    PaymentController.announcePayment(outcome, id);
    logAction(
      "PAYMENT_ASSIGNED",
      "payments",
      outcome.targetId,
      `Đối soát ${outcome.amount.toLocaleString("vi-VN")} đ vào ${outcome.targetCode} (phiếu thu ${outcome.receiptCode})`,
      performedByOf(req),
      req.ip
    );
    return sendSuccess(res, outcome, `Đã ghi nhận thanh toán cho ${outcome.targetCode}`);
  });

  static announcePayment(outcome, transId) {
    try {
      getIO().emit("payment:success", {
        ...(outcome.type === "order" ? { orderId: outcome.targetId } : { contractId: outcome.targetId }),
        orderCode: outcome.targetCode,
        amount: outcome.amount,
        transId,
        isFullPaid: outcome.isFullPaid,
        timestamp: new Date(),
      });
      getIO().emit("thong_bao_moi", {
        tieu_de: outcome.isFullPaid ? "Thanh toán thành công!" : "Đã nhận thanh toán một phần",
        noi_dung: `${outcome.targetCode} vừa nhận ${outcome.amount.toLocaleString("vi-VN")} đ qua ngân hàng.`,
        loai: "thanh_toan",
      });
    } catch (e) {
      logger.warn("[Payment] Không thể gửi socket notification", { error: e.message });
    }
  }
}
