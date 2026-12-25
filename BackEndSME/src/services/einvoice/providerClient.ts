import { createHash, randomUUID } from "node:crypto";
import { validateExternalWebhookUrl } from "../../utils/securityHelpers.js";
import { EMBEDDED_XML } from "./presets.js";
import { extract, renderJson, renderText, type TemplateContext } from "./templateEngine.js";
import type { EInvoiceTemplate, HttpStep, InvoiceDocument, IssuedInvoice } from "./types.js";

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_ERROR_LENGTH = 300;
const NOT_SENT_CODES = new Set(["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"]);

export interface EInvoiceCredentials {
  taxCode: string;
  username: string;
  password: string;
  username2: string;
  password2: string;
  appId: string;
  apiToken: string;
}

export interface RenderedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | undefined;
}

/** Chắc chắn chưa phát hành: hãng từ chối hoặc request chưa đi. Sửa rồi gửi lại được. */
export class InvoiceRejectedError extends Error {}
/** Không biết hãng đã phát hành hay chưa. Cấm tự gửi lại, phải đối chiếu trên trang của hãng. */
export class InvoiceOutcomeUnknownError extends Error {}

export function readCredentials(companyTaxCode: string): EInvoiceCredentials {
  const env = process.env;
  return {
    taxCode: env.EINVOICE_TAX_CODE || companyTaxCode,
    username: env.EINVOICE_USERNAME || "",
    password: env.EINVOICE_PASSWORD || "",
    username2: env.EINVOICE_USERNAME2 || "",
    password2: env.EINVOICE_PASSWORD2 || "",
    appId: env.EINVOICE_APP_ID || "",
    apiToken: env.EINVOICE_API_TOKEN || env.EINVOICE_API_KEY || "",
  };
}

export const MASKED_CREDENTIALS: EInvoiceCredentials = {
  taxCode: "0100000000", username: "***", password: "***", username2: "***", password2: "***", appId: "***", apiToken: "***",
};

/** Biến dùng được trong mẫu. Phần riêng của từng hãng (chữ ký, XML lồng) nằm ở đây, không nằm trong mẫu. */
export function buildContext(invoice: InvoiceDocument, credentials: EInvoiceCredentials, token = ""): TemplateContext {
  // Viettel dùng -2 cho hàng không chịu thuế (-1 là không kê khai nộp thuế).
  const toViettelRate = (rate: number): number => (rate === -1 ? -2 : rate);
  const lines = invoice.lines.map((line) => ({
    ...line,
    subtotal: line.amount + line.discount,
    viettelTaxRate: toViettelRate(line.taxRate),
  }));
  const base = { invoice: { ...invoice, lines } };
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = randomUUID().replaceAll("-", "");
  const vnptTags = { dateTag: invoice.isCashRegister ? "NLap" : "NBKe" };
  // MD5 là giao thức bắt buộc của EasyInvoice, không phải để lưu mật khẩu.
  const signature = createHash("md5").update(`POST${timestamp}${nonce}`).digest("base64");

  return {
    ...base,
    credentials,
    auth: { token },
    misaPublishPath: invoice.isCashRegister
      ? "/code/itg/invoice-calculating/invoiceandpublish"
      : "/code/itg/invoicepublishing/publishhsm",
    viettel: { taxRate: toViettelRate(invoice.taxRate) },
    vnpt: {
      operation: invoice.isCashRegister ? "ImportAndPublishInvMTT" : "ImportAndPublishInv",
      invoiceXml: renderText(EMBEDDED_XML.vnpt, { ...base, vnpt: vnptTags }),
    },
    easyInvoice: {
      authentication: `${signature}:${nonce}:${timestamp}:${credentials.username}:${credentials.password}`,
      invoiceXml: renderText(EMBEDDED_XML.easyInvoice, base),
      pattern: `${invoice.form}${invoice.serial}`,
    },
  };
}

export function renderRequest(step: HttpStep, baseUrl: string, context: TemplateContext): RenderedRequest {
  const url = `${baseUrl.replace(/\/+$/, "")}/${renderText(step.path, context).replace(/^\/+/, "")}`;
  const headers: Record<string, string> = step.bodyType === "json" ? { "Content-Type": "application/json" } : {};
  for (const [name, value] of Object.entries(step.headers ?? {})) headers[name] = renderText(value, context);

  let body: string | undefined;
  if (step.body !== undefined && step.method !== "GET") {
    body = step.bodyType === "json" ? JSON.stringify(renderJson(step.body, context)) : renderText(String(step.body), context);
  }
  return { method: step.method, url, headers, body };
}

async function send(request: RenderedRequest): Promise<{ status: number; body: string }> {
  // redirect "error": không để hãng chuyển hướng request kèm mật khẩu sang địa chỉ khác.
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return { status: response.status, body: await response.text() };
}

function assertSafeUrl(baseUrl: string): void {
  const check = validateExternalWebhookUrl(baseUrl);
  if (!check.valid) throw new InvoiceRejectedError(`Địa chỉ API hóa đơn không hợp lệ: ${check.reason}`);
}

async function authenticate(template: EInvoiceTemplate, baseUrl: string, context: TemplateContext): Promise<string> {
  if (!template.auth) return "";
  try {
    const { status, body } = await send(renderRequest(template.auth, baseUrl, context));
    const token = status < 400 ? extract(template.auth.token, body) : null;
    if (token) return token;
    throw new Error(`HTTP ${status}`);
  } catch (err: unknown) {
    throw new InvoiceRejectedError(`Đăng nhập nhà cung cấp hóa đơn thất bại (${err instanceof Error ? err.message : "lỗi mạng"})`);
  }
}

function isNeverSent(err: unknown): boolean {
  const cause = err instanceof Error ? (err.cause as { code?: string } | undefined) : undefined;
  return NOT_SENT_CODES.has(cause?.code ?? "");
}

/** Phân loại phản hồi: có số hóa đơn → đã phát hành; hãng báo lỗi rõ ràng → từ chối; còn lại → chưa rõ. */
export function readPublishResponse(template: EInvoiceTemplate, status: number, body: string): IssuedInvoice {
  const { success, error, invoiceNumber, lookupCode, taxAuthorityCode } = template.response;
  const marker = extract(success.path, body);
  const isSuccess = status < 400 && Boolean(marker) && (!success.equals || success.equals.includes(marker));
  const number = extract(invoiceNumber, body);

  if (isSuccess && number) {
    return {
      invoiceNumber: number,
      lookupCode: extract(lookupCode, body),
      taxAuthorityCode: extract(taxAuthorityCode, body),
    };
  }
  const reason = (extract(error, body) || extract("message", body) || extract("ErrorCode", body) || "").slice(0, MAX_ERROR_LENGTH);
  if (!isSuccess && status < 500 && (reason || status >= 400)) {
    throw new InvoiceRejectedError(reason || `Nhà cung cấp trả lỗi HTTP ${status}`);
  }
  throw new InvoiceOutcomeUnknownError(`Phản hồi không xác định (HTTP ${status})${reason ? `: ${reason}` : ""}`);
}

export async function publishInvoice(
  template: EInvoiceTemplate,
  baseUrl: string,
  invoice: InvoiceDocument,
  credentials: EInvoiceCredentials
): Promise<IssuedInvoice> {
  assertSafeUrl(baseUrl);
  let request: RenderedRequest;
  try {
    const token = await authenticate(template, baseUrl, buildContext(invoice, credentials));
    request = renderRequest(template.publish, baseUrl, buildContext(invoice, credentials, token));
  } catch (err: unknown) {
    if (err instanceof InvoiceRejectedError) throw err;
    throw new InvoiceRejectedError(err instanceof Error ? err.message : "Mẫu hóa đơn không hợp lệ");
  }

  let response: { status: number; body: string };
  try {
    response = await send(request);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "lỗi mạng";
    if (isNeverSent(err)) throw new InvoiceRejectedError(`Không kết nối được nhà cung cấp: ${message}`);
    throw new InvoiceOutcomeUnknownError(`Mất kết nối khi đang phát hành: ${message}`);
  }
  return readPublishResponse(template, response.status, response.body);
}
