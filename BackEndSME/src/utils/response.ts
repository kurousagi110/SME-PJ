import type { Response } from "express";
import type { ApiErrorBody, ApiSuccessBody, PaginationMeta } from "../types/index.js";

/**
 * Gửi phản hồi thành công chuẩn hóa cho toàn bộ API.
 */
export function sendSuccess<TData = unknown>(
  res: Response,
  data: TData = null as TData,
  message = "Thành công",
  statusCode = 200,
  pagination: PaginationMeta | null = null
): Response {
  const body: ApiSuccessBody<TData> = { success: true, message, data };
  if (pagination) {
    body.pagination = pagination;
  }
  return res.status(statusCode).json(body);
}

/**
 * Gửi phản hồi lỗi chuẩn hóa.
 */
export function sendError(
  res: Response,
  message = "Lỗi máy chủ",
  errorCode = "INTERNAL_ERROR",
  statusCode = 500
): Response {
  const body: ApiErrorBody = {
    success: false,
    message,
    errorCode,
    statusCode,
  };
  return res.status(statusCode).json(body);
}

/**
 * Tạo metadata phân trang chuẩn cho các endpoint danh sách.
 */
export function buildPagination(
  page: number | string,
  limit: number | string,
  total: number | string
): PaginationMeta {
  const numericPage = Number(page);
  const numericLimit = Number(limit);
  const numericTotal = Number(total);

  return {
    page: numericPage,
    limit: numericLimit,
    total: numericTotal,
    totalPages: Math.ceil(numericTotal / numericLimit) || 1,
  };
}
