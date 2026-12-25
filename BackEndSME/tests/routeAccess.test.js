import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";

process.env.JWT_SECRET = "route-access-test";
process.env.SME_DB_NAME = "route_access_test";
delete process.env.SHIPPING_WEBHOOK_SECRET;

const { default: app } = await import("../src/server.ts");
const { injectAuthDB } = await import("../src/middleware/auth.ts");
const { rateLimitKey } = await import("../src/middleware/rateLimiters.ts");

let server;
let base;
let currentUser = null;

/** Gọi API thật qua HTTP với người dùng giả lập, chỉ thay lớp truy vấn bảng users. */
async function call(user, method, path, body) {
  currentUser = user && { _id: new ObjectId(), tai_khoan: "tester", ...user };
  const headers = { "Content-Type": "application/json" };
  if (currentUser) {
    headers.Authorization = `Bearer ${jwt.sign({ uid: String(currentUser._id) }, process.env.JWT_SECRET)}`;
  }
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, code: json.errorCode, message: json.message };
}

describe("Phân quyền ở tầng route", () => {
  before(async () => {
    injectAuthDB({ db: () => ({ collection: () => ({ findOne: async () => currentUser }) }) });
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${server.address().port}/api/v1`;
  });
  after(() => server.close());

  for (const path of ["/shipping/webhook", "/van-chuyen/webhook"]) {
    it(`${path} tới được controller mà không cần JWT`, async () => {
      const res = await call(null, "POST", path, {});
      assert.equal(res.status, 400);
      assert.match(res.message, /mã vận đơn/);
    });
  }

  it("các route vận chuyển khác vẫn cần đăng nhập", async () => {
    assert.equal((await call(null, "GET", "/shipping")).status, 401);
  });

  it("giám đốc đi qua được lớp phân quyền khi duyệt PR và chọn báo giá RFQ", async () => {
    const id = new ObjectId();
    for (const path of [`/procurement/prs/${id}/decide`, `/procurement/rfqs/${id}/award`]) {
      const res = await call({ role: "director" }, "POST", path, {});
      assert.notEqual(res.status, 403, path);
    }
  });

  it("giám đốc vẫn không được tạo đơn hàng hay hủy phiếu quỹ", async () => {
    assert.equal((await call({ role: "director" }, "POST", "/orders", {})).code, "DIRECTOR_READ_ONLY");
    assert.equal(
      (await call({ role: "director" }, "PUT", `/cashbook/${new ObjectId()}/huy`, {})).code,
      "DIRECTOR_READ_ONLY"
    );
  });

  it("người chỉ có is_approver vào được hộp phê duyệt, nhân viên thường thì không", async () => {
    assert.notEqual((await call({ role: "user", is_approver: true }, "GET", "/approvals/pending")).status, 403);
    assert.equal((await call({ role: "sales_staff" }, "GET", "/approvals/pending")).status, 403);
  });

  it("trưởng phòng khác không duyệt được đơn nhân sự", async () => {
    const res = await call({ role: "sales_manager" }, "POST", `/hr-requests/${new ObjectId()}/decide`, {});
    assert.equal(res.status, 403);
  });

  it("/ky-ke-toan không bị route /:id bắt nhầm", async () => {
    assert.equal((await call({ role: "chief_accountant" }, "GET", "/so-quy/ky-ke-toan")).status, 200);
  });

  it("chốt sổ từ chối khoảng ngày sai trước khi chạm DB", async () => {
    const res = await call({ role: "chief_accountant" }, "POST", "/so-quy/ky-ke-toan/chot-so", {
      ky: "2026-11", tu_ngay: "2026-11-30", den_ngay: "2026-11-01",
    });
    assert.equal(res.code, "VALIDATION_ERROR");
  });

  it("kế toán viên không được gán khoản tiền chờ đối soát", async () => {
    const res = await call({ role: "accountant" }, "POST", "/cashbook/unmatched-payments/assign", {
      id: "tx:1", ma_chung_tu: "DH-1",
    });
    assert.equal(res.status, 403);
  });

  it("rate limit tính theo người dùng, JWT giả thì tính theo IP", () => {
    const token = jwt.sign({ uid: "u1" }, process.env.JWT_SECRET);
    const forged = jwt.sign({ uid: "u1" }, "wrong");
    assert.equal(rateLimitKey({ headers: { authorization: `Bearer ${token}` }, ip: "1.2.3.4" }), "user:u1");
    assert.equal(rateLimitKey({ headers: { authorization: `Bearer ${forged}` }, ip: "1.2.3.4" }), "1.2.3.4");
  });
});
