"use server";

import { http } from "@/lib/http";

export interface PosProductItem {
  _id: string;
  ma_sp: string;
  ten_sp: string;
  don_vi?: string;
  don_gia?: number;
  gia_ban?: number;
  so_luong?: number;
  hinh_anh?: string;
  mo_ta?: string;
  danh_muc?: string;
  loai?: string;
}

export interface PosOrderItemPayload {
  san_pham_id: string;
  ma_sp: string;
  ten_sp: string;
  don_gia: number;
  so_luong: number;
  thanh_tien: number;
  don_vi?: string;
  loai_hang?: "san_pham";
}

export interface PosCheckoutPayload {
  khach_hang_ten: string;
  so_dien_thoai?: string;
  san_pham: PosOrderItemPayload[];
  giam_gia?: number;
  coupon_code?: string;
  loyalty_points_redeem?: number;
  thue_rate?: number;
  phi_vc?: number;
  phuong_thuc_tt?: "tien_mat" | "chuyen_khoan";
  tien_khach_dua?: number;
  ghi_chu?: string;
  /** Mã duy nhất tạo trên máy; gửi lại cùng mã không tạo đơn thứ hai. */
  client_order_id?: string;
  /** Giờ bán thật, chỉ gửi khi đơn được bán lúc mất mạng. */
  sold_at?: string;
}

export interface PosCheckoutResponse {
  order: any;
  ma_dh: string;
  tien_khach_dua: number;
  tien_thoi: number;
  duplicate?: boolean;
  loyalty?: {
    earned: number;
    redeemed: number;
    redeem_discount: number;
    balance: number | null;
  };
}

/**
 * Get products for POS grid
 */
export async function fetchPosProductsAction(): Promise<{ success: boolean; data?: PosProductItem[]; message?: string }> {
  try {
    const res: any = await http.get("/san-pham?limit=100");
    const items = res?.data?.san_pham || res?.data?.items || res?.data || [];
    return { success: true, data: Array.isArray(items) ? items : [] };
  } catch (err: any) {
    return { success: false, message: err?.message || "Không thể tải danh sách sản phẩm POS" };
  }
}

export interface SmartCrossSellItem {
  san_pham_id: string;
  ma_sp: string;
  ten_sp: string;
  don_gia: number;
  gia_von: number;
  so_luong_ton: number;
  coOccurrenceCount: number;
  reason: string;
}

export interface CartMarginGuardResult {
  status: "HEALTHY" | "LOW_MARGIN" | "LOSS";
  grossSubtotal: number;
  discountAmount: number;
  netRevenue: number;
  totalCost: number;
  grossProfit: number;
  marginPct: number;
  minMarginPct: number;
  maxSafeDiscount: number;
  hasEstimatedCost: boolean;
  warningMessage: string | null;
}

export async function fetchSmartCartInsightsAction(payload: {
  items: Array<{ san_pham_id: string; ma_sp?: string; don_gia: number; so_luong: number }>;
  discountAmount: number;
  minMarginPct?: number;
}): Promise<{
  success: boolean;
  data?: { recommendations: SmartCrossSellItem[]; marginGuard: CartMarginGuardResult };
}> {
  try {
    const res: any = await http.post("/don-hang/smart-cart-insights", payload);
    return { success: true, data: res?.data };
  } catch {
    return { success: false };
  }
}

export interface VietQrPayment {
  qrUrl: string;
  bankBin: string;
  accountNumber: string;
  accountName: string;
  amount: number;
  transferContent: string;
}

/** Mã QR do server dựng từ tài khoản trong Cấu hình; trình duyệt không tự giữ số tài khoản. */
export async function fetchVietQrAction(
  orderCode: string,
  amount: number
): Promise<{ payment: VietQrPayment | null; error: string }> {
  try {
    const query = new URLSearchParams({ orderCode, amount: String(Math.round(amount)) });
    const res = await http.get<{ data: VietQrPayment }>(`/payments/vietqr?${query}`);
    return { payment: res.data, error: "" };
  } catch (err: unknown) {
    return { payment: null, error: err instanceof Error ? err.message : "Không tạo được mã VietQR" };
  }
}
