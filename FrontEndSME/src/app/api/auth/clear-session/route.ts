// /api/auth/clear-session — Xóa sạch cookie phiên đăng nhập hết hạn/bị thu hồi
// và điều hướng về /login?expired=1 để cắt đứt vòng lặp redirect với middleware.

import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const loginUrl = new URL("/login?expired=1", req.url);
  const res = NextResponse.redirect(loginUrl);

  res.cookies.delete("access_token");
  res.cookies.delete("refresh_token");
  res.cookies.delete("user_id");

  return res;
}
