import crypto from "node:crypto";
import type { WebhookUrlValidationResult } from "../types/index.js";
import { encryptTotpSecret, decryptTotpSecret } from "./totp.js";

/**
 * Security Helpers (chỉ dùng Node built-in crypto):
 * - Timing-safe secret comparison
 * - SSRF validation cho external webhook URL
 * - Safe MongoDB regex builder (chống ReDoS & injection)
 */
const SECRET_ENC_PREFIX = "enc:v1:";

/**
 * Hash toàn bộ chuỗi Refresh Token (JWT) bằng HMAC-SHA256 để tránh lỗi cắt cụt 72 bytes của bcrypt.
 */
export function hashRefreshToken(refreshToken: string, secretKey?: string): string {
  const key = String(secretKey ?? process.env.JWT_REFRESH_SECRET ?? process.env.JWT_SECRET ?? "");
  const digest = crypto
    .createHmac("sha256", key)
    .update(String(refreshToken || ""))
    .digest("hex");
  return `hmac-sha256:${digest}`;
}

/**
 * Kiểm tra chuỗi Refresh Token với hash đã lưu (timing-safe).
 * Trả về `null` nếu storedHash là định dạng bcrypt cũ (để caller fallback bcrypt.compare).
 */
export function verifyHmacRefreshTokenHash(
  refreshToken: string,
  storedHash: string | null | undefined,
  secretKey?: string
): boolean | null {
  if (!refreshToken || !storedHash || typeof storedHash !== "string") return false;
  if (!storedHash.startsWith("hmac-sha256:")) return null;
  const expected = hashRefreshToken(refreshToken, secretKey);
  return timingSafeEqualStrings(expected, storedHash);
}

/**
 * Mã hóa API key / secret lưu trong DB bằng AES-256-GCM (có tiền tố enc:v1:).
 */
export function encryptStoredSecret(plainSecret: string, keyMaterial?: string): string {
  if (!plainSecret || typeof plainSecret !== "string") return "";
  const trimmed = plainSecret.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith(SECRET_ENC_PREFIX)) return trimmed;
  return `${SECRET_ENC_PREFIX}${encryptTotpSecret(trimmed, keyMaterial)}`;
}

/**
 * Giải mã API key / secret lưu trong DB. Tương thích ngược với giá trị plaintext cũ.
 */
export function decryptStoredSecret(storedSecret: string, keyMaterial?: string): string {
  if (!storedSecret || typeof storedSecret !== "string") return "";
  if (!storedSecret.startsWith(SECRET_ENC_PREFIX)) return storedSecret;
  return decryptTotpSecret(storedSecret.slice(SECRET_ENC_PREFIX.length), keyMaterial);
}

/**
 * So sánh 2 chuỗi bí mật an toàn chống timing attack.
 */
export function timingSafeEqualStrings(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const PRIVATE_HOSTNAME_PATTERNS: readonly RegExp[] = [
  /^localhost$/i,
  /^127\.\d+\.\d+\.\d+$/,
  /^10\.\d+\.\d+\.\d+$/,
  /^192\.168\.\d+\.\d+$/,
  /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/,
  /^169\.254\.\d+\.\d+$/,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^fe80:/i,
  /^fc00:/i,
  /^fd[0-9a-f]{2}:/i,
  /\.local$/i,
  /\.internal$/i,
  /^(db|api|frontend|redis|mongo|mongodb|nginx|sme_api|sme_db|sme_frontend|sme_nginx)$/i,
];

/**
 * Kiểm tra URL Webhook bên ngoài chống lỗ hổng SSRF.
 */
export function validateExternalWebhookUrl(
  urlStr: string,
  { allowHttpInDev = true }: { allowHttpInDev?: boolean } = {}
): WebhookUrlValidationResult {
  if (!urlStr || typeof urlStr !== "string") {
    return { valid: false, reason: "Webhook URL không được để trống" };
  }

  let parsed: URL;
  try {
    parsed = new URL(urlStr.trim());
  } catch {
    return { valid: false, reason: "Webhook URL không đúng định dạng" };
  }

  const isProd = process.env.NODE_ENV === "production";
  const allowedProtocols = !isProd && allowHttpInDev ? ["https:", "http:"] : ["https:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    return {
      valid: false,
      reason: isProd
        ? "Chỉ cho phép giao thức HTTPS trong môi trường production"
        : "Giao thức URL không hợp lệ (chỉ hỗ trợ HTTP/HTTPS)",
    };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: "URL không được chứa thông tin đăng nhập (userinfo)" };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (PRIVATE_HOSTNAME_PATTERNS.some((rx) => rx.test(hostname))) {
    return { valid: false, reason: "Không cho phép trỏ Webhook tới địa chỉ mạng nội bộ / localhost" };
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

/**
 * Escape ký tự đặc biệt và giới hạn độ dài để tạo RegExp an toàn (chống ReDoS).
 */
export function escapeSafeRegexPattern(raw: unknown, maxLen = 100): string {
  const s = String(raw || "").trim().slice(0, maxLen);
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
