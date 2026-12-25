import { randomUUID } from "node:crypto";
import { CHART_OF_ACCOUNTS } from "../config/chartOfAccounts.js";
import EInvoiceDAO from "../models/eInvoiceDAO.js";
import { bomFromSanPhamDoc } from "../models/donHangHelpers.js";
import LedgerDAO, { type DateRange } from "../models/ledgerDAO.js";
import ApiError from "../utils/ApiError.js";
import {
  cashEntry, closingEntry, depreciationEntry, isDepreciationVoucher, isUnmappedVoucher, payrollEntry, periodOf,
  productionEntry, purchaseEntry, returnEntry, saleEntry, statusDate, stockAdjustmentEntry, type LedgerEntry,
} from "../utils/ledgerRules.js";
import type { ManualEntryInput } from "../validators/ledger.schema.js";

const RESULT_ACCOUNTS = /^(511|515|521|621|622|623|627|632|635|641|642|711|811|821|911)/;

export interface SyncReport {
  da_ghi: number;
  da_xoa: number;
  canh_bao: string[];
}

export function monthRange(year: number, month: number): DateRange {
  return { from: new Date(year, month - 1, 1), to: new Date(year, month, 0, 23, 59, 59, 999) };
}

const isWithin = (date: Date, { from, to }: DateRange): boolean => date >= from && date <= to;

function sameContent(a: LedgerEntry, b: LedgerEntry): boolean {
  const content = (e: LedgerEntry): string =>
    JSON.stringify([e.ngay.getTime(), e.so_chung_tu, e.dien_giai, e.uoc_tinh, e.lines.map((l) => [l.tk, l.no, l.co])]);
  return content(a) === content(b);
}

export default class LedgerService {
  private static async assertOpen(date: Date): Promise<void> {
    const locked = await LedgerDAO.lockedRanges();
    if (locked.some((range) => isWithin(date, range))) {
      throw ApiError.badRequest(`Kỳ ${periodOf(date)} đã chốt sổ, không ghi thêm bút toán được`, "PERIOD_LOCKED");
    }
  }

  private static async buildEntries(range: DateRange): Promise<{ entries: LedgerEntry[]; warnings: string[] }> {
    const src = await LedgerDAO.loadSources(range);
    const warnings: string[] = [];
    const manufactured = new Set(
      src.products.filter((p) => bomFromSanPhamDoc(p).length > 0).map((p) => String(p.ma_sp))
    );
    const materialCosts = new Map(src.materials.map((m) => [String(m.ma_nl), Number(m.gia_von || m.gia_nhap) || 0]));
    const products = new Map(src.products.map((p) => [String(p.ma_sp), p]));

    const orderIds = [...src.orders, ...src.returnedOrders].map((o) => String(o._id));
    const invoices = new Map((await EInvoiceDAO.issuedAmong(orderIds)).map((i) => [i.order_id, i.invoice]));

    const estimateMaterials = (order: (typeof src.orders)[number]): number =>
      (order.san_pham ?? []).reduce((sum: number, line: { ma_sp?: string; so_luong?: number }) => {
        const unit = bomFromSanPhamDoc(products.get(String(line.ma_sp)))
          .reduce((acc, item) => acc + item.dinh_muc * (materialCosts.get(String(item.ma_nl)) ?? 0), 0);
        return sum + unit * (Number(line.so_luong) || 0);
      }, 0);

    const built: Array<LedgerEntry | null> = [];
    let skipped = 0;
    const add = (code: string, entry: LedgerEntry | null): void => {
      if (!entry) {
        skipped += 1;
        if (skipped <= 5) warnings.push(`${code}: giá trị bằng 0 hoặc không cân, chưa hạch toán`);
      }
      built.push(entry);
    };

    for (const order of src.orders) {
      if (order.loai_don === "sale") add(order.ma_dh, saleEntry(order, manufactured, invoices.get(String(order._id))));
      else if (order.loai_don === "purchase_receipt") add(order.ma_dh, purchaseEntry(order, manufactured));
      else add(order.ma_dh, productionEntry(order, estimateMaterials(order)));
    }

    const salesWithoutCost = src.orders.filter(
      (o) => o.loai_don === "sale"
        && isWithin(statusDate(o, ["completed"]), range)
        && !(o.san_pham ?? []).some((line: { thanh_tien_gia_von?: number }) => Number(line.thanh_tien_gia_von) > 0)
    );
    if (salesWithoutCost.length > 0) {
      warnings.push(
        `${salesWithoutCost.length} đơn bán không có giá vốn nên lãi đang cao hơn thực tế. Bổ sung bút toán 632/155, 156: ${salesWithoutCost.slice(0, 5).map((o) => o.ma_dh).join(", ")}`
      );
    }

    const depreciationVouchers = src.vouchers.filter(isDepreciationVoucher);
    if (depreciationVouchers.length > 0) {
      warnings.push(
        `${depreciationVouchers.length} phiếu chi khấu hao (KH-...) đang làm giảm quỹ dù không có tiền ra. Sổ cái đã bỏ qua; nên hủy các phiếu này trong Sổ quỹ.`
      );
    }
    const vouchers = src.vouchers.filter((v) => !isDepreciationVoucher(v));
    const unmapped = vouchers.filter(isUnmappedVoucher);
    if (unmapped.length > 0) {
      warnings.push(`${unmapped.length} phiếu thu chi có hạng mục lạ, đang treo ở 1388/3388 chờ phân loại: ${unmapped.slice(0, 5).map((v) => v.ma_phieu).join(", ")}`);
    }
    vouchers.forEach((v) => add(v.ma_phieu, cashEntry(v)));

    if (src.payrolls.some((p) => !p.hach_toan)) {
      warnings.push("Có kỳ lương chi trước khi bật sổ cái: chỉ ghi được số thực lĩnh, cần bổ sung bảo hiểm và thuế TNCN bằng bút toán thủ công.");
    }
    src.payrolls.forEach((p) => add(p.ma_chung_tu, payrollEntry(p)));
    src.depreciations.forEach((d) => add(`KH-${d.period_key}`, depreciationEntry(d)));

    const returnedOrders = new Map(src.returnedOrders.map((o) => [String(o._id), o]));
    for (const rma of src.returns) {
      const id = String(rma.order_id);
      add(rma.ma_rma, returnEntry(rma, returnedOrders.get(id), manufactured, invoices.get(id)?.taxRate));
    }
    for (const slip of src.adjustments) {
      const cost = materialCosts.get(String(slip.ma_hang)) ?? (Number(products.get(String(slip.ma_hang))?.gia_von) || 0);
      add(slip.ma_hang, stockAdjustmentEntry(slip, cost, manufactured));
    }
    if (skipped > 5) warnings.push(`Còn ${skipped - 5} chứng từ khác chưa hạch toán được`);

    const entries = built.filter((e): e is LedgerEntry => e !== null && isWithin(e.ngay, range));
    return { entries, warnings };
  }

  /**
   * Dựng lại bút toán tự động của một tháng từ chứng từ gốc. Chạy lại nhiều lần cho cùng kết quả.
   * Ngày thuộc kỳ đã chốt không bị sửa; chênh lệch được báo để kế toán ghi bút toán điều chỉnh.
   */
  static async sync(year: number, month: number, actor: string): Promise<SyncReport> {
    const range = monthRange(year, month);
    const { entries, warnings } = await LedgerService.buildEntries(range);
    const existing = new Map((await LedgerDAO.findAuto(range, entries.map((e) => e._id))).map((e) => [e._id, e]));
    const locked = await LedgerDAO.lockedRanges();
    const isLocked = (date: Date): boolean => locked.some((lockedRange) => isWithin(date, lockedRange));

    const upserts: LedgerEntry[] = [];
    let blocked = 0;
    for (const entry of entries) {
      const current = existing.get(entry._id);
      if (current && (current.uoc_tinh && entry.uoc_tinh || sameContent(current, entry))) continue;
      if (isLocked(entry.ngay) || (current && isLocked(current.ngay))) blocked += 1;
      else upserts.push(entry);
    }

    const wanted = new Set(entries.map((e) => e._id));
    const removedIds: string[] = [];
    for (const current of existing.values()) {
      if (wanted.has(current._id)) continue;
      if (isLocked(current.ngay)) blocked += 1;
      else removedIds.push(current._id);
    }
    if (blocked > 0) {
      warnings.push(`${blocked} chứng từ thuộc kỳ đã chốt lệch với sổ cái. Mở khóa kỳ hoặc ghi bút toán điều chỉnh.`);
    }
    await LedgerDAO.applySync(upserts, removedIds, actor);
    return { da_ghi: upserts.length, da_xoa: removedIds.length, canh_bao: warnings };
  }

  static async closeMonth(year: number, month: number, actor: string): Promise<LedgerEntry> {
    const range = monthRange(year, month);
    await LedgerService.assertOpen(range.to);
    const movements = await LedgerDAO.movements(range, `ket_chuyen:${year}-${String(month).padStart(2, "0")}`);
    // Gồm cả số dư đầu kỳ: tháng trước quên kết chuyển thì dồn vào tháng này, không bị bỏ sót.
    const entry = closingEntry(new Map(movements.map((m) => [m.tk, m.dau_ky + m.ps_no - m.ps_co])), year, month);
    if (!entry) throw ApiError.badRequest("Không có doanh thu hoặc chi phí để kết chuyển", "NOTHING_TO_CLOSE");
    await LedgerDAO.save(entry, actor);
    return entry;
  }

  static async addManual(input: ManualEntryInput, actor: string): Promise<LedgerEntry> {
    const ngay = new Date(`${input.ngay}T12:00:00`);
    await LedgerService.assertOpen(ngay);
    const id = randomUUID();
    const entry: LedgerEntry = {
      _id: `thu_cong:${id}`,
      ngay,
      ky: periodOf(ngay),
      loai: "thu_cong",
      so_chung_tu: input.so_chung_tu || `PKT-${id.slice(0, 8).toUpperCase()}`,
      dien_giai: input.dien_giai,
      lines: input.lines,
      tong: input.lines.reduce((sum, line) => sum + line.no, 0),
      uoc_tinh: false,
    };
    await LedgerDAO.save(entry, actor);
    return entry;
  }

  static async removeManual(id: string): Promise<LedgerEntry> {
    const entry = await LedgerDAO.findById(id);
    if (!entry || entry.auto) throw ApiError.notFound("Chỉ xóa được bút toán thủ công hoặc kết chuyển");
    await LedgerService.assertOpen(entry.ngay);
    await LedgerDAO.remove(id);
    return entry;
  }

  static async journal(year: number, month: number, options: { account?: string; page: number; limit: number }) {
    return LedgerDAO.list(monthRange(year, month), options);
  }

  static async trialBalance(year: number, month: number) {
    const movements = await LedgerDAO.movements(monthRange(year, month));
    const rows = movements.map((m) => {
      const closing = m.dau_ky + m.ps_no - m.ps_co;
      return {
        tk: m.tk,
        ten: CHART_OF_ACCOUNTS[m.tk] ?? "",
        dau_no: Math.max(0, m.dau_ky), dau_co: Math.max(0, -m.dau_ky),
        ps_no: m.ps_no, ps_co: m.ps_co,
        cuoi_no: Math.max(0, closing), cuoi_co: Math.max(0, -closing),
      };
    });
    const total = (key: "dau_no" | "dau_co" | "ps_no" | "ps_co" | "cuoi_no" | "cuoi_co"): number =>
      rows.reduce((sum, row) => sum + row[key], 0);
    return {
      rows,
      tong: {
        dau_no: total("dau_no"), dau_co: total("dau_co"), ps_no: total("ps_no"),
        ps_co: total("ps_co"), cuoi_no: total("cuoi_no"), cuoi_co: total("cuoi_co"),
      },
      can_ket_chuyen: rows.some((row) => RESULT_ACCOUNTS.test(row.tk) && row.cuoi_no + row.cuoi_co > 0),
    };
  }
}
