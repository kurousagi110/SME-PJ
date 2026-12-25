// Chạy với MongoDB replica set thật: MONGO_TEST_URI=... npm run test:integration
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { MongoClient } from "mongodb";

const uri = process.env.MONGO_TEST_URI;
const dbName = `sme_test_${process.pid}`;
process.env.SME_DB_NAME = dbName;

const { setDB } = await import("../../src/config/database.ts");
const { default: SoQuyDAO } = await import("../../src/models/soQuyDAO.ts");
const { default: ContractDAO } = await import("../../src/models/contractDAO.ts");
const { default: PeriodClosingDAO } = await import("../../src/models/periodClosingDAO.ts");
const { default: NguyenLieuDAO } = await import("../../src/models/nguyenLieuDAO.ts");
const { default: SanPhamDAO } = await import("../../src/models/sanPhamDAO.ts");
const { default: PaymentWebhookService } = await import("../../src/services/paymentWebhookService.ts");
const { claimJobRun } = await import("../../src/utils/jobLock.ts");
const { createInitialAdmin } = await import("../../src/bootstrap.ts");
const { seedIfEmpty } = await import("../../src/seed.ts");

const ORDER = "DH-20261225-AB12CD";
const CONTRACT = "HD-2026-0001";
const pay = (transId, amount, content = ORDER) => ({ transId, amount, content, gateway: "TEST" });

describe("Thanh toán và khởi tạo trên MongoDB thật", { skip: uri ? false : "Chưa đặt MONGO_TEST_URI" }, () => {
  let client;
  let db;

  before(async () => {
    client = await new MongoClient(uri).connect();
    db = client.db(dbName);
    setDB(db, client);
    await Promise.all([SoQuyDAO.injectDB(client), ContractDAO.injectDB(client), PeriodClosingDAO.injectDB(client)]);
  });
  after(async () => {
    await db.dropDatabase();
    await client.close();
  });
  beforeEach(async () => {
    for (const c of await db.collections()) await c.deleteMany({});
    await db.collection("don_hang").insertMany([
      { ma_dh: ORDER, loai_don: "sale", trang_thai: "confirmed", tong_tien: 1000, thanh_toan: { status: "unpaid", amount: 0 } },
      { ma_dh: `${ORDER}X`, loai_don: "sale", trang_thai: "confirmed", tong_tien: 1000 },
    ]);
    await db.collection("hop_dong").insertOne({
      ma_hop_dong: CONTRACT, partner_name: "ACME", trang_thai: "signed",
      dot_thanh_toan: [
        { dot: 1, ten_dot: "Đợt 1", so_tien: 300, trang_thai: "pending" },
        { dot: 2, ten_dot: "Đợt 2", so_tien: 700, trang_thai: "pending" },
      ],
    });
  });

  const order = () => db.collection("don_hang").findOne({ ma_dh: ORDER });
  const contract = () => db.collection("hop_dong").findOne({ ma_hop_dong: CONTRACT });
  const receipts = () => db.collection("so_quy").find().toArray();

  it("10 webhook trùng gửi đồng thời chỉ tạo một phiếu thu", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => PaymentWebhookService.process(pay("T1", 400))));
    assert.equal(results.filter((r) => r.status === "applied").length, 1);
    assert.equal(results.filter((r) => r.status === "duplicate").length, 9);
    assert.equal((await receipts()).length, 1);
    assert.equal((await order()).thanh_toan.amount, 400);
  });

  it("5 giao dịch khác nhau đồng thời được cộng đủ, không mất khoản nào", async () => {
    await Promise.all([1, 2, 3, 4, 5].map((n) => PaymentWebhookService.process(pay(`M${n}`, 100))));
    const { thanh_toan } = await order();
    assert.equal(thanh_toan.amount, 500);
    assert.equal(thanh_toan.status, "partially_paid");
    assert.equal((await receipts()).length, 5);
  });

  it("chuyển thiếu không gạch nợ đợt hợp đồng; phiếu thu đúng số thực nhận", async () => {
    await PaymentWebhookService.process(pay("C1", 100, "TT HD20260001"));
    const { dot_thanh_toan } = await contract();
    assert.equal(dot_thanh_toan[0].trang_thai, "pending");
    assert.equal(dot_thanh_toan[0].so_tien_da_thu, 100);
    assert.equal((await receipts())[0].so_tien, 100);
  });

  it("thu tay phần còn lại chỉ ghi số còn thiếu", async () => {
    const c = await contract();
    await PaymentWebhookService.process(pay("C1", 100, CONTRACT));
    const result = await ContractDAO.createMilestoneReceipt(String(c._id), 0, "tien_mat", { ho_ten: "KT" });
    assert.equal(result.so_tien, 200);
    assert.ok(result.ma_phieu_thu);
    assert.equal((await contract()).dot_thanh_toan[0].trang_thai, "paid");
  });

  it("không khớp chuỗi con; khoản lạ vào danh sách đối soát rồi gán tay được một lần", async () => {
    const result = await PaymentWebhookService.process(pay("U1", 500, "DH-20261225"));
    assert.deepEqual(result, { status: "unmatched", reason: "not_found" });
    const [item] = await PaymentWebhookService.listUnmatched();

    const assigned = await PaymentWebhookService.assignUnmatched(item._id, ORDER.toLowerCase(), { tai_khoan: "kt" });
    assert.equal(assigned.targetCode, ORDER);
    assert.equal((await PaymentWebhookService.listUnmatched()).length, 0);
    await assert.rejects(PaymentWebhookService.assignUnmatched(item._id, ORDER, {}), /đã được đối soát/);
    assert.equal((await receipts()).length, 1);
  });

  it("kỳ đã chốt sổ: hoàn tác toàn bộ và giữ khoản tiền để đối soát", async () => {
    const today = new Date().toISOString();
    await PeriodClosingDAO.closePeriod({ ky: "test", tu_ngay: today, den_ngay: today });
    const result = await PaymentWebhookService.process(pay("L1", 400));
    assert.equal(result.reason, "receipt_rejected");
    assert.equal((await order()).thanh_toan.amount, 0);
    assert.equal(await db.collection("payment_webhooks").countDocuments(), 0);
    assert.equal((await PaymentWebhookService.listUnmatched()).length, 1);
  });

  it("đơn đã trả đủ mà nhận thêm tiền thì không bỏ qua âm thầm", async () => {
    await PaymentWebhookService.process(pay("P1", 1000));
    assert.equal((await PaymentWebhookService.process(pay("P2", 1000))).reason, "order_already_paid");
  });

  it("database trống vẫn tạo đủ index unique cho vật tư và sản phẩm", async () => {
    await db.collection("nguyen_lieu").drop().catch(() => {});
    await db.collection("san_pham").drop().catch(() => {});
    await NguyenLieuDAO.injectDB(client);
    await SanPhamDAO.injectDB(client);
    for (const [name, key] of [["nguyen_lieu", "ma_nl"], ["san_pham", "ma_sp"]]) {
      const indexes = await db.collection(name).indexes();
      assert.ok(indexes.some((i) => i.unique && i.key[key] === 1), name);
    }
  });

  it("một lượt cron chỉ một server giành được", async () => {
    const wins = await Promise.all(Array.from({ length: 5 }, () => claimJobRun("auto_reorder", "2026-12-25")));
    assert.equal(wins.filter(Boolean).length, 1);
  });

  it("không xóa dữ liệu nghiệp vụ khi bảng users trống", async () => {
    await seedIfEmpty(client);
    assert.equal(await db.collection("don_hang").countDocuments(), 2);
    assert.equal(await db.collection("users").countDocuments(), 0);
  });

  it("production từ chối seed và chỉ tạo admin khi có mật khẩu đủ mạnh", async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await assert.rejects(seedIfEmpty(client, true), /production/);
      process.env.INITIAL_ADMIN_PASSWORD = "123456";
      assert.equal(await createInitialAdmin(client), false);
      process.env.INITIAL_ADMIN_PASSWORD = "a-strong-password-1";
      assert.equal(await createInitialAdmin(client), true);
      const users = await db.collection("users").find().toArray();
      assert.equal(users.length, 1);
      assert.ok(await bcrypt.compare("a-strong-password-1", users[0].mat_khau));
    } finally {
      process.env.NODE_ENV = env;
      delete process.env.INITIAL_ADMIN_PASSWORD;
    }
  });
});
