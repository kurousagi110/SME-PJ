// POST /pos/checkout — nằm ngoài /api vì nginx chuyển /api thẳng sang Express.

import { NextResponse, type NextRequest } from "next/server";
import type { PosCheckoutPayload, PosCheckoutResponse } from "@/app/actions/pos";
import { http } from "@/lib/http";
import { HttpError } from "@/lib/http-error";
import type { CheckoutOutcome } from "@/lib/pos-offline/types";

const RETRYABLE_STATUS = new Set([408, 429]);

function toOutcome(err: unknown): CheckoutOutcome {
  if (!(err instanceof HttpError)) return { kind: "unreachable" };
  if (err.status === 401) return { kind: "unauthenticated" };
  if (err.status >= 500 || RETRYABLE_STATUS.has(err.status)) return { kind: "unreachable" };
  return { kind: "rejected", message: err.message };
}

export async function POST(req: NextRequest): Promise<NextResponse<CheckoutOutcome>> {
  // Bắt buộc JSON: form từ trang khác không gửi được kiểu này nếu không qua kiểm tra CORS.
  if (!req.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ kind: "rejected", message: "Yêu cầu không hợp lệ" }, { status: 415 });
  }
  try {
    const payload = (await req.json()) as PosCheckoutPayload;
    const res = await http.post<{ data: PosCheckoutResponse }>("/don-hang/pos", payload);
    return NextResponse.json({ kind: "done", data: res.data });
  } catch (err: unknown) {
    return NextResponse.json(toOutcome(err));
  }
}
