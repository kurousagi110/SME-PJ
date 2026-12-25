import { z } from "zod";
import ApiError from "../utils/ApiError.js";
import type { IncomingPayment } from "../services/paymentWebhookService.js";

const optionalText = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v === null || v === undefined ? "" : String(v).trim()));

/** Gộp định dạng SePay (content, transferAmount, transferType) và Casso (description, amount, tid). */
export const paymentWebhookSchema = z.object({
  content: optionalText,
  description: optionalText,
  orderCode: optionalText,
  transferAmount: z.coerce.number().nullish(),
  amount: z.coerce.number().nullish(),
  transferType: optionalText,
  referenceCode: optionalText,
  id: optionalText,
  tid: optionalText,
  gateway: optionalText,
  bankName: optionalText,
});

export type PaymentWebhookPayload = z.infer<typeof paymentWebhookSchema>;

/**
 * @returns `null` nếu không phải tiền vào (SePay cũng gửi webhook cho giao dịch chuyển đi).
 */
export function toIncomingPayment(payload: PaymentWebhookPayload): IncomingPayment | null {
  const amount = Math.round(payload.transferAmount || payload.amount || 0);
  if (amount <= 0 || payload.transferType.toLowerCase() === "out") return null;

  const transId = payload.referenceCode || payload.id || payload.tid;
  if (!transId) {
    // Không có mã giao dịch thì không thể chống ghi trùng khi gateway gửi lại.
    throw ApiError.badRequest("Thiếu mã giao dịch (referenceCode/id/tid)", "MISSING_TRANSACTION_ID");
  }
  return {
    transId,
    amount,
    content: payload.content || payload.description || payload.orderCode,
    gateway: payload.gateway || payload.bankName || "SEPAY/BANK",
  };
}

export const assignPaymentSchema = z.object({
  id: z.string().trim().min(1).max(200),
  ma_chung_tu: z.string().trim().min(3).max(60),
});
