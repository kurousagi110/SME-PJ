import type { Request, Response, NextFunction } from "express";
import logger from "../utils/logger.js";

/**
 * Middleware ghi log có cấu trúc cho mọi HTTP request sau khi hoàn tất phản hồi.
 */
export default function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const startHrTime = process.hrtime.bigint();

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startHrTime) / 1_000_000;

    const forwarded = req.headers["x-forwarded-for"];
    const forwardedIp =
      typeof forwarded === "string"
        ? forwarded.split(",")[0]?.trim()
        : Array.isArray(forwarded)
          ? forwarded[0]?.trim()
          : undefined;

    const ip =
      req.headers["x-real-ip"] ||
      forwardedIp ||
      req.ip ||
      req.socket?.remoteAddress ||
      "-";

    const level =
      res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";

    logger[level]("HTTP", {
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      ip,
      duration: `${durationMs.toFixed(1)}ms`,
    });
  });

  next();
}
