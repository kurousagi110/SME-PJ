import type { Request, Response } from "express";
import asyncHandler from "../middleware/asyncHandler.js";
import { EInvoiceService } from "../services/einvoiceService.js";
import { performedByOf } from "../utils/auditIdentity.js";
import { logAction } from "../utils/auditLogger.js";
import { sendSuccess } from "../utils/response.js";

const actorOf = (req: Request): string => performedByOf(req).tai_khoan || "system";

export default class EInvoiceController {
  static getConfig = asyncHandler(async (_req: Request, res: Response) => {
    const [config, status] = await Promise.all([EInvoiceService.getConfig(), EInvoiceService.getAdapterStatus()]);
    return sendSuccess(res, { config, status }, "Lấy cấu hình hóa đơn điện tử thành công");
  });

  static saveConfig = asyncHandler(async (req: Request, res: Response) => {
    const config = await EInvoiceService.saveConfig(req.body, actorOf(req));
    logAction(
      "UPDATE_EINVOICE_CONFIG", "einvoice", "config",
      `Đổi cấu hình hóa đơn điện tử: ${config.provider} (${config.mode}), API ${config.baseUrl || "chưa đặt"}`,
      performedByOf(req), req.ip, { severity: "warning" }
    );
    return sendSuccess(res, config, "Đã lưu cấu hình hóa đơn điện tử");
  });

  static preview = asyncHandler(async (req: Request, res: Response) =>
    sendSuccess(res, EInvoiceService.renderSample(req.body), "Request mẫu, chưa gửi cho nhà cung cấp"));

  static list = asyncHandler(async (_req: Request, res: Response) => {
    const [pending, invoices] = await Promise.all([EInvoiceService.listPendingOrders(), EInvoiceService.listInvoices()]);
    return sendSuccess(res, { pending, invoices }, "Lấy danh sách hóa đơn điện tử thành công");
  });

  static issue = asyncHandler(async (req: Request, res: Response) => {
    const orderId = String(req.params.id);
    const result = await EInvoiceService.issueForOrder(orderId, req.body, actorOf(req));
    logAction(
      "ISSUE_EINVOICE", "order", orderId,
      result.isMock
        ? `Xem trước hóa đơn đơn ${result.invoice.orderCode}`
        : `Xuất hóa đơn số ${result.invoiceNumber} cho đơn ${result.invoice.orderCode}`,
      performedByOf(req), req.ip
    );
    return sendSuccess(
      res, result,
      result.isMock ? "Đã tạo bản xem trước, chưa có giá trị pháp lý" : `Đã phát hành hóa đơn số ${result.invoiceNumber}`
    );
  });

  static resolve = asyncHandler(async (req: Request, res: Response) => {
    const orderId = String(req.params.id);
    await EInvoiceService.resolve(orderId, req.body, actorOf(req));
    logAction(
      "RESOLVE_EINVOICE", "order", orderId, `Xác nhận kết quả hóa đơn: ${JSON.stringify(req.body)}`,
      performedByOf(req), req.ip, { severity: "warning" }
    );
    return sendSuccess(res, null, "Đã cập nhật kết quả hóa đơn");
  });
}
