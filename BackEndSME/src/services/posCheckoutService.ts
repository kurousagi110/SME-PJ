import { createHash } from "node:crypto";
import { MongoError, type Document, type MongoClient, type ObjectId } from "mongodb";
import { z } from "zod";
import { getClient, getDB } from "../config/database.js";
import DonHangDAO from "../models/donHangDAO.js";
import PosShiftDAO from "../models/posShiftDAO.js";
import SoQuyDAO from "../models/soQuyDAO.js";
import ApiError from "../utils/ApiError.js";
import { runInTransaction } from "../utils/transaction.js";

const DUPLICATE_KEY = 11000;

const offlineSchema = z.object({
  client_order_id: z.uuid("Mã đơn trên máy không hợp lệ").optional(),
  sold_at: z.iso.datetime("Thời điểm bán không hợp lệ").optional(),
});

export interface OfflineInfo {
  clientOrderId: string | null;
  /** Chỉ có giá trị khi đơn được bán lúc mất mạng. */
  soldAt: Date | null;
}

interface PosUser {
  _id?: unknown;
  ho_ten?: string;
  tai_khoan?: string;
}

/** Kết quả chung của các DAO cũ: lỗi nằm trong giá trị trả về thay vì được ném ra. */
interface DaoResult {
  error?: unknown;
  insertedId?: ObjectId;
  ma_dh?: string;
}

interface HashInput {
  items: Array<{ san_pham_id?: unknown; ma_sp?: unknown; so_luong?: unknown; don_gia?: unknown }>;
  discount: unknown;
  paymentMethod: unknown;
}

export interface PosCheckoutInput {
  client?: MongoClient;
  user: PosUser;
  userId: unknown;
  customerName: string;
  phone: string;
  items: Document[];
  discount: number;
  taxRate: number;
  shippingFee: number;
  paymentMethod: "tien_mat" | "chuyen_khoan";
  note: string;
  offline: OfflineInfo;
  payloadHash: string;
}

/** Lỗi nghiệp vụ (hết hàng, khóa sổ) → 400 kèm lý do; lỗi MongoDB giữ nguyên để transaction tự chạy lại. */
function toCheckoutError(error: unknown): unknown {
  if (error instanceof MongoError || error instanceof ApiError) return error;
  return ApiError.badRequest(error instanceof Error ? error.message : "Không ghi nhận được đơn POS", "POS_CHECKOUT_REJECTED");
}

export default class PosCheckoutService {
  static parseOfflineInfo(body: unknown): OfflineInfo {
    const parsed = offlineSchema.safeParse(body);
    if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0].message, "VALIDATION_ERROR");
    const { client_order_id: clientOrderId = null, sold_at: soldAtText } = parsed.data;
    if (!soldAtText) return { clientOrderId, soldAt: null };
    if (!clientOrderId) throw ApiError.badRequest("Đơn bán lúc mất mạng phải có mã đơn trên máy", "VALIDATION_ERROR");
    // Đồng hồ máy POS chạy nhanh thì lấy giờ server, tránh đơn nằm ở tương lai.
    return { clientOrderId, soldAt: new Date(Math.min(Date.parse(soldAtText), Date.now())) };
  }

  static hashPayload({ items, discount, paymentMethod }: HashInput): string {
    const lines = items.map((it) => [String(it.san_pham_id ?? it.ma_sp), Number(it.so_luong) || 0, Number(it.don_gia) || 0]);
    return createHash("sha256").update(JSON.stringify([lines, Number(discount) || 0, paymentMethod])).digest("hex");
  }

  /** Tìm đơn đã ghi nhận với cùng mã trên máy. Cùng mã nhưng khác nội dung thì báo lỗi, không âm thầm bỏ qua. */
  static async findRecorded(
    { clientOrderId, payloadHash, userId }: { clientOrderId: string | null; payloadHash: string; userId: unknown }
  ): Promise<Document | null> {
    if (!clientOrderId) return null;
    const order = await getDB().collection("don_hang").findOne({ client_order_id: clientOrderId });
    if (!order) return null;
    if (order.client_payload_hash !== payloadHash || String(order.nguoi_lap_id) !== String(userId)) {
      throw ApiError.conflict(
        `Lần bấm thanh toán trước đã ghi nhận đơn ${order.ma_dh} với nội dung khác. Kiểm tra đơn đó trước khi bán tiếp.`,
        "POS_ORDER_MISMATCH"
      );
    }
    return order;
  }

  /** Tạo đơn, trừ kho, ghi phiếu thu và ghi vào ca thu ngân: thành công cùng nhau hoặc không ghi gì. */
  static async checkout(input: PosCheckoutInput): Promise<{ orderId: ObjectId; ma_dh: string }> {
    const { offline, userId, customerName, phone, paymentMethod } = input;
    const soldAt = offline.soldAt;
    try {
      return await runInTransaction(input.client ?? getClient(), async (session) => {
        const created: DaoResult = await DonHangDAO.taoDonHang({
          loai_don: "sale",
          khach_hang_ten: customerName,
          nguoi_lap_id: userId,
          san_pham: input.items,
          giam_gia: input.discount,
          thue_rate: input.taxRate,
          phi_vc: input.shippingFee,
          ghi_chu: input.note,
          trang_thai: "confirmed",
          thoi_diem_ban: soldAt,
          client_order_id: offline.clientOrderId,
          client_payload_hash: input.payloadHash,
          session,
        });
        if (created.error || !created.insertedId || !created.ma_dh) throw toCheckoutError(created.error);
        const orderId = created.insertedId;
        const orderCode = created.ma_dh;
        const orders = getDB().collection("don_hang");

        try {
          const completed = await DonHangDAO.capNhatTrangThaiVaTonKho(orderId, "completed", {
            session, nguoi_thao_tac_id: userId, thoi_diem: soldAt,
          });
          if (completed.error) throw completed.error;
        } catch (err: unknown) {
          // MongoDB không có replica set thì không tự hoàn tác: xóa đơn dở để gửi lại không bị coi là đã xong.
          if (!session) await orders.deleteOne({ _id: orderId, trang_thai: { $ne: "completed" } });
          throw toCheckoutError(err);
        }

        const order = await orders.findOne({ _id: orderId }, { session });
        const total = Number(order?.tong_tien) || 0;
        const receipt = await SoQuyDAO.taoPhieu({
          loai_phieu: "thu",
          hang_muc: "thu_tien_ban_hang",
          so_tien: total,
          phuong_thuc: paymentMethod,
          doi_tuong: { loai: "khach_hang", ten: customerName, so_dien_thoai: phone, dia_chi: "" },
          ma_chung_tu: orderCode,
          ngay_ghi_nhan: soldAt ?? undefined,
          ghi_chu: `Thu tiền đơn POS ${orderCode}`,
          user: input.user,
          session,
        });
        if (receipt.error) throw toCheckoutError(receipt.error);
        // Đơn đã thu đủ tiền; thiếu bước này thì nhắc nợ và dự báo dòng tiền coi khách còn nợ.
        await orders.updateOne(
          { _id: orderId },
          { $set: { "thanh_toan.method": paymentMethod, "thanh_toan.amount": total, "thanh_toan.status": "paid" } },
          { session }
        );

        await PosShiftDAO.recordTransaction({
          cashierId: userId, orderCode, amount: total, paymentMethod, kind: "sale", at: soldAt ?? new Date(), session,
        });
        return { orderId, ma_dh: orderCode };
      });
    } catch (err: unknown) {
      const isRepeat = Boolean(offline.clientOrderId) && (err as { code?: number }).code === DUPLICATE_KEY;
      if (!isRepeat) throw err;
      // Hai lần gửi chạy song song: lần kia đã thắng. Báo thử lại để lượt sau nhận kết quả đã ghi.
      throw new ApiError("Đơn đang được ghi nhận, vui lòng thử lại", 503, "POS_ORDER_IN_PROGRESS");
    }
  }
}
