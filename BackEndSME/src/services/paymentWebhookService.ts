import type { ClientSession, Collection, ObjectId } from "mongodb";
import { getClient, getDB } from "../config/database.js";
import SoQuyDAO, { LOAI_PHIEU, PHUONG_THUC } from "../models/soQuyDAO.js";
import {
  allocateToMilestones,
  extractPaymentCodes,
  getPaidAmount,
  type ContractMilestone,
  type MilestoneAllocation,
} from "../utils/paymentMatching.js";
import { runInTransaction } from "../utils/transaction.js";
import ApiError from "../utils/ApiError.js";
import logger from "../utils/logger.js";

export interface IncomingPayment {
  transId: string;
  amount: number;
  content: string;
  gateway: string;
}

export interface PaymentActor {
  _id?: unknown;
  tai_khoan?: string;
  ho_ten?: string;
}

export type UnmatchedReason =
  | "not_found"
  | "order_already_paid"
  | "order_cancelled"
  | "contract_already_paid"
  | "contract_cancelled"
  | "receipt_rejected";

export type PaymentOutcome =
  | { status: "duplicate"; targetCode: string }
  | { status: "unmatched"; reason: UnmatchedReason }
  | {
      status: "applied";
      type: "order" | "contract";
      targetId: string;
      targetCode: string;
      amount: number;
      isFullPaid: boolean;
      surplus: number;
      receiptCode: string;
      allocations: MilestoneAllocation[];
    };

type AppliedOutcome = Extract<PaymentOutcome, { status: "applied" }>;

interface PaymentClaimDoc {
  _id: string;
  trans_id: string;
  order_code: string;
  type: "order" | "contract";
  target_id: string;
  amount: number;
  gateway: string;
  content: string;
  created_at: Date;
}

interface UnmatchedPaymentDoc {
  _id: string;
  trans_id: string;
  amount: number;
  gateway: string;
  content: string;
  reason: UnmatchedReason;
  status: "pending" | "resolved";
  created_at: Date;
  resolved_at?: Date;
  resolved_by?: { tai_khoan?: string; ho_ten?: string };
  resolved_code?: string;
}

interface OrderDoc {
  _id: ObjectId;
  ma_dh: string;
  loai_don?: string;
  trang_thai?: string;
  tong_tien?: number;
  khach_hang_ten?: string;
  thanh_toan?: { status?: string; amount?: number; da_thanh_toan?: number } | null;
}

interface ContractDoc {
  _id: ObjectId;
  ma_hop_dong: string;
  partner_name?: string;
  trang_thai?: string;
  dot_thanh_toan?: ContractMilestone[];
}

interface ReceiptResult {
  error?: Error;
  doc?: { ma_phieu: string };
}

/** Tiền đã vào tài khoản nhưng chưa thể hạch toán: hủy transaction rồi đưa vào danh sách chờ đối soát. */
class PaymentDeferredError extends Error {
  constructor(public readonly reason: UnmatchedReason) {
    super(`Payment deferred: ${reason}`);
  }
}

const SYSTEM_ACTOR: PaymentActor = { _id: "system_payment", ho_ten: "Cổng Thanh Toán Tự Động" };
const PAID_STATUSES = new Set(["paid", "da_thanh_toan"]);
const VOID_STATUSES = new Set(["cancelled", "deleted"]);
const DUPLICATE_KEY = 11000;

const claimsCol = (): Collection<PaymentClaimDoc> => getDB().collection("payment_webhooks");
const unmatchedCol = (): Collection<UnmatchedPaymentDoc> => getDB().collection("payment_unmatched");
const ordersCol = (): Collection<OrderDoc> => getDB().collection("don_hang");
const contractsCol = (): Collection<ContractDoc> => getDB().collection("hop_dong");

/** `_id` xác định theo mã giao dịch nên index mặc định của MongoDB bảo đảm mỗi giao dịch chỉ ghi một lần. */
const claimIdOf = (transId: string): string => `tx:${transId}`;

const pickLongest = <T>(items: T[], codeOf: (item: T) => string): T | null =>
  [...items].sort((a, b) => codeOf(b).length - codeOf(a).length)[0] ?? null;

export default class PaymentWebhookService {
  /**
   * Hạch toán một giao dịch tiền vào. Trong cùng một transaction: giữ chỗ mã giao dịch, tạo phiếu thu
   * theo đúng số tiền thực nhận, cập nhật đơn hàng/hợp đồng. Lỗi ở bước nào cũng không để lại dữ liệu dở dang.
   */
  static async process(
    payment: IncomingPayment,
    codes: string[] = extractPaymentCodes(payment.content),
    actor: PaymentActor = SYSTEM_ACTOR
  ): Promise<PaymentOutcome> {
    const existing = await this.findClaim(payment.transId);
    if (existing) return { status: "duplicate", targetCode: existing.order_code };

    try {
      return await runInTransaction(getClient(), (session) =>
        this.applyPayment(payment, codes, actor, session)
      );
    } catch (err: unknown) {
      if (err instanceof PaymentDeferredError) {
        await this.saveUnmatched(payment, err.reason);
        return { status: "unmatched", reason: err.reason };
      }
      // Hai webhook cùng mã giao dịch chạy đồng thời: bên đến sau bị khóa chính từ chối.
      if ((err as { code?: number }).code === DUPLICATE_KEY) {
        const winner = await this.findClaim(payment.transId);
        if (winner) return { status: "duplicate", targetCode: winner.order_code };
      }
      throw err;
    }
  }

  static async listUnmatched(status: "pending" | "resolved" = "pending"): Promise<UnmatchedPaymentDoc[]> {
    return unmatchedCol().find({ status }).sort({ created_at: -1 }).limit(200).toArray();
  }

  /** Kế toán gán tay một khoản chưa khớp vào đơn hàng/hợp đồng. */
  static async assignUnmatched(id: string, targetCode: string, actor: PaymentActor): Promise<AppliedOutcome> {
    const item = await unmatchedCol().findOne({ _id: id });
    if (!item) throw ApiError.notFound("Không tìm thấy khoản tiền chờ đối soát");
    if (item.status === "resolved") throw ApiError.conflict("Khoản tiền này đã được đối soát", "ALREADY_RESOLVED");

    const code = targetCode.trim().toUpperCase();
    const outcome = await this.process(
      { transId: item.trans_id, amount: item.amount, content: item.content, gateway: item.gateway },
      [code],
      actor
    );

    if (outcome.status === "unmatched") {
      throw ApiError.badRequest(this.describeReason(outcome.reason), "PAYMENT_NOT_ASSIGNABLE");
    }
    await unmatchedCol().updateOne(
      { _id: id },
      {
        $set: {
          status: "resolved",
          resolved_at: new Date(),
          resolved_by: { tai_khoan: actor.tai_khoan, ho_ten: actor.ho_ten },
          resolved_code: outcome.targetCode,
        },
      }
    );
    if (outcome.status === "duplicate") {
      throw ApiError.conflict(`Giao dịch đã được ghi nhận cho ${outcome.targetCode}`, "ALREADY_RESOLVED");
    }
    return outcome;
  }

  static describeReason(reason: UnmatchedReason): string {
    const messages: Record<UnmatchedReason, string> = {
      not_found: "Không tìm thấy đơn hàng hoặc hợp đồng tương ứng",
      order_already_paid: "Đơn hàng đã được thanh toán đủ trước đó",
      order_cancelled: "Đơn hàng đã hủy",
      contract_already_paid: "Hợp đồng đã thu đủ tất cả các đợt",
      contract_cancelled: "Hợp đồng đã hủy",
      receipt_rejected: "Không tạo được phiếu thu (kiểm tra kỳ kế toán đã chốt sổ)",
    };
    return messages[reason];
  }

  private static findClaim(transId: string): Promise<PaymentClaimDoc | null> {
    // `trans_id` để nhận ra cả các bản ghi cũ dùng _id ObjectId.
    return claimsCol().findOne({ trans_id: transId });
  }

  private static async applyPayment(
    payment: IncomingPayment,
    codes: string[],
    actor: PaymentActor,
    session: ClientSession | undefined
  ): Promise<AppliedOutcome> {
    const order = pickLongest(
      await ordersCol().find({ ma_dh: { $in: codes }, loai_don: "sale" }, { session }).toArray(),
      (o) => o.ma_dh
    );
    if (order) {
      return this.withClaim(payment, "order", String(order._id), order.ma_dh, session, () =>
        this.applyToOrder(payment, order, actor, session)
      );
    }

    const contract = pickLongest(
      await contractsCol().find({ ma_hop_dong: { $in: codes } }, { session }).toArray(),
      (c) => c.ma_hop_dong
    );
    if (contract) {
      return this.withClaim(payment, "contract", String(contract._id), contract.ma_hop_dong, session, () =>
        this.applyToContract(payment, contract, actor, session)
      );
    }

    throw new PaymentDeferredError("not_found");
  }

  private static async withClaim(
    payment: IncomingPayment,
    type: "order" | "contract",
    targetId: string,
    targetCode: string,
    session: ClientSession | undefined,
    work: () => Promise<AppliedOutcome>
  ): Promise<AppliedOutcome> {
    const _id = claimIdOf(payment.transId);
    await claimsCol().insertOne(
      {
        _id,
        trans_id: payment.transId,
        order_code: targetCode,
        type,
        target_id: targetId,
        amount: payment.amount,
        gateway: payment.gateway,
        content: payment.content,
        created_at: new Date(),
      },
      { session }
    );
    try {
      return await work();
    } catch (err: unknown) {
      // Có session thì transaction tự hoàn tác; MongoDB standalone phải tự nhả chỗ để gateway gửi lại được.
      if (!session) await claimsCol().deleteOne({ _id });
      throw err;
    }
  }

  private static async applyToOrder(
    payment: IncomingPayment,
    order: OrderDoc,
    actor: PaymentActor,
    session: ClientSession | undefined
  ): Promise<AppliedOutcome> {
    if (VOID_STATUSES.has(order.trang_thai ?? "")) throw new PaymentDeferredError("order_cancelled");
    if (PAID_STATUSES.has(order.thanh_toan?.status ?? "")) throw new PaymentDeferredError("order_already_paid");

    const total = Number(order.tong_tien || 0);
    const paid = getPaidAmount(order) + payment.amount;
    const isFullPaid = paid >= total;

    const receiptCode = await this.createReceipt(payment, order.ma_dh, order.khach_hang_ten || "Khách mua lẻ", actor, session);
    await ordersCol().updateOne(
      { _id: order._id },
      {
        $set: {
          "thanh_toan.method": "chuyen_khoan",
          "thanh_toan.amount": paid,
          "thanh_toan.status": isFullPaid ? "paid" : "partially_paid",
          "thanh_toan.trans_id": payment.transId,
          "thanh_toan.paid_at": new Date(),
          updated_at: new Date(),
        },
      },
      { session }
    );

    return {
      status: "applied",
      type: "order",
      targetId: String(order._id),
      targetCode: order.ma_dh,
      amount: payment.amount,
      isFullPaid,
      surplus: Math.max(0, paid - total),
      receiptCode,
      allocations: [],
    };
  }

  private static async applyToContract(
    payment: IncomingPayment,
    contract: ContractDoc,
    actor: PaymentActor,
    session: ClientSession | undefined
  ): Promise<AppliedOutcome> {
    if (VOID_STATUSES.has(contract.trang_thai ?? "")) throw new PaymentDeferredError("contract_cancelled");

    const result = allocateToMilestones(contract.dot_thanh_toan ?? [], payment.amount);
    if (result.allocations.length === 0) throw new PaymentDeferredError("contract_already_paid");

    const receiptCode = await this.createReceipt(payment, contract.ma_hop_dong, contract.partner_name || "Đối tác", actor, session);
    for (const { index } of result.allocations) {
      result.milestones[index].ma_phieu_thu = receiptCode;
    }
    await contractsCol().updateOne(
      { _id: contract._id },
      {
        $set: {
          dot_thanh_toan: result.milestones,
          ...(result.allPaid ? { trang_thai: "completed" } : {}),
          updated_at: new Date(),
        },
      },
      { session }
    );

    return {
      status: "applied",
      type: "contract",
      targetId: String(contract._id),
      targetCode: contract.ma_hop_dong,
      amount: payment.amount,
      isFullPaid: result.allPaid,
      surplus: result.surplus,
      receiptCode,
      allocations: result.allocations,
    };
  }

  private static async createReceipt(
    payment: IncomingPayment,
    targetCode: string,
    payerName: string,
    actor: PaymentActor,
    session: ClientSession | undefined
  ): Promise<string> {
    const receipt = (await SoQuyDAO.taoPhieu({
      loai_phieu: LOAI_PHIEU.THU,
      hang_muc: "thu_tien_ban_hang",
      so_tien: payment.amount,
      phuong_thuc: PHUONG_THUC.CHUYEN_KHOAN,
      doi_tuong: { loai: "khach_hang", ten: payerName },
      ma_chung_tu: targetCode,
      ngay_ghi_nhan: new Date(),
      ghi_chu: `Chuyển khoản qua ${payment.gateway} (GD: ${payment.transId}) - ${targetCode}`,
      user: actor,
      session,
    })) as ReceiptResult;

    if (receipt.error || !receipt.doc) {
      logger.warn("[Payment] Không tạo được phiếu thu", { transId: payment.transId, error: receipt.error?.message });
      throw new PaymentDeferredError("receipt_rejected");
    }
    return receipt.doc.ma_phieu;
  }

  private static async saveUnmatched(payment: IncomingPayment, reason: UnmatchedReason): Promise<void> {
    await unmatchedCol().updateOne(
      { _id: claimIdOf(payment.transId) },
      {
        $set: { reason },
        $setOnInsert: {
          trans_id: payment.transId,
          amount: payment.amount,
          gateway: payment.gateway,
          content: payment.content,
          status: "pending",
          created_at: new Date(),
        },
      },
      { upsert: true }
    );
  }
}
