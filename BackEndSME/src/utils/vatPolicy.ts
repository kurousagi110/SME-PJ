import { toLocalDateKey } from "./date.js";

export const REDUCED_VAT_RATE = 8;
export const STANDARD_VAT_RATE = 10;
/** Ngày cuối được giảm thuế theo Nghị quyết 204/2025/QH15. Nếu Quốc hội gia hạn thì chỉ cần sửa ở đây. */
export const VAT_REDUCTION_LAST_DAY = "2026-12-31";

/** Đơn hàng lưu thuế suất dạng 0.08 hoặc 8 tùy phiên bản; quy về phần trăm. */
export function toPercent(rate: unknown): number {
  const value = Number(rate) || 0;
  return Math.round((value > 1 ? value : value * 100) * 100) / 100;
}

export function isReducedVatExpired(rate: number, date: Date): boolean {
  return rate === REDUCED_VAT_RATE && toLocalDateKey(date) > VAT_REDUCTION_LAST_DAY;
}

/**
 * Thuế suất mặc định tại ngày bán: 8% tự về 10% khi hết thời hạn giảm.
 * Chỉ dùng cho mức mặc định; thuế suất người dùng chọn tay hoặc đã ghi trên đơn thì giữ nguyên.
 */
export function defaultVatRateAt(configuredRate: unknown, date: Date): number {
  const rate = Number(configuredRate ?? REDUCED_VAT_RATE) || 0;
  return isReducedVatExpired(rate, date) ? STANDARD_VAT_RATE : rate;
}
