import type { Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import jwt from "jsonwebtoken";

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Tính hạn mức theo từng người dùng khi có JWT hợp lệ, ngược lại theo IP. Nếu chỉ theo IP, cả văn phòng
 * dùng chung một đường mạng sẽ chia nhau một hạn mức. JWT giả không qua được verify nên vẫn tính theo IP.
 */
export function rateLimitKey(req: Request): string {
  const token = req.headers.authorization?.split(" ")[1];
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "");
      if (typeof decoded === "object" && decoded.uid) return `user:${decoded.uid}`;
    } catch {
      // Token sai/hết hạn: tính theo IP
    }
  }
  return ipKeyGenerator(req.ip ?? "unknown");
}

const tooMany = (message: string) => ({ success: false, message });

export const globalLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: Number(process.env.RATE_LIMIT_MAX) || 1000,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  message: tooMany("Quá nhiều yêu cầu, vui lòng thử lại sau."),
});

/** Chống dò mật khẩu: chỉ đếm lần thất bại để nhân viên đăng nhập đúng không bị khóa lây. */
export const loginLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: Number(process.env.RATE_LIMIT_AUTH_MAX) || 20,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: tooMany("Quá nhiều lần đăng nhập, vui lòng thử lại sau."),
});

/** Refresh diễn ra mỗi 15 phút cho mỗi phiên nên cần hạn mức riêng, không dùng chung với đăng nhập. */
export const refreshLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: Number(process.env.RATE_LIMIT_REFRESH_MAX) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: tooMany("Quá nhiều yêu cầu làm mới phiên, vui lòng thử lại sau."),
});
