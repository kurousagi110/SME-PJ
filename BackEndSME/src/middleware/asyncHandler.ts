import type { Request, Response, NextFunction, RequestHandler } from "express";
import type { AsyncRouteHandler } from "../types/index.js";

/**
 * asyncHandler — bọc route handler bất đồng bộ để tự động chuyển mọi ngoại lệ
 * (bao gồm ApiError) về global errorHandler qua next(err).
 */
export default function asyncHandler<TReq extends Request = Request>(
  fn: AsyncRouteHandler<TReq>
): RequestHandler {
  return function asyncRouteHandler(req: Request, res: Response, next: NextFunction): void {
    Promise.resolve(fn(req as TReq, res, next)).catch(next);
  };
}
