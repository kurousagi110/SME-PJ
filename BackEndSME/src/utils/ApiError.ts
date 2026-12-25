/**
 * Lớp lỗi nghiệp vụ chuẩn (Operational Error).
 * Controllers và Services throw ApiError thay vì Error thuần để global errorHandler
 * phân biệt rõ lỗi nghiệp vụ với lỗi hệ thống ngoài ý muốn.
 */
export default class ApiError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;
  public readonly isOperational: boolean;
  public readonly data: unknown;

  constructor(
    message: string,
    statusCode = 500,
    errorCode = "INTERNAL_ERROR",
    isOperational = true,
    data: unknown = null
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.isOperational = isOperational;
    this.data = data;
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(
    message = "Dữ liệu không hợp lệ",
    errorCode = "BAD_REQUEST",
    data: unknown = null
  ): ApiError {
    return new ApiError(message, 400, errorCode, true, data);
  }

  static unauthorized(
    message = "Chưa xác thực",
    errorCode = "UNAUTHORIZED"
  ): ApiError {
    return new ApiError(message, 401, errorCode);
  }

  static forbidden(
    message = "Không có quyền truy cập",
    errorCode = "FORBIDDEN"
  ): ApiError {
    return new ApiError(message, 403, errorCode);
  }

  static notFound(
    message = "Không tìm thấy",
    errorCode = "NOT_FOUND"
  ): ApiError {
    return new ApiError(message, 404, errorCode);
  }

  static conflict(
    message = "Dữ liệu đã tồn tại",
    errorCode = "CONFLICT"
  ): ApiError {
    return new ApiError(message, 409, errorCode);
  }

  static internal(
    message = "Lỗi máy chủ nội bộ",
    errorCode = "INTERNAL_ERROR"
  ): ApiError {
    return new ApiError(message, 500, errorCode, false);
  }

  static serviceUnavailable(
    message = "Dịch vụ tạm thời không khả dụng",
    errorCode = "SERVICE_UNAVAILABLE"
  ): ApiError {
    return new ApiError(message, 503, errorCode);
  }

  static validationError(
    message: string,
    errorCode = "VALIDATION_ERROR",
    data: unknown = null
  ): ApiError {
    return new ApiError(message, 400, errorCode, true, data);
  }
}
