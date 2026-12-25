import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CHART_OF_ACCOUNTS, isPostableAccount } from "../src/config/chartOfAccounts.ts";
import {
  cashEntry, closingEntry, depreciationEntry, isBalanced, payrollEntry, productionEntry, purchaseEntry, returnEntry,
  saleEntry, stockAdjustmentEntry, summarizePayrollForLedger,
} from "../src/utils/ledgerRules.ts";
import { manualEntrySchema } from "../src/validators/ledger.schema.ts";

const manufactured = new Set(["TP"]);
const at = new Date("2026-12-10T03:00:00Z");
const lichSu = (to) => [{ to, at }];
/** { "131": 110, "511": -100 } : số dư Nợ - Có theo tài khoản. */
const net = (entry) => {
  const totals = {};
  for (const { tk, no, co } of entry.lines) totals[tk] = (totals[tk] ?? 0) + no - co;
  return Object.fromEntries(Object.entries(totals).filter(([, v]) => v !== 0));
};

describe("Định khoản theo Thông tư 99", () => {
  const sale = {
    _id: 1, ma_dh: "DH-1", tong_tien: 1_080_000, thue_tien: 80_000, thue_rate: 0.08, lich_su: lichSu("completed"),
    san_pham: [
      { loai_hang: "san_pham", ma_sp: "TP", so_luong: 2, gia_von: 200_000, thanh_tien_gia_von: 400_000 },
      { loai_hang: "san_pham", ma_sp: "HH", so_luong: 1, gia_von: 100_000, thanh_tien_gia_von: 100_000 },
    ],
  };

  it("bán hàng: doanh thu, thuế đầu ra, giá vốn tách thành phẩm và hàng hóa", () => {
    const entry = saleEntry(sale, manufactured);
    assert.deepEqual(net(entry), { 131: 1_080_000, 511: -1_000_000, 33311: -80_000, 632: 500_000, 155: -400_000, 156: -100_000 });
    assert.equal(entry.ky, "2026-12");
  });

  it("đơn POS giá gồm thuế: dùng số thuế trên hóa đơn đã xuất", () => {
    const pos = { ...sale, thue_tien: 0, tong_tien: 108_000, san_pham: [] };
    assert.equal(net(saleEntry(pos, manufactured))["511"], -108_000);
    assert.deepEqual(net(saleEntry(pos, manufactured, { netAmount: 100_000, taxAmount: 8_000 })), { 131: 108_000, 511: -100_000, 33311: -8_000 });
  });

  it("mua hàng: chiết khấu và phí vận chuyển phân bổ vào giá gốc, không lệch đồng lẻ", () => {
    const entry = purchaseEntry({
      _id: 2, ma_dh: "PN-1", tong_tien: 1_100_001, thue_tien: 100_000, lich_su: lichSu("confirmed"),
      san_pham: [{ loai_hang: "nguyen_lieu", thanh_tien: 700_000 }, { loai_hang: "san_pham", ma_sp: "HH", thanh_tien: 333_333 }],
    }, manufactured);
    const totals = net(entry);
    assert.equal(totals["152"] + totals["156"], 1_000_001);
    assert.equal(totals["331"], -1_100_001);
    assert.ok(isBalanced(entry.lines));
  });

  it("sản xuất: 152 giảm, 155 tăng, 621 và 154 tất toán", () => {
    const entry = productionEntry({ _id: 3, ma_dh: "SX-1", gia_tri_nguyen_lieu: 500_000, lich_su: lichSu("completed") }, 999);
    assert.deepEqual(net(entry), { 152: -500_000, 155: 500_000 });
    assert.equal(entry.uoc_tinh, false);
    assert.equal(productionEntry({ _id: 3, lich_su: lichSu("completed") }, 0), null);
  });

  it("thu chi: đối ứng theo hạng mục, hạng mục lạ treo chờ phân loại", () => {
    const voucher = { _id: 4, ma_phieu: "PT", loai_phieu: "thu", hang_muc: "thu_tien_ban_hang", so_tien: 50, phuong_thuc: "chuyen_khoan", ngay_ghi_nhan: at };
    assert.deepEqual(net(cashEntry(voucher)), { 112: 50, 131: -50 });
    assert.deepEqual(net(cashEntry({ ...voucher, loai_phieu: "chi", hang_muc: "chi_phi_van_hanh", phuong_thuc: "tien_mat" })), { 6428: 50, 111: -50 });
    assert.deepEqual(net(cashEntry({ ...voucher, hang_muc: "la" })), { 112: 50, 3388: -50 });
    assert.deepEqual(net(cashEntry({ ...voucher, hang_muc: "Thu tiền bán hàng" })), { 112: 50, 131: -50 });
    assert.deepEqual(net(cashEntry({ ...voucher, loai_phieu: "chi", hang_muc: "Chi mua nguyên vật liệu" })), { 331: 50, 112: -50 });
    assert.deepEqual(net(cashEntry({ ...voucher, loai_phieu: "chi", hang_muc: "Chi phí vận hành & mặt bằng xưởng" })), { 6428: 50, 112: -50 });
  });

  it("lương: 334 còn lại đúng bằng thực lĩnh, bảo hiểm và thuế vào đúng tài khoản", () => {
    const hach_toan = summarizePayrollForLedger([
      { phong_ban: "Xưởng sản xuất", bhxh_nld: 800, bhyt_nld: 150, bhtn_nld: 100, thue_tncn: 0, tong_bh_dn: 2_150, luong_thuc_nhan: 8_950 },
      { phong_ban: "Phòng Kế toán", bhxh_nld: 800, bhyt_nld: 150, bhtn_nld: 100, thue_tncn: 500, tong_bh_dn: 2_150, luong_thuc_nhan: 8_450 },
    ]);
    const entry = payrollEntry({ _id: 5, ma_chung_tu: "BL-2026-12", thang: 12, nam: 2026, tong_thuc_linh: 17_400, hach_toan });
    assert.deepEqual(net(entry), { 622: 12_150, 6421: 12_150, 334: -17_400, 3383: -5_100, 3384: -900, 3386: -400, 3335: -500 });
    assert.equal(entry.ky, "2026-12");
  });

  it("khấu hao theo bộ phận sử dụng", () => {
    const entry = depreciationEntry({ _id: 6, period_key: "2026-12", month: 12, year: 2026, entries: [
      { department: "Xưởng sản xuất", amount: 100 }, { department: "Phòng Kinh doanh", amount: 40 }, { department: "Văn phòng", amount: 10 },
    ] });
    assert.deepEqual(net(entry), { 6274: 100, 6414: 40, 6424: 10, 2141: -150 });
  });

  it("trả hàng: giảm doanh thu, thuế; chỉ hàng đạt QC mới nhập lại kho", () => {
    const rma = { _id: 7, ma_rma: "RMA", ma_dh: "DH-1", tong_tien_hoan: 108_000, completed_at: at, san_pham: [
      { ma_sp: "TP", so_luong: 1, qc_result: "nhap_lai_kho" }, { ma_sp: "HH", so_luong: 1, qc_result: "phe_pham" },
    ] };
    assert.deepEqual(net(returnEntry(rma, sale, manufactured)), { 521: 100_000, 33311: 8_000, 131: -108_000, 155: 200_000, 632: -200_000 });
  });

  it("kiểm kê thiếu và thừa treo chờ xử lý", () => {
    const slip = { _id: "abcdef123", loai: "nguyen_lieu", ma_hang: "NL", so_luong_dieu_chinh: -3, updated_at: at };
    assert.deepEqual(net(stockAdjustmentEntry(slip, 10, manufactured)), { 1381: 30, 152: -30 });
    assert.deepEqual(net(stockAdjustmentEntry({ ...slip, so_luong_dieu_chinh: 2 }, 10, manufactured)), { 152: 20, 3381: -20 });
  });

  it("kết chuyển: mọi tài khoản doanh thu, chi phí về 0, lãi vào 4212", () => {
    const balances = new Map([["511", -1000], ["521", 100], ["632", 500], ["6421", 150], ["622", 80], ["711", -20], ["131", 999]]);
    const totals = net(closingEntry(balances, 2026, 12));
    assert.deepEqual(totals, { 521: -100, 511: 1000, 154: 80, 622: -80, 632: -500, 6421: -150, 711: 20, 4212: -270 });
    assert.equal(net(closingEntry(new Map([["6421", 50]]), 2026, 12))["4212"], 50);
    assert.equal(closingEntry(new Map([["131", 5]]), 2026, 12), null);
  });

  it("mọi tài khoản dùng để hạch toán tự động đều là tài khoản chi tiết của TT99", () => {
    const used = ["111", "112", "131", "1331", "1381", "1388", "152", "154", "155", "156", "2141", "331", "33311", "3335", "334", "3381",
      "3383", "3384", "3386", "3388", "4212", "511", "521", "621", "622", "6274", "632", "6411", "6414", "6421", "6424", "6428", "711", "811", "911"];
    assert.deepEqual(used.filter((tk) => !isPostableAccount(tk)), []);
    assert.equal(Object.keys(CHART_OF_ACCOUNTS).length, 182);
    assert.equal(isPostableAccount("333"), false);
  });

  it("bút toán thủ công phải cân và dùng tài khoản hợp lệ", () => {
    const base = { ngay: "2026-12-01", dien_giai: "Góp vốn" };
    const ok = [{ tk: "112", no: 100 }, { tk: "41111", co: 100 }];
    assert.ok(manualEntrySchema.safeParse({ ...base, lines: ok }).success);
    assert.equal(manualEntrySchema.safeParse({ ...base, lines: [{ tk: "112", no: 100 }, { tk: "41111", co: 90 }] }).success, false);
    assert.equal(manualEntrySchema.safeParse({ ...base, lines: [{ tk: "112", no: 100 }, { tk: "411", co: 100 }] }).success, false);
    assert.equal(manualEntrySchema.safeParse({ ...base, lines: [{ tk: "112", no: 100, co: 100 }, ok[1]] }).success, false);
  });
});
