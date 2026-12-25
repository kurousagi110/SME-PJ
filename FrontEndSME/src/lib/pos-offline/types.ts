import type { PosCheckoutPayload, PosCheckoutResponse, PosProductItem } from "@/app/actions/pos";

/**
 * - done: server đã ghi nhận.
 * - rejected: server trả lời và từ chối (hết hàng, khóa sổ...), gửi lại y nguyên cũng vô ích.
 * - unreachable: không rõ server đã nhận hay chưa; gửi lại với cùng mã đơn là an toàn.
 * - unauthenticated: hết phiên đăng nhập, chưa ghi gì.
 */
export type CheckoutOutcome =
  | { kind: "done"; data: PosCheckoutResponse }
  | { kind: "rejected"; message: string }
  | { kind: "unreachable" }
  | { kind: "unauthenticated" };

export interface PosCashier {
  id: string;
  name: string;
}

export interface QueuedOrder {
  /** Mã duy nhất tạo trên máy, cũng là khóa chống ghi trùng ở server. */
  id: string;
  tempCode: string;
  payload: PosCheckoutPayload;
  total: number;
  soldAt: string;
  cashier: PosCashier;
  status: "pending" | "rejected";
  error: string | null;
}

/** Bản chụp đủ để mở lại quầy khi mất mạng. Không lưu giá vốn hay thông tin khách hàng. */
export interface PosSnapshot {
  products: PosProductItem[];
  cashier: PosCashier;
  savedAt: string;
}
