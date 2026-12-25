/**
 * Hóa đơn điện tử theo mẫu kết nối (template) của từng nhà cung cấp.
 * - mode "mock": chỉ tạo bản xem trước, không sinh số hóa đơn hay mã CQT giả.
 * - mode "live": gửi đúng một lần cho mỗi đơn hàng; mất kết nối giữa chừng thì khóa lại chờ đối chiếu.
 */
import { ObjectId } from "mongodb";
import { getDB } from "../config/database.js";
import EInvoiceDAO, { type EInvoiceRecord } from "../models/eInvoiceDAO.js";
import ApiError from "../utils/ApiError.js";
import logger from "../utils/logger.js";
import { statusDate } from "../utils/ledgerRules.js";
import { getRuntimeSettings } from "../utils/runtimeSettingsStore.js";
import { defaultVatRateAt, isReducedVatExpired } from "../utils/vatPolicy.js";
import type { IssueInvoiceInput, ResolveInvoiceInput } from "../validators/einvoice.schema.js";
import { buildInvoice, type InvoiceOrder } from "./einvoice/invoiceBuilder.js";
import { EINVOICE_PRESETS, findPreset } from "./einvoice/presets.js";
import {
  buildContext, InvoiceOutcomeUnknownError, InvoiceRejectedError, MASKED_CREDENTIALS, publishInvoice, readCredentials,
  renderRequest, type RenderedRequest,
} from "./einvoice/providerClient.js";
import type { EInvoiceConfig, EInvoiceTemplate, InvoiceDocument, InvoiceParty } from "./einvoice/types.js";

const LEGACY_SERIES = `1C${String(new Date().getFullYear()).slice(-2)}TMM`;
const RETAIL_BUYER = "Người mua không lấy hóa đơn";
const PENDING_LIMIT = 200;

interface SaleOrder extends InvoiceOrder {
  _id: ObjectId;
  trang_thai: string;
  loai_don: string;
  doi_tac_id?: string;
  thanh_toan?: { method?: string };
}

interface PartnerDoc {
  ten?: string;
  ma_so_thue?: string;
  dia_chi?: string;
  email?: string;
  so_dien_thoai?: string;
}

export interface IssueResult {
  status: EInvoiceRecord["status"];
  isMock: boolean;
  invoiceNumber: string | null;
  lookupCode: string | null;
  taxAuthorityCode: string | null;
  series: string;
  invoice: InvoiceDocument;
  warnings: string[];
}

function sellerFromSettings(): InvoiceParty {
  const company = getRuntimeSettings().company as Record<string, unknown>;
  const read = (key: string): string => String(company[key] ?? "");
  return {
    name: read("ten_cong_ty"), contactName: "", taxCode: read("ma_so_thue"),
    address: read("dia_chi"), email: read("email"), phone: read("so_dien_thoai"),
  };
}

/** Cảnh báo không chặn, để kế toán tự quyết định. */
function collectWarnings(invoice: InvoiceDocument, soldAt: Date): string[] {
  const warnings: string[] = [];
  if (isReducedVatExpired(invoice.taxRate, soldAt)) {
    warnings.push("Mức thuế 8% theo Nghị quyết 204/2025/QH15 chỉ áp dụng đến 31/12/2026. Kiểm tra lại thuế suất.");
  }
  if (invoice.seller.taxCode === "0109876543") {
    warnings.push("Mã số thuế công ty vẫn là số mẫu, cần sửa trong Cấu hình doanh nghiệp.");
  }
  return warnings;
}

export class EInvoiceService {
  static async getConfig(): Promise<EInvoiceConfig> {
    const stored = await EInvoiceDAO.getConfig();
    const settings = getRuntimeSettings();
    const envMode = process.env.EINVOICE_MODE?.trim().toLowerCase();
    const provider = process.env.EINVOICE_PROVIDER || stored.provider || settings.integrations?.einvoice_provider || "";
    return {
      mode: (envMode || stored.mode) === "live" ? "live" : "mock",
      provider: findPreset(provider)?.code ?? "viettel",
      baseUrl: process.env.EINVOICE_API_URL || stored.baseUrl || "",
      series: stored.series || settings.integrations?.einvoice_series || LEGACY_SERIES,
      templateCode: stored.templateCode || "",
      defaultTaxRate: stored.defaultTaxRate ?? settings.company?.thue_vat_mac_dinh ?? 8,
      autoIssuePos: stored.autoIssuePos ?? false,
      customTemplate: stored.customTemplate ?? null,
    };
  }

  static async saveConfig(config: EInvoiceConfig, actor: string): Promise<EInvoiceConfig> {
    if (config.mode === "live" && !config.baseUrl && !process.env.EINVOICE_API_URL) {
      throw ApiError.badRequest("Chế độ phát hành thật cần địa chỉ API của nhà cung cấp", "EINVOICE_URL_REQUIRED");
    }
    // Dựng thử với hóa đơn mẫu để bắt lỗi tên biến ngay khi lưu.
    EInvoiceService.renderSample(config);
    await EInvoiceDAO.saveConfig(config, actor);
    return EInvoiceService.getConfig();
  }

  static getTemplate(config: EInvoiceConfig): EInvoiceTemplate {
    const template = config.customTemplate ?? findPreset(config.provider)?.template;
    if (!template) throw ApiError.badRequest("Chưa chọn nhà cung cấp hóa đơn", "EINVOICE_PROVIDER_REQUIRED");
    return template;
  }

  static getMissingCredentials(config: EInvoiceConfig): string[] {
    const legacyToken = process.env.EINVOICE_API_KEY;
    return (findPreset(config.provider)?.credentials ?? []).filter(
      (name) => !process.env[name] && !(name === "EINVOICE_API_TOKEN" && legacyToken)
    );
  }

  static async getAdapterStatus() {
    const config = await EInvoiceService.getConfig();
    const missingCredentials = EInvoiceService.getMissingCredentials(config);
    return {
      mode: config.mode,
      provider: config.provider,
      series: config.series,
      missing_credentials: missingCredentials,
      configured_for_live: config.mode === "live" && Boolean(config.baseUrl) && missingCredentials.length === 0,
      supported_providers: EINVOICE_PRESETS.map(({ code, label, confidence, note, credentials, template }) => ({
        code, label, confidence, note, credentials, template,
      })),
    };
  }

  /** Request sẽ gửi cho hãng, đã che mật khẩu. Không gọi mạng. */
  static renderSample(config: EInvoiceConfig): RenderedRequest {
    const invoice = buildInvoice(
      {
        _id: "sample", ma_dh: "DH-MAU", tong_tien: 1_080_000, khach_hang_ten: "Công ty Mẫu",
        san_pham: [{ ma_sp: "SP01", ten_sp: "Hàng mẫu", don_vi: "Cái", so_luong: 2, don_gia: 540_000, thanh_tien: 1_080_000 }],
      },
      {
        series: config.series, templateCode: config.templateCode, taxRate: config.defaultTaxRate, paymentMethod: "TM/CK",
        issueDate: new Date(), seller: sellerFromSettings(),
        buyer: { name: "Công ty Mẫu", contactName: "Nguyễn Văn A", taxCode: "0100109106", address: "Hà Nội", email: "", phone: "" },
      }
    );
    try {
      const request = renderRequest(
        EInvoiceService.getTemplate(config).publish,
        config.baseUrl || "https://dia-chi-api-cua-hang",
        buildContext(invoice, MASKED_CREDENTIALS, "***")
      );
      return request;
    } catch (err: unknown) {
      throw ApiError.badRequest(err instanceof Error ? err.message : "Mẫu không hợp lệ", "INVALID_EINVOICE_TEMPLATE");
    }
  }

  private static async loadOrder(orderId: string): Promise<SaleOrder> {
    if (!ObjectId.isValid(orderId)) throw ApiError.badRequest("Mã đơn hàng không hợp lệ", "INVALID_ORDER_ID");
    const order = await getDB().collection<SaleOrder>("don_hang").findOne({ _id: new ObjectId(orderId) });
    if (!order) throw ApiError.notFound("Không tìm thấy đơn hàng");
    if (order.loai_don !== "sale" || !["paid", "shipping", "completed"].includes(order.trang_thai)) {
      throw ApiError.badRequest("Chỉ xuất hóa đơn cho đơn bán đã thanh toán, đang giao hoặc hoàn thành", "ORDER_NOT_INVOICEABLE");
    }
    return order;
  }

  private static async resolveBuyer(order: SaleOrder, input: IssueInvoiceInput["buyer"]): Promise<InvoiceParty> {
    const partner = order.khach_hang_ten
      ? await getDB().collection<PartnerDoc>("doi_tac").findOne({ ten: order.khach_hang_ten })
      : null;
    return {
      name: input?.name || order.khach_hang_ten || RETAIL_BUYER,
      contactName: input?.contactName || "",
      taxCode: input?.taxCode ?? partner?.ma_so_thue ?? "",
      address: input?.address ?? partner?.dia_chi ?? "",
      email: input?.email ?? partner?.email ?? "",
      phone: input?.phone ?? partner?.so_dien_thoai ?? "",
    };
  }

  static async issueForOrder(orderId: string, input: IssueInvoiceInput, actor: string): Promise<IssueResult> {
    const [order, config] = await Promise.all([EInvoiceService.loadOrder(orderId), EInvoiceService.getConfig()]);
    // Thuế suất theo ngày giao hàng, không theo ngày bấm xuất hóa đơn.
    const soldAt = statusDate(order, ["shipping", "completed"]);
    const invoice = buildInvoice(order, {
      series: config.series,
      templateCode: config.templateCode,
      taxRate: input.taxRate ?? defaultVatRateAt(config.defaultTaxRate, soldAt),
      paymentMethod: "TM/CK",
      issueDate: new Date(),
      seller: sellerFromSettings(),
      buyer: await EInvoiceService.resolveBuyer(order, input.buyer),
    });

    const isMock = config.mode === "mock";
    const missing = EInvoiceService.getMissingCredentials(config);
    if (!isMock && missing.length > 0) {
      throw ApiError.badRequest(`Chưa đặt biến môi trường: ${missing.join(", ")}`, "EINVOICE_CREDENTIALS_MISSING");
    }

    const claimed = await EInvoiceDAO.claim({
      order_id: orderId, ma_dh: order.ma_dh, provider: config.provider, series: config.series, invoice, created_by: actor,
    });
    if (!claimed) {
      throw ApiError.conflict("Đơn này đã có hóa đơn, đang gửi hoặc đang chờ đối chiếu kết quả", "EINVOICE_ALREADY_CLAIMED");
    }

    const base = { series: config.series, invoice, warnings: collectWarnings(invoice, soldAt) };
    if (isMock) {
      await EInvoiceDAO.finish(orderId, "mock", {});
      return { ...base, status: "mock", isMock: true, invoiceNumber: null, lookupCode: null, taxAuthorityCode: null };
    }

    try {
      const issued = await publishInvoice(
        EInvoiceService.getTemplate(config), config.baseUrl, invoice, readCredentials(invoice.seller.taxCode)
      );
      await EInvoiceDAO.finish(orderId, "issued", { result: issued });
      return { ...base, status: "issued", isMock: false, ...issued };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Lỗi không xác định";
      const status = err instanceof InvoiceRejectedError ? "failed" : "uncertain";
      logger.error("[EInvoice] Phát hành không thành công", { orderId, provider: config.provider, status, error: message });
      await EInvoiceDAO.finish(orderId, status, { error: message });
      if (err instanceof InvoiceOutcomeUnknownError) {
        throw ApiError.conflict(
          `${message}. Kiểm tra trên trang của nhà cung cấp rồi xác nhận kết quả, không gửi lại.`, "EINVOICE_OUTCOME_UNKNOWN"
        );
      }
      throw ApiError.badRequest(message, "EINVOICE_REJECTED");
    }
  }

  /** Tự xuất sau khi thu tiền POS. Lỗi hóa đơn không được làm hỏng đơn đã bán. */
  static async autoIssueForPos(orderId: string, actor: string): Promise<void> {
    try {
      const config = await EInvoiceService.getConfig();
      if (config.mode !== "live" || !config.autoIssuePos) return;
      await EInvoiceService.issueForOrder(orderId, {}, actor);
    } catch (err: unknown) {
      logger.warn("[EInvoice] Tự xuất hóa đơn POS thất bại, xử lý tại màn hình Hóa đơn điện tử", {
        orderId, error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  static async resolve(orderId: string, input: ResolveInvoiceInput, actor: string): Promise<void> {
    const isIssued = input.outcome === "issued";
    const updated = await EInvoiceDAO.resolve(orderId, {
      status: isIssued ? "issued" : "failed",
      result: isIssued
        ? { invoiceNumber: input.invoiceNumber, lookupCode: input.lookupCode || null, taxAuthorityCode: null }
        : null,
      note: input.note ?? "",
      actor,
    });
    if (!updated) throw ApiError.conflict("Hóa đơn này không ở trạng thái cần đối chiếu", "EINVOICE_NOT_RESOLVABLE");
  }

  static async listInvoices() {
    const items = await EInvoiceDAO.list();
    return items.map(({ invoice, ...rest }) => ({
      ...rest, buyer: invoice.buyer.name, total: invoice.total, tax_rate: invoice.taxRate, tax_amount: invoice.taxAmount,
    }));
  }

  /** Đơn bán đã hoàn thành nhưng chưa có hóa đơn thật. */
  static async listPendingOrders() {
    return getDB().collection("don_hang").aggregate([
      { $match: { loai_don: "sale", trang_thai: { $in: ["paid", "shipping", "completed"] } } },
      { $sort: { created_at: -1 } },
      { $lookup: { from: "hoa_don_dien_tu", localField: "ma_dh", foreignField: "ma_dh", as: "hoa_don" } },
      { $match: { "hoa_don.status": { $nin: ["issued", "sending", "uncertain", "failed"] } } },
      { $limit: PENDING_LIMIT },
      { $project: { ma_dh: 1, khach_hang_ten: 1, tong_tien: 1, thue_tien: 1, thue_rate: 1, created_at: 1, trang_thai: 1 } },
    ]).toArray();
  }
}
