// @ts-nocheck — Pending incremental strict-type hardening
/**
 * VietQR & Online Payment Gateway Service
 * Chuẩn định dạng QR Napas 247 và cổng thanh toán tự động (SePAY / Casso / Ngân hàng).
 */

import { getRuntimeSettings } from "../utils/runtimeSettingsStore.js";
import { buildVietQr } from "../utils/vietQr.js";

export class PaymentService {
  /** Mã VietQR tới tài khoản đã khai trong Cấu hình; null khi chưa khai tài khoản. */
  static generateVietQR({ amount = 0, orderCode = "" }) {
    return buildVietQr(getRuntimeSettings()?.vietqr, amount, orderCode);
  }

  /**
   * Phân tích nội dung chuyển khoản để bóc tách mã đơn hàng
   * Hỗ trợ các mẫu: DH-xxxx, DHxxxx, HD-xxxx, ORD-xxxx, POS-xxxx
   */
  static extractOrderCode(description = "") {
    if (!description) return null;
    const cleaned = description.toUpperCase().trim();

    // Regex tìm mã đơn hàng đầy đủ (hỗ trợ DH-20261008-XXXX, POS-XXXX, ORD-XXXX)
    const regex = /(DH[-_A-Z0-9]+|HD[-_A-Z0-9]+|ORD[-_A-Z0-9]+|POS[-_A-Z0-9]+)/i;
    const match = cleaned.match(regex);
    if (match) {
      return match[1].trim();
    }
    return null;
  }
}
