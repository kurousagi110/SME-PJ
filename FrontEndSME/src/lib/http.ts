// // lib/http.ts — server-side fetcher (Next.js Server Components / Server Actions)

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { clientIpHeader } from "@/lib/client-ip";
import { HttpError } from "@/lib/http-error";
import { refreshTokenAction } from "@/app/actions/auth";

// SECURITY: Dedupe refresh theo từng phiên đăng nhập (hash của refresh_token),
// TUYỆT ĐỐI không dùng 1 biến global duy nhất cho cả server Node.js vì sẽ gây
// rò rỉ accessToken chéo giữa 2 user cùng bị 401 tại một thời điểm.
const refreshInFlightBySession = new Map<string, Promise<string | null>>();

function getRefreshSessionKey(refreshToken: string): string {
  return crypto.createHash("sha256").update(refreshToken).digest("hex");
}

async function ensureFreshToken(refreshToken: string): Promise<string | null> {
  if (!refreshToken) return null;
  const sessionKey = getRefreshSessionKey(refreshToken);
  let pending = refreshInFlightBySession.get(sessionKey);
  if (!pending) {
    pending = refreshTokenAction()
      .then((res) => (res?.success && res?.accessToken ? (res.accessToken as string) : null))
      .catch(() => null)
      .finally(() => {
        refreshInFlightBySession.delete(sessionKey);
      });
    refreshInFlightBySession.set(sessionKey, pending);
  }
  return pending;
}

async function request(path: string, options: RequestInit = {}, retry = false) {
  // API_INTERNAL_URL is a runtime-only env var (not NEXT_PUBLIC_*) set in docker-compose.
  // It points to the Express container directly (http://api:5000/api/v1) so that
  // server-side fetch works inside Docker — Node.js fetch requires an absolute URL.
  const baseUrl = (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${baseUrl}${cleanPath}`;

  const cookieStore = await cookies();
  let token = cookieStore.get("access_token")?.value ?? "";

  // If access token is absent but refresh token exists, proactively refresh upfront
  if (!token && !retry) {
    const refreshToken = cookieStore.get("refresh_token")?.value;
    if (refreshToken) {
      const refreshed = await ensureFreshToken(refreshToken);
      if (refreshed) token = refreshed;
    }
  }

  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(await clientIpHeader()),
      Authorization: token ? `Bearer ${token}` : "",
      ...(options.headers || {}),
    },
    cache: "no-store",
  });

  // --- Nếu hết hạn token (401) --- //
  if (res.status === 401 && !retry) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[http] Access token expired → refreshing");
    }

    const refreshToken = cookieStore.get("refresh_token")?.value;
    if (!refreshToken) {
      throw new HttpError("Hết phiên đăng nhập, vui lòng đăng nhập lại.", 401);
    }

    // SECURITY: do NOT pass userId — backend now derives it from the JWT.
    // Dedupe theo từng refreshToken để không bao giờ chia sẻ token chéo giữa các user.
    const newAccessToken = await ensureFreshToken(refreshToken);
    if (!newAccessToken) {
      throw new HttpError("Hết phiên đăng nhập, vui lòng đăng nhập lại.", 401);
    }

    // Sau khi refresh token thành công → gọi lại request ban đầu với Authorization header mới
    return request(
      path,
      {
        ...options,
        headers: {
          ...(options.headers || {}),
          Authorization: `Bearer ${newAccessToken}`,
        },
      },
      true
    );
  }

  // Nếu API lỗi khác
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new HttpError(err.message || "API error", res.status);
  }

  return res.json();
}

export const http = {
  get: <T = any>(path: string): Promise<T> => request(path) as Promise<T>,
  post: <T = any>(path: string, body?: any): Promise<T> =>
    request(path, {
      method: "POST",
      body: JSON.stringify(body),
    }) as Promise<T>,
  put: <T = any>(path: string, body?: any): Promise<T> =>
    request(path, {
      method: "PUT",
      body: JSON.stringify(body),
    }) as Promise<T>,
  delete: <T = any>(path: string): Promise<T> =>
    request(path, {
      method: "DELETE",
    }) as Promise<T>,
  patch: <T = any>(path: string, body?: any): Promise<T> =>
    request(path, {
      method: "PATCH",
      body: JSON.stringify(body),
    }) as Promise<T>,
};
