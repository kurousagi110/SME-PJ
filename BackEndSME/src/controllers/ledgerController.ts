import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { CHART_OF_ACCOUNTS, isPostableAccount } from "../config/chartOfAccounts.js";
import asyncHandler from "../middleware/asyncHandler.js";
import LedgerService from "../services/ledgerService.js";
import ApiError from "../utils/ApiError.js";
import { performedByOf } from "../utils/auditIdentity.js";
import { logAction } from "../utils/auditLogger.js";
import { sendSuccess } from "../utils/response.js";
import { journalQuerySchema, periodSchema } from "../validators/ledger.schema.js";

const actorOf = (req: Request): string => performedByOf(req).tai_khoan || "system";

function parseQuery<TOutput>(schema: ZodType<TOutput>, query: unknown): TOutput {
  const result = schema.safeParse(query);
  if (!result.success) throw ApiError.badRequest(result.error.issues[0].message, "VALIDATION_ERROR");
  return result.data;
}

export default class LedgerController {
  static accounts = asyncHandler(async (_req: Request, res: Response) => {
    const items = Object.entries(CHART_OF_ACCOUNTS).map(([tk, ten]) => ({ tk, ten, chi_tiet: isPostableAccount(tk) }));
    return sendSuccess(res, { items }, "Hệ thống tài khoản theo Thông tư 99/2025/TT-BTC");
  });

  static journal = asyncHandler(async (req: Request, res: Response) => {
    const { nam, thang, tk, page, limit } = parseQuery(journalQuerySchema, req.query);
    const data = await LedgerService.journal(nam, thang, { account: tk, page, limit });
    return sendSuccess(res, { ...data, page, limit }, "Lấy nhật ký chung thành công");
  });

  static trialBalance = asyncHandler(async (req: Request, res: Response) => {
    const { nam, thang } = parseQuery(periodSchema, req.query);
    return sendSuccess(res, await LedgerService.trialBalance(nam, thang), "Lấy bảng cân đối phát sinh thành công");
  });

  static sync = asyncHandler(async (req: Request, res: Response) => {
    const { nam, thang } = req.body;
    const report = await LedgerService.sync(nam, thang, actorOf(req));
    logAction("SYNC_LEDGER", "ledger", `${nam}-${thang}`, `Hạch toán tự động ${thang}/${nam}: ghi ${report.da_ghi}, xóa ${report.da_xoa}`, performedByOf(req), req.ip);
    return sendSuccess(res, report, `Đã hạch toán: ghi ${report.da_ghi}, xóa ${report.da_xoa} bút toán`);
  });

  static closeMonth = asyncHandler(async (req: Request, res: Response) => {
    const { nam, thang } = req.body;
    const entry = await LedgerService.closeMonth(nam, thang, actorOf(req));
    logAction("CLOSE_LEDGER_MONTH", "ledger", entry._id, entry.dien_giai, performedByOf(req), req.ip);
    return sendSuccess(res, entry, `Đã kết chuyển kỳ ${thang}/${nam}`);
  });

  static addManual = asyncHandler(async (req: Request, res: Response) => {
    const entry = await LedgerService.addManual(req.body, actorOf(req));
    logAction("CREATE_LEDGER_ENTRY", "ledger", entry._id, `Bút toán ${entry.so_chung_tu}: ${entry.dien_giai}`, performedByOf(req), req.ip);
    return sendSuccess(res, entry, `Đã ghi bút toán ${entry.so_chung_tu}`, 201);
  });

  static removeManual = asyncHandler(async (req: Request, res: Response) => {
    const entry = await LedgerService.removeManual(String(req.params.id));
    logAction(
      "DELETE_LEDGER_ENTRY", "ledger", entry._id, `Xóa bút toán ${entry.so_chung_tu}`,
      performedByOf(req), req.ip, { before: entry, severity: "warning" }
    );
    return sendSuccess(res, null, "Đã xóa bút toán");
  });
}
