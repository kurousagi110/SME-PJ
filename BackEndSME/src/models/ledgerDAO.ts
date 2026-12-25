import type { AnyBulkWriteOperation, Collection, Db, Document, MongoClient } from "mongodb";
import type { LedgerEntry } from "../utils/ledgerRules.js";

export interface StoredLedgerEntry extends LedgerEntry {
  /** true: sinh từ chứng từ, được phép cập nhật khi đồng bộ. */
  auto: boolean;
  nguoi_tao: string;
  updated_at: Date;
}

export interface DateRange {
  from: Date;
  to: Date;
}

export interface AccountMovement {
  tk: string;
  dau_ky: number;
  ps_no: number;
  ps_co: number;
}

let db: Db | null = null;

function database(): Db {
  if (!db) throw new Error("LedgerDAO chưa được khởi tạo");
  return db;
}
const entries = (): Collection<StoredLedgerEntry> => database().collection<StoredLedgerEntry>("but_toan");

export default class LedgerDAO {
  static async injectDB(client: MongoClient): Promise<void> {
    db = client.db(process.env.SME_DB_NAME || process.env.DB_NAME);
    await entries().createIndex({ ngay: 1 });
    await entries().createIndex({ "lines.tk": 1, ngay: 1 });
  }

  /** Các khoảng ngày đã chốt sổ. Lỗi DB được ném ra để không ghi nhầm vào kỳ khóa. */
  static async lockedRanges(): Promise<DateRange[]> {
    const periods = await database().collection("ky_ke_toan").find({ trang_thai: "closed" }).toArray();
    return periods.map((p) => ({ from: p.tu_ngay, to: p.den_ngay }));
  }

  static async loadSources({ from, to }: DateRange) {
    const col = (name: string) => database().collection(name);
    const changedSince = { $gte: from };
    const month = (date: Date): number => date.getFullYear() * 12 + date.getMonth();
    const inMonths = (year: string, monthField: string): Document => ({
      $expr: {
        $and: [
          { $gte: [{ $add: [{ $multiply: [`$${year}`, 12] }, { $subtract: [`$${monthField}`, 1] }] }, month(from)] },
          { $lte: [{ $add: [{ $multiply: [`$${year}`, 12] }, { $subtract: [`$${monthField}`, 1] }] }, month(to)] },
        ],
      },
    });

    const [orders, vouchers, payrolls, depreciations, returns, adjustments, products, materials] = await Promise.all([
      // Ngày ghi sổ nằm trong lịch sử đơn và luôn ≤ updated_at, nên lọc thô ở đây rồi lọc chính xác ở service.
      col("don_hang").find({
        updated_at: changedSince,
        $or: [
          { loai_don: { $in: ["sale", "prod_receipt"] }, trang_thai: "completed" },
          { loai_don: "purchase_receipt", trang_thai: { $in: ["confirmed", "paid", "completed"] } },
        ],
      }).toArray(),
      col("so_quy").find({ trang_thai: "active", ngay_ghi_nhan: { $gte: from, $lte: to } }).toArray(),
      col("bang_luong_chot").find({ da_chi_tra: true, ...inMonths("nam", "thang") }).toArray(),
      col("depreciation_logs").find(inMonths("year", "month")).toArray(),
      col("doi_tra_hang").find({ trang_thai: "hoan_thanh", completed_at: { $gte: from, $lte: to } }).toArray(),
      col("dieu_chinh_kho").find({ trang_thai: "da_duyet", updated_at: { $gte: from, $lte: to } }).toArray(),
      col("san_pham").find({}, { projection: { ma_sp: 1, gia_von: 1, nguyen_lieu: 1 } }).toArray(),
      col("nguyen_lieu").find({}, { projection: { ma_nl: 1, gia_von: 1, gia_nhap: 1 } }).toArray(),
    ]);
    const returnedOrders = await col("don_hang").find({ _id: { $in: returns.map((r) => r.order_id) } }).toArray();
    return { orders, vouchers, payrolls, depreciations, returns, returnedOrders, adjustments, products, materials };
  }

  /** Bút toán tự động trong khoảng ngày, cộng các bút toán cùng mã đang nằm ở ngày khác. */
  static async findAuto({ from, to }: DateRange, ids: string[]): Promise<StoredLedgerEntry[]> {
    return entries().find({ auto: true, $or: [{ ngay: { $gte: from, $lte: to } }, { _id: { $in: ids } }] }).toArray();
  }

  static async applySync(upserts: LedgerEntry[], removedIds: string[], actor: string): Promise<void> {
    const now = new Date();
    const operations: AnyBulkWriteOperation<StoredLedgerEntry>[] = upserts.map(({ _id, ...data }) => ({
      updateOne: { filter: { _id }, update: { $set: { ...data, auto: true, nguoi_tao: actor, updated_at: now } }, upsert: true },
    }));
    if (removedIds.length > 0) operations.push({ deleteMany: { filter: { _id: { $in: removedIds }, auto: true } } });
    if (operations.length > 0) await entries().bulkWrite(operations, { ordered: false });
  }

  static async save(entry: LedgerEntry, actor: string): Promise<void> {
    const { _id, ...data } = entry;
    await entries().updateOne(
      { _id }, { $set: { ...data, auto: false, nguoi_tao: actor, updated_at: new Date() } }, { upsert: true }
    );
  }

  static async findById(id: string): Promise<StoredLedgerEntry | null> {
    return entries().findOne({ _id: id });
  }

  static async remove(id: string): Promise<void> {
    await entries().deleteOne({ _id: id, auto: false });
  }

  static async list({ from, to }: DateRange, options: { account?: string; page: number; limit: number }) {
    const filter: Document = { ngay: { $gte: from, $lte: to } };
    // Tài khoản cha gồm cả tài khoản con: 333 → 33311. Mã đã được kiểm tra chỉ gồm chữ số.
    if (options.account) filter["lines.tk"] = { $regex: `^${options.account}` };
    const [items, total] = await Promise.all([
      entries().find(filter).sort({ ngay: 1, _id: 1 }).skip((options.page - 1) * options.limit).limit(options.limit).toArray(),
      entries().countDocuments(filter),
    ]);
    return { items, total };
  }

  static async movements({ from, to }: DateRange, excludeId?: string): Promise<AccountMovement[]> {
    const inPeriod = (field: string): Document => ({ $cond: [{ $gte: ["$ngay", from] }, field, 0] });
    return entries().aggregate<AccountMovement>([
      { $match: { ngay: { $lte: to }, ...(excludeId ? { _id: { $ne: excludeId } } : {}) } },
      { $unwind: "$lines" },
      {
        $group: {
          _id: "$lines.tk",
          dau_ky: { $sum: { $cond: [{ $lt: ["$ngay", from] }, { $subtract: ["$lines.no", "$lines.co"] }, 0] } },
          ps_no: { $sum: inPeriod("$lines.no") },
          ps_co: { $sum: inPeriod("$lines.co") },
        },
      },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, tk: "$_id", dau_ky: 1, ps_no: 1, ps_co: 1 } },
    ]).toArray();
  }
}
