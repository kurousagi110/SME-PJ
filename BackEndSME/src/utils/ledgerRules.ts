/**
 * Quy tắc định khoản tự động theo Thông tư 99/2025/TT-BTC.
 * Toàn bộ là hàm thuần: nhận chứng từ, trả bút toán cân Nợ/Có, không chạm DB.
 */
import { allocate } from "../services/einvoice/invoiceBuilder.js";
import { toPercent } from "./vatPolicy.js";
import { toLocalDateKey } from "./date.js";

export interface LedgerLine {
  tk: string;
  no: number;
  co: number;
}

export type LedgerKind =
  | "ban_hang" | "mua_hang" | "san_xuat" | "thu_chi" | "luong" | "khau_hao" | "tra_hang" | "kiem_ke" | "ket_chuyen" | "thu_cong";

export interface LedgerEntry {
  _id: string;
  ngay: Date;
  ky: string;
  loai: LedgerKind;
  so_chung_tu: string;
  dien_giai: string;
  lines: LedgerLine[];
  tong: number;
  /** Giá trị ước tính theo giá vốn hiện tại: ghi một lần, đồng bộ sau không tính lại. */
  uoc_tinh: boolean;
}

export interface TaxSplit {
  netAmount: number;
  taxAmount: number;
}

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- chứng từ cũ không có schema cố định

const round = (value: unknown): number => Math.round(Number(value) || 0);
const debit = (tk: string, amount: number): LedgerLine => ({ tk, no: round(amount), co: 0 });
const credit = (tk: string, amount: number): LedgerLine => ({ tk, no: 0, co: round(amount) });

export const periodOf = (date: Date): string => toLocalDateKey(date).slice(0, 7);

export function isBalanced(lines: LedgerLine[]): boolean {
  const diff = lines.reduce((sum, line) => sum + line.no - line.co, 0);
  return diff === 0 && lines.some((line) => line.no > 0);
}

function entry(
  data: Pick<LedgerEntry, "_id" | "ngay" | "loai" | "so_chung_tu" | "dien_giai"> & { lines: LedgerLine[]; uoc_tinh?: boolean }
): LedgerEntry | null {
  const lines = data.lines.filter((line) => line.no !== 0 || line.co !== 0);
  if (!isBalanced(lines)) return null;
  return {
    ...data,
    lines,
    ky: periodOf(data.ngay),
    tong: lines.reduce((sum, line) => sum + line.no, 0),
    uoc_tinh: data.uoc_tinh ?? false,
  };
}

/** Ngày chứng từ chuyển sang trạng thái ghi sổ, đọc từ lịch sử đơn. */
export function statusDate(order: Doc, statuses: string[]): Date {
  const log = (order.lich_su ?? []).find((item: Doc) => statuses.includes(item.to));
  return new Date(log?.at ?? order.ngay_dat ?? order.created_at);
}

/** Thành phẩm tự sản xuất (có định mức) → 155; hàng mua về bán → 156. */
export function stockAccount(item: Doc, manufacturedCodes: ReadonlySet<string>): string {
  if (item.loai_hang === "nguyen_lieu") return "152";
  return manufacturedCodes.has(String(item.ma_sp ?? "")) ? "155" : "156";
}

function groupByAccount(items: Array<{ tk: string; amount: number }>): Array<{ tk: string; amount: number }> {
  const totals = new Map<string, number>();
  for (const { tk, amount } of items) totals.set(tk, (totals.get(tk) ?? 0) + amount);
  return [...totals].map(([tk, amount]) => ({ tk, amount }));
}

/** Bán hàng: 131 / 511 + 33311, kèm giá vốn 632 / 155, 156. Chiết khấu trên hóa đơn trừ thẳng vào doanh thu. */
export function saleEntry(order: Doc, manufacturedCodes: ReadonlySet<string>, invoiceTax?: TaxSplit): LedgerEntry | null {
  const total = round(order.tong_tien);
  const tax = invoiceTax ? round(invoiceTax.taxAmount) : round(order.thue_tien);
  const costs = groupByAccount(
    (order.san_pham ?? []).map((it: Doc) => ({ tk: stockAccount(it, manufacturedCodes), amount: round(it.thanh_tien_gia_von) }))
  );
  const costTotal = costs.reduce((sum, c) => sum + c.amount, 0);
  return entry({
    _id: `don_hang:${order._id}`,
    ngay: statusDate(order, ["completed"]),
    loai: "ban_hang",
    so_chung_tu: order.ma_dh,
    dien_giai: `Bán hàng ${order.khach_hang_ten ?? ""}`.trim(),
    lines: [
      debit("131", total), credit("511", total - tax), credit("33311", tax),
      debit("632", costTotal), ...costs.map((c) => credit(c.tk, c.amount)),
    ],
  });
}

/** Mua hàng: 152, 155, 156 + 1331 / 331. Phí vận chuyển và chiết khấu phân bổ vào giá gốc. */
export function purchaseEntry(order: Doc, manufacturedCodes: ReadonlySet<string>): LedgerEntry | null {
  const total = round(order.tong_tien);
  const tax = round(order.thue_tien);
  const groups = groupByAccount(
    (order.san_pham ?? []).map((it: Doc) => ({
      tk: stockAccount(it, manufacturedCodes),
      amount: Number(it.thanh_tien) || (Number(it.so_luong) || 0) * (Number(it.don_gia) || 0),
    }))
  );
  const shares = allocate(total - tax, groups.map((g) => g.amount));
  return entry({
    _id: `don_hang:${order._id}`,
    ngay: statusDate(order, ["confirmed", "completed"]),
    loai: "mua_hang",
    so_chung_tu: order.ma_dh,
    dien_giai: `Mua hàng ${order.nha_cung_cap_ten ?? ""}`.trim(),
    lines: [...groups.map((g, i) => debit(g.tk, shares[i])), debit("1331", tax), credit("331", total)],
  });
}

/** Nhập thành phẩm: xuất nguyên liệu 621/152 → tập hợp 154/621 → nhập kho 155/154. */
export function productionEntry(order: Doc, estimatedCost: number): LedgerEntry | null {
  const hasSnapshot = order.gia_tri_nguyen_lieu !== undefined;
  const cost = round(hasSnapshot ? order.gia_tri_nguyen_lieu : estimatedCost);
  return entry({
    _id: `don_hang:${order._id}`,
    ngay: statusDate(order, ["completed"]),
    loai: "san_xuat",
    so_chung_tu: order.ma_dh,
    dien_giai: "Xuất nguyên liệu và nhập kho thành phẩm",
    uoc_tinh: !hasSnapshot,
    lines: [debit("621", cost), credit("152", cost), debit("154", cost), credit("621", cost), debit("155", cost), credit("154", cost)],
  });
}

const CASH_COUNTERPART: Readonly<Record<string, string>> = {
  thu_ban_hang: "131",
  thu_tien_ban_hang: "131",
  thu_no_khach: "131",
  thu_ho_cod: "131",
  thu_khac: "711",
  chi_mua_hang: "331",
  chi_tien_mua_hang: "331",
  chi_tra_no_ncc: "331",
  chi_luong: "334",
  chi_luong_nhan_vien: "334",
  chi_hoan_tien_tra_hang: "131",
  chi_van_hanh: "6428",
  chi_phi_van_hanh: "6428",
  chi_khac: "811",
};
const DEPRECIATION_VOUCHER = /^KH-\d{4}-\d{2}$/;

/** Phiếu chi do chức năng khấu hao sinh ra: không có tiền ra thật, đã hạch toán ở bút toán khấu hao. */
export const isDepreciationVoucher = (voucher: Doc): boolean => DEPRECIATION_VOUCHER.test(String(voucher.ma_chung_tu ?? ""));

/** Phiếu cũ ghi hạng mục bằng câu chữ ("Thu tiền bán hàng") thay vì mã, nên nhận diện thêm theo từ khóa không dấu. */
const CASH_COUNTERPART_BY_LABEL: Record<"thu" | "chi", ReadonlyArray<[RegExp, string]>> = {
  thu: [[/ban hang|no khach|cong no|\bcod\b/, "131"]],
  chi: [
    [/hoan tien/, "131"],
    [/luong/, "334"],
    [/mua (hang|nguyen|vat tu)|tra no|nha cung cap/, "331"],
    [/van hanh|mat bang/, "6428"],
  ],
};

const removeAccents = (value: string): string =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

function findCounterpart(voucher: Doc): string | null {
  const category = String(voucher.hang_muc ?? "");
  if (Object.hasOwn(CASH_COUNTERPART, category)) return CASH_COUNTERPART[category];
  const label = removeAccents(category);
  const rules = CASH_COUNTERPART_BY_LABEL[voucher.loai_phieu === "thu" ? "thu" : "chi"];
  return rules.find(([pattern]) => pattern.test(label))?.[1] ?? null;
}

export const isUnmappedVoucher = (voucher: Doc): boolean => findCounterpart(voucher) === null;

/** Thu/chi: 111 hoặc 112 đối ứng theo hạng mục. Hạng mục lạ treo ở 3388/1388 chờ phân loại. */
export function cashEntry(voucher: Doc): LedgerEntry | null {
  const isReceipt = voucher.loai_phieu === "thu";
  const amount = round(voucher.so_tien);
  const cash = voucher.phuong_thuc === "chuyen_khoan" ? "112" : "111";
  const counterpart = findCounterpart(voucher) ?? (isReceipt ? "3388" : "1388");
  return entry({
    _id: `so_quy:${voucher._id}`,
    ngay: new Date(voucher.ngay_ghi_nhan),
    loai: "thu_chi",
    so_chung_tu: voucher.ma_phieu,
    dien_giai: voucher.ghi_chu || (isReceipt ? "Thu tiền" : "Chi tiền"),
    lines: isReceipt ? [debit(cash, amount), credit(counterpart, amount)] : [debit(counterpart, amount), credit(cash, amount)],
  });
}

type CostCenter = "production" | "sales" | "admin";

function costCenterOf(department: unknown): CostCenter {
  const name = String(department ?? "").toLowerCase();
  if (/sản xuất|san xuat|xưởng|xuong/.test(name)) return "production";
  if (/kinh doanh|bán hàng|ban hang|marketing/.test(name)) return "sales";
  return "admin";
}

const SALARY_ACCOUNT: Record<CostCenter, string> = { production: "622", sales: "6411", admin: "6421" };
const DEPRECIATION_ACCOUNT: Record<CostCenter, string> = { production: "6274", sales: "6414", admin: "6424" };

export interface PayrollLedgerSummary {
  chi_phi: Record<string, { luong: number; bao_hiem_dn: number }>;
  bhxh: number;
  bhyt: number;
  bhtn: number;
  thue_tncn: number;
  thuc_linh: number;
}

// Phần doanh nghiệp đóng 21,5% gồm BHXH 17,5% (kể cả tai nạn lao động), BHYT 3%, BHTN 1%.
const EMPLOYER_INSURANCE_PARTS = [17.5, 3, 1];

/** Tổng hợp bảng lương lúc chi trả; lưu lại vì bảng lương được tính động theo chấm công. */
export function summarizePayrollForLedger(items: Doc[]): PayrollLedgerSummary {
  const summary: PayrollLedgerSummary = { chi_phi: {}, bhxh: 0, bhyt: 0, bhtn: 0, thue_tncn: 0, thuc_linh: 0 };
  for (const item of items) {
    const account = SALARY_ACCOUNT[costCenterOf(item.phong_ban)];
    const employee = { bhxh: round(item.bhxh_nld), bhyt: round(item.bhyt_nld), bhtn: round(item.bhtn_nld), tax: round(item.thue_tncn) };
    const net = round(item.luong_thuc_nhan);
    const employer = round(item.tong_bh_dn);
    const [bhxh, bhyt, bhtn] = allocate(employer, EMPLOYER_INSURANCE_PARTS);
    const cost = (summary.chi_phi[account] ??= { luong: 0, bao_hiem_dn: 0 });
    // Lương gộp dựng từ thực lĩnh + khoản trừ để 334 luôn tất toán đúng bằng số đã chi.
    cost.luong += net + employee.bhxh + employee.bhyt + employee.bhtn + employee.tax;
    cost.bao_hiem_dn += employer;
    summary.bhxh += employee.bhxh + bhxh;
    summary.bhyt += employee.bhyt + bhyt;
    summary.bhtn += employee.bhtn + bhtn;
    summary.thue_tncn += employee.tax;
    summary.thuc_linh += net;
  }
  return summary;
}

const endOfMonth = (year: number, month: number): Date => new Date(year, month, 0, 12, 0, 0);

/** Lương: 622, 6411, 6421 / 334; trích bảo hiểm và thuế TNCN 334, chi phí / 3383, 3384, 3386, 3335. */
export function payrollEntry(payroll: Doc): LedgerEntry | null {
  const summary = payroll.hach_toan as PayrollLedgerSummary | undefined;
  const base = {
    _id: `bang_luong_chot:${payroll._id}`,
    ngay: endOfMonth(Number(payroll.nam), Number(payroll.thang)),
    loai: "luong" as const,
    so_chung_tu: payroll.ma_chung_tu,
    dien_giai: `Lương tháng ${payroll.thang}/${payroll.nam}`,
  };
  if (!summary) {
    // Kỳ lương chi trước khi có sổ cái: chỉ biết số thực lĩnh.
    return entry({ ...base, uoc_tinh: true, lines: [debit("6421", payroll.tong_thuc_linh), credit("334", payroll.tong_thuc_linh)] });
  }
  const costs = Object.entries(summary.chi_phi);
  const gross = costs.reduce((sum, [, cost]) => sum + cost.luong, 0);
  return entry({
    ...base,
    lines: [
      ...costs.map(([tk, cost]) => debit(tk, cost.luong + cost.bao_hiem_dn)),
      credit("334", gross),
      debit("334", gross - summary.thuc_linh),
      credit("3383", summary.bhxh), credit("3384", summary.bhyt), credit("3386", summary.bhtn), credit("3335", summary.thue_tncn),
    ],
  });
}

/** Khấu hao: 6274, 6414, 6424 / 2141 theo bộ phận sử dụng. */
export function depreciationEntry(run: Doc): LedgerEntry | null {
  const costs = groupByAccount(
    (run.entries ?? []).map((it: Doc) => ({ tk: DEPRECIATION_ACCOUNT[costCenterOf(it.department)], amount: round(it.amount) }))
  );
  return entry({
    _id: `depreciation_logs:${run._id}`,
    ngay: endOfMonth(Number(run.year), Number(run.month)),
    loai: "khau_hao",
    so_chung_tu: `KH-${run.period_key}`,
    dien_giai: `Khấu hao TSCĐ kỳ ${run.period_key}`,
    lines: [...costs.map((c) => debit(c.tk, c.amount)), credit("2141", costs.reduce((sum, c) => sum + c.amount, 0))],
  });
}

/** Hàng bán bị trả lại: 521 + 33311 / 131; hàng đạt QC nhập lại kho 155, 156 / 632 theo giá vốn lúc bán. */
export function returnEntry(
  rma: Doc, order: Doc | undefined, manufacturedCodes: ReadonlySet<string>, invoiceTaxRate?: number
): LedgerEntry | null {
  const refund = round(rma.tong_tien_hoan);
  const rate = Math.max(0, invoiceTaxRate ?? (round(order?.thue_tien) > 0 ? toPercent(order?.thue_rate) : 0));
  const net = Math.round(refund / (1 + rate / 100));
  const unitCosts = new Map<string, number>((order?.san_pham ?? []).map((it: Doc) => [String(it.ma_sp), Number(it.gia_von) || 0]));
  const restocked = groupByAccount(
    (rma.san_pham ?? [])
      .filter((it: Doc) => it.qc_result === "nhap_lai_kho")
      .map((it: Doc) => ({
        tk: stockAccount(it, manufacturedCodes),
        amount: round((unitCosts.get(String(it.ma_sp)) ?? 0) * (Number(it.so_luong) || 0)),
      }))
  );
  return entry({
    _id: `doi_tra_hang:${rma._id}`,
    ngay: new Date(rma.completed_at),
    loai: "tra_hang",
    so_chung_tu: rma.ma_rma,
    dien_giai: `Hàng bán bị trả lại, đơn gốc ${rma.ma_dh}`,
    lines: [
      debit("521", net), debit("33311", refund - net), credit("131", refund),
      ...restocked.map((r) => debit(r.tk, r.amount)), credit("632", restocked.reduce((sum, r) => sum + r.amount, 0)),
    ],
  });
}

/** Kiểm kê: thiếu treo 1381, thừa treo 3381, chờ quyết định xử lý. */
export function stockAdjustmentEntry(slip: Doc, unitCost: number, manufacturedCodes: ReadonlySet<string>): LedgerEntry | null {
  const quantity = Number(slip.so_luong_dieu_chinh) || 0;
  const amount = round(Math.abs(quantity) * unitCost);
  const isMaterial = slip.loai === "nguyen_lieu";
  const stock = isMaterial ? "152" : stockAccount({ ma_sp: slip.ma_hang }, manufacturedCodes);
  return entry({
    _id: `dieu_chinh_kho:${slip._id}`,
    ngay: new Date(slip.updated_at),
    loai: "kiem_ke",
    so_chung_tu: `KK-${String(slip._id).slice(-6).toUpperCase()}`,
    dien_giai: `Kiểm kê ${quantity < 0 ? "thiếu" : "thừa"} ${slip.ten_hang ?? slip.ma_hang}`,
    uoc_tinh: true,
    lines: quantity < 0 ? [debit("1381", amount), credit(stock, amount)] : [debit(stock, amount), credit("3381", amount)],
  });
}

/** Số dư (Nợ - Có) phát sinh trong kỳ của từng tài khoản. */
export type AccountBalances = ReadonlyMap<string, number>;

const PRODUCTION_COST = /^(621|622|623|627)/;
const RESULT_ACCOUNT = /^(511|515|632|635|641|642|711|811|821)/;

/**
 * Kết chuyển cuối kỳ: 521 → 511, chi phí sản xuất → 154, doanh thu và chi phí → 911, lãi/lỗ → 4212.
 * Không tự tính thuế TNDN và không tự phân bổ 154 → 155 vì cần kế toán quyết định.
 */
export function closingEntry(balances: AccountBalances, year: number, month: number): LedgerEntry | null {
  const lines: LedgerLine[] = [];
  const clear = (from: string, balance: number, to: string): void => {
    if (balance > 0) lines.push(debit(to, balance), credit(from, balance));
    else if (balance < 0) lines.push(debit(from, -balance), credit(to, -balance));
  };

  const reductions = balances.get("521") ?? 0;
  clear("521", reductions, "511");
  let result = 0;
  for (const [tk, rawBalance] of [...balances].sort(([a], [b]) => a.localeCompare(b))) {
    if (PRODUCTION_COST.test(tk)) clear(tk, rawBalance, "154");
    if (!RESULT_ACCOUNT.test(tk)) continue;
    const balance = tk === "511" ? rawBalance + reductions : rawBalance;
    clear(tk, balance, "911");
    result += balance;
  }
  if (reductions !== 0 && !balances.has("511")) {
    clear("511", reductions, "911");
    result += reductions;
  }
  clear("911", result, "4212");

  const period = `${year}-${String(month).padStart(2, "0")}`;
  return entry({
    _id: `ket_chuyen:${period}`,
    ngay: endOfMonth(year, month),
    loai: "ket_chuyen",
    so_chung_tu: `KC-${period}`,
    dien_giai: `Kết chuyển cuối kỳ ${month}/${year}`,
    lines,
  });
}
