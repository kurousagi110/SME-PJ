"use server";

import { http } from "@/lib/http";
import { clientIpHeader } from "@/lib/client-ip";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";


function isSecureCookie(): boolean {
  if (process.env.COOKIE_SECURE === "false") return false;
  if (process.env.COOKIE_SECURE === "true") return true;
  return process.env.NODE_ENV === "production";
}

async function setAuthCookies(
  userId: string,
  accessToken: string,
  refreshToken: string
) {
  const cookieStore = await cookies();
  const secure = isSecureCookie();

  cookieStore.set("user_id", userId, {
    httpOnly: true,
    secure,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    sameSite: "lax",
  });

  cookieStore.set("access_token", accessToken, {
    httpOnly: true,
    secure,
    path: "/",
    maxAge: 60 * 15,
    sameSite: "lax",
  });

  cookieStore.set("refresh_token", refreshToken, {
    httpOnly: true,
    secure,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    sameSite: "lax",
  });
}

export async function loginAction(data: any) {
  try {
    const result = await http.post("/users/login", data);

    if (result?.data?.requires2fa && result?.data?.tempToken) {
      return {
        success: false,
        requires2fa: true,
        tempToken: String(result.data.tempToken),
      };
    }

    // sendSuccess() wraps the payload: { success, message, data: { userId, accessToken, refreshToken } }
    const { userId, accessToken, refreshToken } = result.data;
    await setAuthCookies(userId, accessToken, refreshToken);

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      message: "Tài khoản hoặc mật khẩu không chính xác",
    };
  }
}

export async function verify2faLoginAction(payload: {
  tempToken: string;
  code: string;
}) {
  try {
    const result = await http.post("/users/login/2fa", payload);
    const { userId, accessToken, refreshToken, usedRecoveryCode } = result.data;
    await setAuthCookies(userId, accessToken, refreshToken);
    return { success: true, usedRecoveryCode: Boolean(usedRecoveryCode) };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || "Mã xác thực 2FA không chính xác hoặc đã hết hạn",
    };
  }
}

export async function setup2faAction(): Promise<{
  success: boolean;
  data?: { secret: string; otpauthUri: string };
  message?: string;
}> {
  try {
    const result = await http.post("/users/2fa/setup", {});
    return { success: true, data: result.data };
  } catch (err: any) {
    return { success: false, message: err?.message || "Không thể khởi tạo 2FA" };
  }
}

export async function enable2faAction(code: string): Promise<{
  success: boolean;
  data?: { enabled: boolean; recoveryCodes: string[] };
  message?: string;
}> {
  try {
    const result = await http.post("/users/2fa/enable", { code });
    return { success: true, data: result.data };
  } catch (err: any) {
    return { success: false, message: err?.message || "Mã OTP không chính xác" };
  }
}

export async function disable2faAction(payload: {
  password: string;
  code: string;
}): Promise<{ success: boolean; message?: string }> {
  try {
    await http.post("/users/2fa/disable", payload);
    return { success: true };
  } catch (err: any) {
    return { success: false, message: err?.message || "Không thể tắt 2FA" };
  }
}

export async function logoutAction() {
  try {
    const cookieStore = await cookies();
    const data = {
      userId: cookieStore.get("user_id")?.value,
      refreshToken: cookieStore.get("refresh_token")?.value,
    };
    const result = await http.post("/users/logout", data);

    cookieStore.delete("user_id");
    cookieStore.delete("access_token");
    cookieStore.delete("refresh_token");
    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || "Đăng xuất không thành công",
    };
  }
}

export async function myProfile() {
  try {
    const cookieStore = await cookies();
    const userId = cookieStore.get("user_id")?.value;
    const result = await http.get("/users/me/" + userId);
    return { success: true, data: result.data };
  } catch (err: any) {
    throw new Error(err.message || "Lấy thông tin tài khoản không thành công");
  }
}
export async function updateProfile(data: any) {
  try {
    const cookieStore = await cookies();
    const userId = cookieStore.get("user_id")?.value;
    const result = await http.patch("/users/" + userId + "/profile", data);
    return { success: true, data: result.data };
  } catch (err: any) {
    throw new Error(err.message || "Cập nhật thông tin không thành công");
  }
}

export async function updatePassword(data: any) {
  try {
    const cookieStore = await cookies();
    const userId = cookieStore.get("user_id")?.value;
    const result = await http.patch("/users/" + userId + "/password", data);
    return { success: true, data: result.data };
  } catch (err: any) {
    throw new Error(err.message || "Cập nhật mật khẩu không thành công");
  }
}

// SECURITY: refreshTokenAction MUST only be called from server actions
// (cookies() only works in server context). With the backend's refresh
// endpoint now deriving userId from the JWT payload, we no longer
// (and MUST NOT) pass userId from the body.
export async function refreshTokenAction() {
  try {
    // Same URL resolution as http.ts: use internal Docker URL when available
    const baseUrl = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL;
    const url = baseUrl + "/users/refresh";

    // Read refresh_token from the HTTP-only cookie set by login.
    const cookieStore = await cookies();
    const refreshToken = cookieStore.get("refresh_token")?.value;
    if (!refreshToken) {
      redirect("/api/auth/clear-session");
    }

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await clientIpHeader()) },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });

    // Khi refresh thất bại (hết hạn / bị thu hồi), xóa cookie qua /api/auth/clear-session
    // để tránh vòng lặp redirect /login <-> /dashboard với middleware.
    if (!res.ok) {
      try {
        cookieStore.delete("access_token");
        cookieStore.delete("refresh_token");
        cookieStore.delete("user_id");
      } catch {
        // Bỏ qua nếu đang chạy trong Server Component (read-only cookies); route clear-session sẽ xóa
      }
      redirect("/api/auth/clear-session");
    }

    const result = await res.json();
    const { accessToken, refreshToken: newRefreshToken } = result.data ?? {};
    if (!accessToken || !newRefreshToken) {
      redirect("/api/auth/clear-session");
    }

    const secure = isSecureCookie();
    let persisted = true;
    try {
      cookieStore.set("access_token", accessToken, {
        httpOnly: true,
        secure,
        path: "/",
        maxAge: 60 * 15,
        sameSite: "lax",
      });

      cookieStore.set("refresh_token", newRefreshToken, {
        httpOnly: true,
        secure,
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
        sameSite: "lax",
      });
    } catch {
      // Trong Next.js Server Component (RSC), cookies().set() bị chặn;
      // vẫn trả accessToken mới để request hiện tại hoàn tất thay vì đá văng user.
      persisted = false;
    }
    return { success: true, accessToken, persisted };
  } catch (err: any) {
    if (err?.message?.includes("NEXT_REDIRECT")) throw err;
    return {
      success: false,
      message: err.message || "Làm mới token không thành công",
    };
  }
}
