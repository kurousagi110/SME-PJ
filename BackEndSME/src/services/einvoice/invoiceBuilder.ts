import { createHash } from "node:crypto";
import ApiError from "../../utils/ApiError.js";
import { amountInWords } from "../../utils/amountInWords.js";
import { toLocalDateKey } from "../../utils/date.js";
import type { InvoiceDocument, InvoiceLine, InvoiceParty } from "./types.js";

/** -1 = không chịu thuế GTGT. */
export const VAT_RATES = [-1, 0, 5, 8, 10] as const;

export interface InvoiceOrder {
  _id: unknown;
  ma_dh: string;
  tong_tien?: number;
  giam_gia?: number;
  thue_rate?: number;
  thue_tien?: number;
  phi_vc?: number;
  khach_hang_ten?: string;
  san_pham?: Array<{
    ma_sp?: string;
    ten_sp?: string;
    don_vi?: string;
    so_luong?: number;
    don_gia?: number;
    thanh_tien?: number;
  }>;
}

interface BuildOptions {
  series: string;
  templateCode?: string;
  taxRate: number;
  paymentMethod: string;
  issueDate: Date;
  seller: InvoiceParty;
  buyer: InvoiceParty;
}

const num = (value: unknown): number => Number(value) || 0;

/** Đơn hàng lưu thuế suất dạng 0.08 hoặc 8 tùy phiên bản; quy về phần trăm. */
export function toPercent(rate: unknown): number {
  const value = num(rate);
  return Math.round((value > 1 ? value : value * 100) * 100) / 100;
}

export function stableInvoiceId(orderId: string): string {
  const hex = createHash("sha256").update(`einvoice:${orderId}`).digest("hex");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Chia `total` theo tỷ lệ `weights`, phần lẻ dồn vào dòng lớn nhất để tổng luôn khớp tuyệt đối. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (weights.length === 0) return [];
  const shares = weights.map((w) => (sum > 0 ? Math.round((total * w) / sum) : 0));
  const diff = total - shares.reduce((acc, s) => acc + s, 0);
  shares[weights.indexOf(Math.max(...weights))] += diff;
  return shares;
}

/** "1C26TMM" → mẫu số "1", ký hiệu "C26TMM". */
export function splitSeries(series: string): { form: string; serial: string } {
  const match = /^([1-6])([CK]\d{2}[A-Z][A-Z0-9]{2})$/.exec(series.trim().toUpperCase());
  if (!match) throw ApiError.badRequest("Ký hiệu hóa đơn phải có dạng 1C26TAA (mẫu số + 6 ký tự)", "INVALID_INVOICE_SERIES");
  return { form: match[1], serial: match[2] };
}

/**
 * Dựng hóa đơn chuẩn từ đơn hàng, tổng tiền luôn bằng đúng số khách trả.
 * - Đơn đã tính thuế: giữ nguyên thuế suất và tiền thuế của đơn.
 * - Đơn chưa tính thuế (bán lẻ POS): coi giá bán là giá đã gồm thuế và tách ngược ra.
 */
export function buildInvoice(order: InvoiceOrder, options: BuildOptions): InvoiceDocument {
  const orderRate = toPercent(order.thue_rate);
  const isTaxedOrder = num(order.thue_tien) > 0;
  const taxRate = isTaxedOrder ? orderRate : options.taxRate;
  if (!VAT_RATES.some((r) => r === taxRate)) {
    throw ApiError.badRequest(`Thuế suất ${taxRate}% không hợp lệ cho hóa đơn GTGT`, "INVALID_VAT_RATE");
  }

  const total = Math.round(num(order.tong_tien));
  const shipping = Math.round(num(order.phi_vc));
  const items = (order.san_pham ?? []).filter((it) => num(it.so_luong) > 0);
  if (items.length === 0 || total <= 0) {
    throw ApiError.badRequest("Đơn hàng không có giá trị để xuất hóa đơn", "EMPTY_INVOICE");
  }

  const factor = 1 + Math.max(0, taxRate) / 100;
  const goodsTotal = total - shipping;
  const weights = items.map((it) => num(it.thanh_tien) || num(it.so_luong) * num(it.don_gia));
  const goodsNet = isTaxedOrder ? goodsTotal - Math.round(num(order.thue_tien)) : Math.round(goodsTotal / factor);
  const nets = allocate(goodsNet, weights);
  const taxes = allocate(goodsTotal - goodsNet, nets);
  const hasDiscount = num(order.giam_gia) > 0;

  const lines: InvoiceLine[] = items.map((it, index) => {
    const quantity = num(it.so_luong);
    const amount = nets[index];
    const listAmount = Math.round(isTaxedOrder ? weights[index] : weights[index] / factor);
    const discount = hasDiscount ? Math.max(0, listAmount - amount) : 0;
    return {
      no: index + 1,
      code: it.ma_sp ?? "",
      name: it.ten_sp || "Hàng hóa",
      unit: it.don_vi || "Cái",
      quantity,
      unitPrice: Math.round(((amount + discount) / quantity) * 100) / 100,
      discount,
      amount,
      taxRate,
      taxAmount: taxes[index],
      total: amount + taxes[index],
    };
  });

  if (shipping > 0) {
    const net = Math.round(shipping / factor);
    lines.push({
      no: lines.length + 1, code: "", name: "Phí vận chuyển", unit: "Lần", quantity: 1,
      unitPrice: net, discount: 0, amount: net, taxRate, taxAmount: shipping - net, total: shipping,
    });
  }

  const sum = (pick: (line: InvoiceLine) => number): number => lines.reduce((acc, line) => acc + pick(line), 0);
  const date = toLocalDateKey(options.issueDate);
  const { form, serial } = splitSeries(options.series);
  const netAmount = sum((l) => l.amount);
  const discount = sum((l) => l.discount);
  return {
    id: stableInvoiceId(String(order._id)),
    orderCode: order.ma_dh,
    form,
    templateCode: options.templateCode || form,
    serial,
    date,
    dateVn: date.split("-").reverse().join("/"),
    epochMs: Date.parse(`${date}T00:00:00+07:00`),
    paymentMethod: options.paymentMethod,
    taxRate,
    subtotal: netAmount + discount,
    discount,
    netAmount,
    taxAmount: sum((l) => l.taxAmount),
    total,
    totalInWords: amountInWords(total),
    // Ký tự thứ 4 của ký hiệu là "M": hóa đơn khởi tạo từ máy tính tiền.
    isCashRegister: serial[3] === "M",
    seller: options.seller,
    buyer: options.buyer,
    lines,
  };
}
