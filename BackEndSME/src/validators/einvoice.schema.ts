import { z } from "zod";
import { EINVOICE_PRESETS } from "../services/einvoice/presets.js";
import { VAT_RATES } from "../services/einvoice/invoiceBuilder.js";

const MAX_TEMPLATE_BYTES = 60_000;
const text = (max: number) => z.string().trim().max(max);
const extractor = text(300).refine((value) => {
  if (!value.startsWith("regex:")) return true;
  try {
    return Boolean(new RegExp(value.slice(6)));
  } catch {
    return false;
  }
}, "Biểu thức regex không hợp lệ");

const vatRate = z.coerce.number().refine((v) => VAT_RATES.some((r) => r === v), "Thuế suất phải là -1, 0, 5, 8 hoặc 10");

const httpStep = z.object({
  method: z.enum(["GET", "POST", "PUT"]),
  path: text(500),
  headers: z.record(z.string().regex(/^[A-Za-z0-9-]+$/), z.string().max(1000)).optional(),
  bodyType: z.enum(["json", "text"]),
  body: z.json().optional(),
});

export const templateSchema = z
  .object({
    auth: httpStep.extend({ token: extractor }).optional(),
    publish: httpStep,
    response: z.object({
      success: z.object({ path: extractor, equals: z.array(z.string()).optional() }),
      error: extractor.optional(),
      invoiceNumber: extractor,
      lookupCode: extractor.optional(),
      taxAuthorityCode: extractor.optional(),
    }),
  })
  .refine((value) => JSON.stringify(value).length <= MAX_TEMPLATE_BYTES, "Mẫu quá lớn");

export const einvoiceConfigSchema = z.object({
  mode: z.enum(["mock", "live"]),
  provider: z.string().refine((code) => EINVOICE_PRESETS.some((p) => p.code === code), "Nhà cung cấp không hợp lệ"),
  baseUrl: text(300),
  series: text(10).toUpperCase(),
  templateCode: text(20).default(""),
  defaultTaxRate: vatRate,
  autoIssuePos: z.boolean(),
  customTemplate: templateSchema.nullable(),
});

const buyer = z
  .object({ name: text(400), contactName: text(200), taxCode: text(20), address: text(400), email: text(200), phone: text(30) })
  .partial();

export const issueInvoiceSchema = z.object({ taxRate: vatRate.optional(), buyer: buyer.optional() }).default({});

export const resolveInvoiceSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("issued"),
    invoiceNumber: text(50).min(1, "Nhập số hóa đơn"),
    lookupCode: text(100).optional(),
    note: text(500).optional(),
  }),
  z.object({ outcome: z.literal("not_issued"), note: text(500).min(1, "Nhập căn cứ xác nhận") }),
]);

export type IssueInvoiceInput = z.infer<typeof issueInvoiceSchema>;
export type ResolveInvoiceInput = z.infer<typeof resolveInvoiceSchema>;
