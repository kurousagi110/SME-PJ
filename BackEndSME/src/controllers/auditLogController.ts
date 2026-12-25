// @ts-nocheck — Pending incremental strict-type hardening
import asyncHandler from "../middleware/asyncHandler.js";
import { sendSuccess, buildPagination } from "../utils/response.js";
import { escapeSafeRegexPattern } from "../utils/securityHelpers.js";
import { getDepartmentAuditScope } from "../utils/permissions.js";

let col = null;

/**
 * Called once after MongoDB connects (in index.js).
 */
export function injectAuditLogControllerDB(conn) {
  if (col) return;
  const dbName = process.env.SME_DB_NAME || process.env.DB_NAME;
  col = conn.db(dbName).collection("audit_log");
}

export default class AuditLogController {
  /**
   * GET /api/v1/audit-log
   * Query params: action, module, tai_khoan, page, limit
   * Access: verifyAdmin only
   */
  static list = asyncHandler(async (req, res) => {
    const { action, module, tai_khoan, severity, q, page = 1, limit = 20 } = req.query;

    const filter = {};
    if (action)     filter.action             = action;
    if (tai_khoan)  filter["user.tai_khoan"] = tai_khoan;
    if (severity)   filter.severity           = severity;

    // Cách ly Nhật ký theo phòng ban:
    // - Admin & Giám đốc (allowedModules === null): xem toàn bộ hệ thống.
    // - Trưởng phòng: chỉ xem log thuộc các module của phòng ban mình.
    const allowedModules = getDepartmentAuditScope(req.user);
    if (allowedModules !== null) {
      if (module) {
        const reqMod = String(module);
        filter.module = allowedModules.includes(reqMod) ? reqMod : "__FORBIDDEN_MODULE__";
      } else {
        filter.module = { $in: allowedModules };
      }
    } else if (module) {
      filter.module = module;
    }
    if (q && String(q).trim()) {
      const safeQ = escapeSafeRegexPattern(q);
      const regex = { $regex: safeQ, $options: "i" };
      filter.$or = [
        { description: regex },
        { module: regex },
        { action: regex },
        { target_id: regex },
        { "user.ho_ten": regex },
        { "user.tai_khoan": regex },
      ];
    }

    const pageNum  = Math.max(1, Number(page)  || 1);
    const limitNum = Math.max(1, Math.min(Number(limit) || 20, 100));
    const skip     = (pageNum - 1) * limitNum;

    const [items, total] = await Promise.all([
      col.find(filter).sort({ created_at: -1 }).skip(skip).limit(limitNum).toArray(),
      col.countDocuments(filter),
    ]);

    const pagination = buildPagination(pageNum, limitNum, total);
    return sendSuccess(res, items, "Lấy audit log thành công", 200, pagination);
  });
}
