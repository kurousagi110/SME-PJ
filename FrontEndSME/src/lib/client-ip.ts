import { headers } from "next/headers";

/**
 * Server Action gọi API từ container frontend nên backend chỉ thấy IP container. Chuyển tiếp IP thật
 * (X-Real-IP do Nginx đặt, trình duyệt không giả được) để rate limit và audit log đúng người.
 */
export async function clientIpHeader(): Promise<Record<string, string>> {
  const ip = (await headers()).get("x-real-ip");
  return ip ? { "X-Forwarded-For": ip } : {};
}
