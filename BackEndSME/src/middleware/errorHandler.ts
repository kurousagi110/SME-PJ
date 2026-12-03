import type { Request, Response, NextFunction } from "express";
import ApiError from "../utils/ApiError.js";
import logger from "../utils/logger.js";
import type { ApiErrorBody } from "../types/index.js";

interface ExtendedError extends Error {
  statusCode?: number;
  errorCode?: string;
  isOperational?: boolean;
  data?: unknown;
  code?: number | string;
  keyValue?: Record<string, unknown>;
}

const isDev = process.env.NODE_ENV !== "production";

/**
 * Global Express error handler — đăng ký cuối cùng trong server.ts.
 */
export default function errorHandler(
  err: ExtendedError,
  req: Request,
  res: Response,
  _next: NextFunction
): Response {
  const logMeta: Record<string, unknown> = {
    method: req.method,
    url: req.originalUrl,
    status: err.statusCode || 500,
    ...(isDev && err.stack ? { stack: err.stack } : {}),
  };

  if (err instanceof ApiError && err.isOperational) {
    logger.warn(`[errorHandler] ${err.message}`, logMeta);
  } else {
    logger.error(`[errorHandler] ${err.message || err}`, logMeta);
  }

  if (err instanceof ApiError) {
    const body: ApiErrorBody = {
      success: false,
      message: err.message,
      errorCode: err.errorCode,
      statusCode: err.statusCode,
    };
    if (err.data != null) body.data = err.data;
    return res.status(err.statusCode).json(body);
  }

  if (err.name === "TokenExpiredError") {
    return res.status(401).json({
      success: false,
      message: "Token đã hết hạn",
      errorCode: "TOKEN_EXPIRED",
      statusCode: 401,
    });
  }

  if (err.name === "JsonWebTokenError") {
    return res.status(401).json({
      success: false,
      message: "Token không hợp lệ",
      errorCode: "TOKEN_INVALID",
      statusCode: 401,
    });
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {}).join(", ") || "field";
    return res.status(409).json({
      success: false,
      message: `Dữ liệu đã tồn tại: ${field}`,
      errorCode: "DUPLICATE_KEY",
      statusCode: 409,
    });
  }

  if (err.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      message: err.message,
      errorCode: "VALIDATION_ERROR",
      statusCode: 400,
    });
  }

  const message = isDev ? err.message : "Lỗi máy chủ nội bộ";
  return res.status(500).json({
    success: false,
    message,
    errorCode: "INTERNAL_ERROR",
    statusCode: 500,
  });
}
