/**
 * Zero-dependency in-memory store for runtime company settings.
 * Giúp các pure services (EInvoiceService, LogisticsService, PaymentService) đọc cấu hình động
 * mà không phụ thuộc trực tiếp vào MongoDB hay Winston logger (thuận lợi cho unit testing độc lập).
 */

import { DEFAULT_VIETQR_SETTINGS } from "./vietQr.js";

let runtimeSettings = {
  company: {
    ten_cong_ty: "CÔNG TY TNHH SME ERP VIỆT NAM",
    ma_so_thue: "0109876543",
    thue_vat_mac_dinh: 8,
  },
  vietqr: { ...DEFAULT_VIETQR_SETTINGS },
  integrations: {
    einvoice_provider: "mock",
    einvoice_mode: process.env.EINVOICE_MODE || "mock",
    einvoice_series: `1C${String(new Date().getFullYear()).slice(-2)}TMM`,
    logistics_default_carrier: "GHN",
    logistics_mode: "sandbox",
    sepay_enabled: false,
  },
};

export function getRuntimeSettings() {
  return runtimeSettings;
}

export function setRuntimeSettings(nextSettings) {
  if (nextSettings && typeof nextSettings === "object") {
    runtimeSettings = {
      ...runtimeSettings,
      ...nextSettings,
    };
  }
}
