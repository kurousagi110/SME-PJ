import type { PosCheckoutPayload } from "@/app/actions/pos";
import type { CheckoutOutcome } from "./types";

const CHECKOUT_URL = "/pos/checkout";
const TIMEOUT_MS = 12_000;

/** crypto.randomUUID chỉ có trên HTTPS; cửa hàng chạy HTTP trong mạng nội bộ cần cách dự phòng. */
export function createOrderId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

const shortId = (id: string): string => id.replaceAll("-", "").slice(0, 8).toUpperCase();

export const toTempCode = (id: string): string => `TAM-${shortId(id)}`;
/** Nội dung chuyển khoản tại quầy, dùng để dò lại đơn qua client_order_id. */
export const toTransferCode = (id: string): string => `POS-${shortId(id)}`;

/** Dùng fetch thay cho server action để hủy được khi quá hạn và không phải chờ các action khác. */
export async function sendCheckout(payload: PosCheckoutPayload): Promise<CheckoutOutcome> {
  try {
    const res = await fetch(CHECKOUT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // proxy.ts chuyển hướng sang trang đăng nhập khi mất phiên.
    if (res.type === "opaqueredirect") return { kind: "unauthenticated" };
    return (await res.json()) as CheckoutOutcome;
  } catch {
    return { kind: "unreachable" };
  }
}
