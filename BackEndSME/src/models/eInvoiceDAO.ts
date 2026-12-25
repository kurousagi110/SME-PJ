import type { Collection, Db, MongoClient } from "mongodb";
import type {
  EInvoiceConfig, InvoiceDocument, InvoiceStatus, IssuedInvoice,
} from "../services/einvoice/types.js";

const CONFIG_ID = "default";
const DUPLICATE_KEY = 11000;
/** Bản ghi "sending" lâu hơn mức này nghĩa là server đã dừng giữa chừng. */
const STALE_SENDING_MS = 5 * 60_000;

export interface EInvoiceRecord {
  _id: string;
  order_id: string;
  ma_dh: string;
  provider: string;
  series: string;
  status: InvoiceStatus;
  invoice: InvoiceDocument;
  result: IssuedInvoice | null;
  error: string | null;
  attempts: number;
  created_by: string;
  created_at: Date;
  updated_at: Date;
  resolved_by?: string;
  resolve_note?: string;
}

interface StoredConfig extends EInvoiceConfig {
  _id: string;
  updated_at: Date;
  updated_by: string;
}

let invoiceCol: Collection<EInvoiceRecord> | null = null;
let configCol: Collection<StoredConfig> | null = null;

function invoices(): Collection<EInvoiceRecord> {
  if (!invoiceCol) throw new Error("EInvoiceDAO chưa được khởi tạo");
  return invoiceCol;
}

/** Trạng thái hiển thị: "sending" quá hạn được coi là chưa rõ kết quả. */
function withEffectiveStatus(record: EInvoiceRecord): EInvoiceRecord {
  const isStale = record.status === "sending" && Date.now() - record.updated_at.getTime() > STALE_SENDING_MS;
  return isStale ? { ...record, status: "uncertain", error: "Server dừng khi đang gửi, chưa rõ kết quả" } : record;
}

export default class EInvoiceDAO {
  static async injectDB(client: MongoClient): Promise<void> {
    const db: Db = client.db(process.env.SME_DB_NAME || process.env.DB_NAME);
    invoiceCol = db.collection<EInvoiceRecord>("hoa_don_dien_tu");
    configCol = db.collection<StoredConfig>("cau_hinh_hoa_don");
    await invoiceCol.createIndex({ status: 1, updated_at: -1 });
    await invoiceCol.createIndex({ ma_dh: 1 });
  }

  static async getConfig(): Promise<Partial<EInvoiceConfig>> {
    if (!configCol) return {};
    const { _id, updated_at, updated_by, ...config } = (await configCol.findOne({ _id: CONFIG_ID })) ?? ({} as StoredConfig);
    return config;
  }

  static async saveConfig(config: EInvoiceConfig, actor: string): Promise<void> {
    if (!configCol) throw new Error("EInvoiceDAO chưa được khởi tạo");
    await configCol.updateOne(
      { _id: CONFIG_ID },
      { $set: { ...config, updated_at: new Date(), updated_by: actor } },
      { upsert: true }
    );
  }

  static async findByOrder(orderId: string): Promise<EInvoiceRecord | null> {
    const record = await invoices().findOne({ _id: `order:${orderId}` });
    return record && withEffectiveStatus(record);
  }

  /**
   * Giữ chỗ trước khi gọi hãng. Chỉ một request thắng; đơn đang gửi, đã phát hành
   * hoặc chưa rõ kết quả đều bị từ chối để không xuất hai hóa đơn cho một đơn hàng.
   */
  static async claim(
    data: Pick<EInvoiceRecord, "order_id" | "ma_dh" | "provider" | "series" | "invoice" | "created_by">
  ): Promise<boolean> {
    const now = new Date();
    try {
      await invoices().updateOne(
        { _id: `order:${data.order_id}`, status: { $in: ["failed", "mock"] } },
        {
          $set: { ...data, status: "sending", result: null, error: null, updated_at: now },
          $inc: { attempts: 1 },
          $setOnInsert: { created_at: now },
        },
        { upsert: true }
      );
      return true;
    } catch (err: unknown) {
      if ((err as { code?: number }).code === DUPLICATE_KEY) return false;
      throw err;
    }
  }

  static async finish(
    orderId: string,
    status: Exclude<InvoiceStatus, "sending">,
    outcome: { result?: IssuedInvoice; error?: string }
  ): Promise<void> {
    await invoices().updateOne(
      { _id: `order:${orderId}` },
      { $set: { status, result: outcome.result ?? null, error: outcome.error ?? null, updated_at: new Date() } }
    );
  }

  /** Người dùng xác nhận kết quả sau khi đối chiếu trên trang của nhà cung cấp. */
  static async resolve(
    orderId: string,
    outcome: { status: "issued" | "failed"; result: IssuedInvoice | null; note: string; actor: string }
  ): Promise<boolean> {
    const staleBefore = new Date(Date.now() - STALE_SENDING_MS);
    const res = await invoices().updateOne(
      {
        _id: `order:${orderId}`,
        $or: [{ status: { $in: ["uncertain", "failed"] } }, { status: "sending", updated_at: { $lt: staleBefore } }],
      },
      {
        $set: {
          status: outcome.status,
          result: outcome.result,
          error: outcome.status === "failed" ? "Đã xác nhận hãng chưa phát hành, có thể gửi lại" : null,
          resolved_by: outcome.actor,
          resolve_note: outcome.note,
          updated_at: new Date(),
        },
      }
    );
    return res.modifiedCount === 1;
  }

  static async list(limit = 200): Promise<EInvoiceRecord[]> {
    const items = await invoices().find().sort({ updated_at: -1 }).limit(limit).toArray();
    return items.map(withEffectiveStatus);
  }

  static async issuedAmong(orderIds: string[]): Promise<EInvoiceRecord[]> {
    return invoices().find({ _id: { $in: orderIds.map((id) => `order:${id}`) }, status: "issued" }).toArray();
  }
}
