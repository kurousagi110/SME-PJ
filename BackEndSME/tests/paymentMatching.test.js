import { test } from "node:test";
import assert from "node:assert/strict";
import { allocateToMilestones, extractPaymentCodes, getPaidAmount } from "../src/utils/paymentMatching.ts";
import { paymentWebhookSchema, toIncomingPayment } from "../src/validators/payment.schema.ts";
import { resolveAiModel } from "../src/config/aiModels.ts";

const incoming = (body) => toIncomingPayment(paymentWebhookSchema.parse(body));
const milestones = () => [
  { dot: 1, so_tien: 300, trang_thai: "pending" },
  { dot: 2, so_tien: 500, trang_thai: "pending" },
];

test("extractPaymentCodes nhận mã chuẩn, mã bị bỏ gạch và mã có chữ nối sau", () => {
  assert.ok(extractPaymentCodes("CK DH-20261225-AB12CD cam on").includes("DH-20261225-AB12CD"));
  assert.ok(extractPaymentCodes("MBVCB.123 dh20261225ab12cd").includes("DH-20261225-AB12CD"));
  assert.ok(extractPaymentCodes("DH-20261225-AB12CD-CHUYEN TIEN").includes("DH-20261225-AB12CD"));
  assert.ok(extractPaymentCodes("TT HD20260001").includes("HD-2026-0001"));
});

test("extractPaymentCodes không sinh mã ngắn của chứng từ khác", () => {
  assert.ok(!extractPaymentCodes("HD-2026-00012").includes("HD-2026-0001"));
  assert.deepEqual(extractPaymentCodes("chuyen tien"), []);
});

test("allocateToMilestones giữ đợt ở pending khi chuyển thiếu", () => {
  const r = allocateToMilestones(milestones(), 100);
  assert.equal(r.milestones[0].trang_thai, "pending");
  assert.equal(r.milestones[0].so_tien_da_thu, 100);
  assert.equal(r.allPaid, false);
});

test("allocateToMilestones cộng dồn, tràn sang đợt sau và báo tiền dư", () => {
  const second = allocateToMilestones(allocateToMilestones(milestones(), 100).milestones, 250);
  assert.equal(second.milestones[0].trang_thai, "paid");
  assert.equal(second.milestones[1].so_tien_da_thu, 50);
  const over = allocateToMilestones(milestones(), 900);
  assert.equal(over.allPaid, true);
  assert.equal(over.surplus, 100);
});

test("getPaidAmount đọc cả trường mới và trường cũ", () => {
  assert.equal(getPaidAmount({ thanh_toan: { amount: 50 } }), 50);
  assert.equal(getPaidAmount({ da_thanh_toan: 70 }), 70);
  assert.equal(getPaidAmount(null), 0);
});

test("webhook bỏ qua tiền ra và bắt buộc có mã giao dịch", () => {
  assert.equal(incoming({ transferAmount: 100, transferType: "out", id: 1 }), null);
  assert.equal(incoming({ amount: -100, tid: "x" }), null);
  assert.equal(incoming({ transferAmount: "100", transferType: "in", id: 92704 }).transId, "92704");
  assert.throws(() => incoming({ amount: 100, content: "DH" }), /mã giao dịch/);
});

test("resolveAiModel đổi model đã ngừng, giữ model người dùng chọn", () => {
  assert.equal(resolveAiModel("gemini", "gemini-1.5-flash"), "gemini-3.5-flash-lite");
  assert.equal(resolveAiModel("openai", ""), "gpt-6-luna");
  assert.equal(resolveAiModel("gemini", "gemini-3.8-flash"), "gemini-3.8-flash");
});
