// Chạy với MongoDB replica set thật: MONGO_TEST_URI=... npm run test:integration
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { MongoClient, ObjectId } from "mongodb";

const uri = process.env.MONGO_TEST_URI;
const dbName = `sme_test_ledger_${process.pid}`;
process.env.SME_DB_NAME = dbName;
Object.assign(process.env, { EINVOICE_USERNAME: "u", EINVOICE_PASSWORD: "p" });
delete process.env.EINVOICE_MODE;

const { setDB } = await import("../../src/config/database.ts");
const { default: EInvoiceDAO } = await import("../../src/models/eInvoiceDAO.ts");
const { default: FixedAssetDAO } = await import("../../src/models/fixedAssetDAO.ts");
const { default: LedgerDAO } = await import("../../src/models/ledgerDAO.ts");
const { EInvoiceService } = await import("../../src/services/einvoiceService.ts");
const { default: LedgerService } = await import("../../src/services/ledgerService.ts");

const config = {
  mode: "live", provider: "viettel", baseUrl: "https://api.example.vn", series: "1C26TAA", templateCode: "",
  defaultTaxRate: 8, autoIssuePos: true, customTemplate: null,
};
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });

describe("Hóa đơn điện tử và sổ cái trên MongoDB thật", { skip: uri ? false : "Chưa đặt MONGO_TEST_URI" }, () => {
  const realFetch = globalThis.fetch;
  let client;
  let db;
  let orderId;
  let published;

  before(async () => {
    client = await new MongoClient(uri).connect();
    db = client.db(dbName);
    setDB(db, client);
    await EInvoiceDAO.injectDB(client);
    await LedgerDAO.injectDB(client);
  });
  after(async () => {
    await db.dropDatabase();
    await client.close();
  });
  afterEach(() => { globalThis.fetch = realFetch; });

  beforeEach(async () => {
    for (const c of await db.collections()) await c.deleteMany({});
    const at = new Date(2026, 11, 10, 9);
    orderId = new ObjectId();
    await db.collection("san_pham").insertOne({ ma_sp: "TP", gia_von: 30_000, nguyen_lieu: [{ ma_nl: "NL", so_luong: 2 }] });
    await db.collection("nguyen_lieu").insertOne({ ma_nl: "NL", gia_von: 10_000 });
    await db.collection("don_hang").insertOne({
      _id: orderId, ma_dh: "DH-1", loai_don: "sale", trang_thai: "completed", khach_hang_ten: "Khách lẻ", tong_tien: 108_000,
      thue_tien: 0, thue_rate: 0, lich_su: [{ to: "completed", at }], created_at: at, updated_at: at,
      san_pham: [{ loai_hang: "san_pham", ma_sp: "TP", ten_sp: "Bàn", so_luong: 1, don_gia: 108_000, thanh_tien: 108_000, thanh_tien_gia_von: 30_000 }],
    });
    await db.collection("so_quy").insertOne({
      ma_phieu: "PT-1", loai_phieu: "thu", hang_muc: "thu_tien_ban_hang", so_tien: 108_000, phuong_thuc: "tien_mat",
      trang_thai: "active", ngay_ghi_nhan: at, ma_chung_tu: "DH-1",
    });
    published = 0;
    globalThis.fetch = async (url) => {
      if (String(url).endsWith("/auth/login")) return reply({ access_token: "T" });
      published += 1;
      return reply({ errorCode: null, result: { invoiceNo: "C26TAA1", reservationCode: "R" } });
    };
    await EInvoiceService.saveConfig(config, "admin");
  });

  const id = () => String(orderId);
  const record = () => EInvoiceDAO.findByOrder(id());
  const balances = async (year = 2026, month = 12) =>
    Object.fromEntries((await LedgerService.trialBalance(year, month)).rows.map((r) => [r.tk, r.cuoi_no - r.cuoi_co]));

  it("thuế suất tự động theo ngày giao hàng: 2026 là 8%, từ 2027 là 10%", async () => {
    assert.equal((await EInvoiceService.issueForOrder(id(), {}, "kt")).invoice.taxRate, 8);

    const nextYear = { _id: new ObjectId(), ma_dh: "DH-2027", lich_su: [{ to: "completed", at: new Date(2027, 0, 2, 9) }] };
    await db.collection("don_hang").insertOne({ ...(await db.collection("don_hang").findOne({ _id: orderId })), ...nextYear });
    const issued = await EInvoiceService.issueForOrder(String(nextYear._id), {}, "kt");
    assert.equal(issued.invoice.taxRate, 10);
    assert.equal(issued.invoice.total, 108_000);
  });

  it("trích khấu hao không tạo phiếu chi, sổ cái vẫn ghi chi phí", async () => {
    await FixedAssetDAO.injectDB(client);
    await FixedAssetDAO.createAsset({ ten_tai_san: "Máy cưa", original_cost: 12_000_000, useful_life_months: 12 });
    const run = await FixedAssetDAO.runMonthlyDepreciation({ month: 12, year: 2026, postToCashbook: true });
    assert.equal(run.doc.total_depreciation, 1_000_000);
    assert.equal(await db.collection("so_quy").countDocuments({ loai_phieu: "chi" }), 0);
    await LedgerService.sync(2026, 12);
    assert.equal((await balances())["2141"], -1_000_000);
  });

  it("10 lần bấm xuất cùng lúc chỉ gửi hãng một hóa đơn", async () => {
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => EInvoiceService.issueForOrder(id(), {}, "kt")));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(published, 1);
    assert.equal((await record()).result.invoiceNumber, "C26TAA1");
    assert.equal((await EInvoiceService.listPendingOrders()).length, 0);
  });

  it("mất mạng giữa chừng: khóa gửi lại, chỉ mở sau khi người dùng xác nhận", async () => {
    const ok = globalThis.fetch;
    globalThis.fetch = async (url) => { if (String(url).endsWith("/auth/login")) return reply({ access_token: "T" }); throw new Error("reset"); };
    await assert.rejects(EInvoiceService.issueForOrder(id(), {}, "kt"), /không gửi lại/);
    assert.equal((await record()).status, "uncertain");

    globalThis.fetch = ok;
    await assert.rejects(EInvoiceService.issueForOrder(id(), {}, "kt"), /đang chờ đối chiếu/);
    assert.equal(published, 0);

    await EInvoiceService.resolve(id(), { outcome: "not_issued", note: "Đã kiểm tra trang hãng" }, "ktt");
    assert.equal((await EInvoiceService.issueForOrder(id(), {}, "kt")).status, "issued");
    await assert.rejects(EInvoiceService.resolve(id(), { outcome: "not_issued", note: "x" }, "ktt"), /không ở trạng thái/);
  });

  it("chế độ xem trước không gọi mạng, không sinh số và không chặn xuất thật", async () => {
    await EInvoiceService.saveConfig({ ...config, mode: "mock" }, "admin");
    const preview = await EInvoiceService.issueForOrder(id(), {}, "kt");
    assert.equal(preview.isMock, true);
    assert.equal(preview.invoiceNumber, null);
    assert.equal(published, 0);
    assert.equal((await EInvoiceService.listPendingOrders()).length, 1);
    await EInvoiceService.saveConfig(config, "admin");
    assert.equal((await EInvoiceService.issueForOrder(id(), {}, "kt")).status, "issued");
  });

  it("không lưu được mẫu dùng tên biến sai", async () => {
    const status = await EInvoiceService.getAdapterStatus();
    const template = structuredClone(status.supported_providers.find((p) => p.code === "custom").template);
    template.publish.body = { total: "{{invoice.tongTien}}" };
    await assert.rejects(EInvoiceService.saveConfig({ ...config, customTemplate: template }, "admin"), /invoice\.tongTien/);
  });

  it("hạch toán hai lần không nhân đôi; xuất hóa đơn xong thì tách thuế khỏi doanh thu", async () => {
    assert.equal((await LedgerService.sync(2026, 12, "kt")).da_ghi, 2);
    assert.equal((await LedgerService.sync(2026, 12, "kt")).da_ghi, 0);
    assert.deepEqual(await balances(), { 111: 108_000, 131: 0, 155: -30_000, 511: -108_000, 632: 30_000 });

    await EInvoiceService.issueForOrder(id(), {}, "kt");
    assert.equal((await LedgerService.sync(2026, 12, "kt")).da_ghi, 1);
    const after = await balances();
    assert.equal(after["511"], -100_000);
    assert.equal(after["33311"], -8_000);
  });

  it("hủy chứng từ thì bút toán tự động bị gỡ; kỳ đã chốt thì chỉ cảnh báo", async () => {
    await LedgerService.sync(2026, 12, "kt");
    await db.collection("so_quy").updateOne({ ma_phieu: "PT-1" }, { $set: { trang_thai: "cancelled" } });
    await db.collection("ky_ke_toan").insertOne({
      ky: "2026-12", trang_thai: "closed", tu_ngay: new Date(2026, 11, 1), den_ngay: new Date(2026, 11, 31, 23, 59, 59, 999),
    });
    const locked = await LedgerService.sync(2026, 12, "kt");
    assert.equal(locked.da_xoa, 0);
    assert.ok(locked.canh_bao.some((w) => w.includes("đã chốt")));
    await assert.rejects(LedgerService.closeMonth(2026, 12, "kt"), /đã chốt sổ/);

    await db.collection("ky_ke_toan").deleteMany({});
    assert.equal((await LedgerService.sync(2026, 12, "kt")).da_xoa, 1);
    assert.equal((await balances())["111"], undefined);
  });

  it("kết chuyển đưa lãi vào 4212, chạy lại không cộng dồn, số dư mang sang tháng sau", async () => {
    await LedgerService.sync(2026, 12, "kt");
    assert.equal((await LedgerService.trialBalance(2026, 12)).can_ket_chuyen, true);
    await LedgerService.closeMonth(2026, 12, "kt");
    await LedgerService.closeMonth(2026, 12, "kt");
    const report = await LedgerService.trialBalance(2026, 12);
    assert.equal(report.can_ket_chuyen, false);
    assert.equal(report.tong.ps_no, report.tong.ps_co);
    assert.equal(report.tong.cuoi_no, report.tong.cuoi_co);
    assert.equal((await balances())["4212"], -78_000);
    const next = (await LedgerService.trialBalance(2027, 1)).rows.find((r) => r.tk === "4212");
    assert.equal(next.dau_co, 78_000);
  });

  it("bút toán thủ công còn nguyên sau khi đồng bộ", async () => {
    const entry = await LedgerService.addManual(
      { ngay: "2026-12-01", dien_giai: "Góp vốn", lines: [{ tk: "112", no: 500, co: 0 }, { tk: "41111", no: 0, co: 500 }] }, "kt"
    );
    await LedgerService.sync(2026, 12, "kt");
    assert.equal((await balances())["112"], 500);
    await LedgerService.removeManual(entry._id);
    await assert.rejects(LedgerService.removeManual(`don_hang:${id()}`), /thủ công/);
  });
});
