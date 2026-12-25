// Chạy với MongoDB replica set thật: MONGO_TEST_URI=... npm run test:integration
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";

const uri = process.env.MONGO_TEST_URI;
const dbName = `sme_test_pos_${process.pid}`;
process.env.SME_DB_NAME = dbName;

const { setDB } = await import("../../src/config/database.ts");
const { default: OrderController } = await import("../../src/controllers/orderController.ts").then((m) => ({ default: m.OrderController }));
const { default: DonHangDAO } = await import("../../src/models/donHangDAO.ts");
const { default: SoQuyDAO } = await import("../../src/models/soQuyDAO.ts");
const { default: PosShiftDAO } = await import("../../src/models/posShiftDAO.ts");
const { default: PeriodClosingDAO } = await import("../../src/models/periodClosingDAO.ts");
const { default: PromotionDAO } = await import("../../src/models/promotionDAO.ts");
const { default: DoiTacDAO } = await import("../../src/models/doiTacDAO.ts");
const { default: COGSService } = await import("../../src/services/cogsService.ts");

describe("Thanh toán POS và gửi lại sau mất mạng", { skip: uri ? false : "Chưa đặt MONGO_TEST_URI" }, () => {
  const user = { _id: new ObjectId(), tai_khoan: "thungan", ho_ten: "Thu ngân" };
  let client;
  let db;
  let productId;

  before(async () => {
    client = await new MongoClient(uri).connect();
    db = client.db(dbName);
    setDB(db, client);
    for (const dao of [DonHangDAO, SoQuyDAO, PosShiftDAO, PeriodClosingDAO, PromotionDAO, DoiTacDAO]) await dao.injectDB(client);
    COGSService.injectDB(db);
  });
  after(async () => { await db.dropDatabase(); await client.close(); });
  beforeEach(async () => {
    for (const c of await db.collections()) await c.deleteMany({});
    productId = new ObjectId();
    await db.collection("san_pham").insertOne({ _id: productId, ma_sp: "SP1", ten_sp: "Ghế", don_gia: 120_000, gia_von: 60_000, so_luong: 5 });
    await PosShiftDAO.openShift({ cashier: user, openingCash: 0 });
  });

  const order = (extra = {}) => ({
    client_order_id: randomUUID(), khach_hang_ten: "Khách lẻ", phuong_thuc_tt: "tien_mat", giam_gia: 0,
    san_pham: [{ san_pham_id: String(productId), ma_sp: "SP1", ten_sp: "Ghế", so_luong: 2, don_gia: 100_000, loai_hang: "san_pham" }], ...extra,
  });
  const checkout = (body, actor = user) => new Promise((resolve, reject) => {
    const res = { status(code) { this.code = code; return this; }, json(data) { resolve({ status: this.code ?? 200, ...data }); return this; } };
    OrderController.createPOS({ body, user: actor, app: { locals: { mongoClient: client } }, ip: "127.0.0.1", headers: {} }, res, reject);
  });
  const counts = async () => ({
    orders: await db.collection("don_hang").countDocuments(),
    receipts: await db.collection("so_quy").countDocuments(),
    shift: (await db.collection("pos_shifts").findOne()).transactions.length,
    stock: (await db.collection("san_pham").findOne()).so_luong,
  });

  it("gửi lại cùng đơn trả về đơn cũ, không trừ kho hay thu tiền lần hai", async () => {
    const body = order();
    const first = await checkout(body);
    const second = await checkout(body);
    assert.equal(second.data.ma_dh, first.data.ma_dh);
    assert.equal(second.data.duplicate, true);
    assert.deepEqual(await counts(), { orders: 1, receipts: 1, shift: 1, stock: 3 });
  });

  it("5 lần gửi song song chỉ tạo một đơn", async () => {
    const body = order();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => checkout(body)));
    assert.ok(results.some((r) => r.status === "fulfilled"));
    for (const r of results) if (r.status === "rejected") assert.equal(r.reason.statusCode, 503, r.reason.message);
    assert.deepEqual(await counts(), { orders: 1, receipts: 1, shift: 1, stock: 3 });
  });

  it("giữ giá và giờ lúc bán dù giá hiện tại đã đổi", async () => {
    const soldAt = new Date(Date.now() - 3 * 3_600_000);
    await checkout(order({ sold_at: soldAt.toISOString() }));
    const doc = await db.collection("don_hang").findOne();
    assert.equal(doc.tong_tien, 200_000);
    assert.deepEqual(doc.thanh_toan, { method: "tien_mat", amount: 200_000, status: "paid", trans_id: null });
    assert.equal(doc.created_at.getTime(), soldAt.getTime());
    assert.equal(doc.lich_su.at(-1).at.getTime(), soldAt.getTime());
    assert.equal((await db.collection("so_quy").findOne()).ngay_ghi_nhan.getTime(), soldAt.getTime());
  });

  it("đồng hồ máy chạy nhanh thì dùng giờ server", async () => {
    await checkout(order({ sold_at: new Date(Date.now() + 86_400_000).toISOString() }));
    assert.ok((await db.collection("don_hang").findOne()).created_at <= new Date());
  });

  it("hết hàng: báo lý do, không để lại đơn dở; nhập thêm hàng rồi gửi lại thì được", async () => {
    await db.collection("san_pham").updateOne({}, { $set: { so_luong: 1 } });
    const body = order();
    await assert.rejects(checkout(body), (err) => err.statusCode === 400 && /Không đủ tồn/.test(err.message));
    assert.deepEqual(await counts(), { orders: 0, receipts: 0, shift: 0, stock: 1 });
    await db.collection("san_pham").updateOne({}, { $set: { so_luong: 5 } });
    await checkout(body);
    assert.deepEqual(await counts(), { orders: 1, receipts: 1, shift: 1, stock: 3 });
  });

  it("không ghi được phiếu thu (kỳ đã chốt) thì kho và đơn được hoàn lại", async () => {
    await db.collection("ky_ke_toan").insertOne({ trang_thai: "closed", tu_ngay: new Date(0), den_ngay: new Date(Date.now() + 86_400_000) });
    await assert.rejects(checkout(order()), (err) => err.statusCode === 400 && /chốt sổ/.test(err.message));
    assert.deepEqual(await counts(), { orders: 0, receipts: 0, shift: 0, stock: 5 });
  });

  it("cùng mã nhưng khác nội dung hoặc khác thu ngân thì từ chối", async () => {
    const body = order();
    await checkout(body);
    await assert.rejects(checkout({ ...body, giam_gia: 5_000 }), (err) => err.statusCode === 409);
    await assert.rejects(checkout(body, { ...user, _id: new ObjectId() }), (err) => err.statusCode === 409);
    assert.equal((await counts()).orders, 1);
  });

  it("mã giảm giá và tích điểm chỉ tính một lần khi gửi lại", async () => {
    await db.collection("doi_tac").insertOne({ ten: "Khách A", so_dien_thoai: "0900000001", loyalty_points: 0 });
    const body = order({ so_dien_thoai: "0900000001" });
    await checkout(body);
    await checkout(body);
    assert.equal(await db.collection("loyalty_ledger").countDocuments(), 1);
  });

  it("từ chối mã hoặc giờ bán sai định dạng; đơn không có mã vẫn bán như cũ", async () => {
    await assert.rejects(checkout(order({ client_order_id: "abc" })), (err) => err.statusCode === 400);
    await assert.rejects(checkout(order({ client_order_id: undefined, sold_at: new Date().toISOString() })), (err) => err.statusCode === 400);
    await checkout(order({ client_order_id: undefined }));
    await checkout(order({ client_order_id: undefined }));
    assert.equal((await counts()).orders, 2);
  });
});
