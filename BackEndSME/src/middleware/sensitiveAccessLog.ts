import type { NextFunction, Request, Response } from "express";
import { logAction } from "../utils/auditLogger.js";
import type { UserRecord } from "../types/index.js";

/**
 * Ghi nhật ký khi một người XEM dữ liệu cá nhân nhạy cảm (lương, chấm công, hồ sơ) của người khác.
 * Phục vụ truy vết theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15. Không ghi nội dung dữ liệu.
 */
export function logSensitiveAccess(module: string, label: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== "GET") return next();

    const path = req.path;
    const subject = String(req.query.ma_nv || req.query.employee_id || req.params.id || "");
    res.on("finish", () => {
      const actor = req.user as (UserRecord & { ma_nv?: string }) | undefined;
      if (!actor?.tai_khoan || res.statusCode >= 400) return;
      const isSelf = subject !== "" && [String(actor._id), actor.ma_nv].includes(subject);
      if (isSelf) return;

      void logAction(
        "VIEW_SENSITIVE",
        module,
        subject || null,
        `${actor.ho_ten || actor.tai_khoan} xem ${label}${subject ? ` của ${subject}` : ""} (${path})`,
        { tai_khoan: actor.tai_khoan, ho_ten: actor.ho_ten || actor.tai_khoan },
        req.ip ?? null
      );
    });
    next();
  };
}
