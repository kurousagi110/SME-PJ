"use server";

import { http } from "@/lib/http";

export type EInvoiceStatus = "mock" | "sending" | "issued" | "failed" | "uncertain";

export interface EInvoiceConfig {
  mode: "mock" | "live";
  provider: string;
  baseUrl: string;
  series: string;
  templateCode: string;
  defaultTaxRate: number;
  autoIssuePos: boolean;
  customTemplate: unknown;
}

export interface EInvoiceProvider {
  code: string;
  label: string;
  confidence: "official_doc" | "community" | "custom";
  note: string;
  credentials: string[];
  template: unknown;
}

export interface EInvoiceConfigResponse {
  config: EInvoiceConfig;
  status: { missing_credentials: string[]; configured_for_live: boolean; supported_providers: EInvoiceProvider[] };
}

export interface PendingOrder {
  _id: string;
  ma_dh: string;
  khach_hang_ten?: string;
  tong_tien: number;
  thue_tien?: number;
  created_at: string;
}

export interface EInvoiceItem {
  order_id: string;
  ma_dh: string;
  provider: string;
  series: string;
  status: EInvoiceStatus;
  result: { invoiceNumber: string; lookupCode: string | null; taxAuthorityCode: string | null } | null;
  error: string | null;
  buyer: string;
  total: number;
  tax_rate: number;
  tax_amount: number;
  updated_at: string;
}

export interface IssueInvoicePayload {
  taxRate?: number;
  buyer: { name: string; taxCode: string; address: string; email: string };
}

export type ResolveInvoicePayload =
  | { outcome: "issued"; invoiceNumber: string; lookupCode?: string; note?: string }
  | { outcome: "not_issued"; note: string };

export interface ActionResult<TData = undefined> {
  success: boolean;
  message: string;
  data?: TData;
}

async function run<TData>(request: () => Promise<{ message: string; data: TData }>): Promise<ActionResult<TData>> {
  try {
    const res = await request();
    return { success: true, message: res.message, data: res.data };
  } catch (err: unknown) {
    return { success: false, message: err instanceof Error ? err.message : "Không thực hiện được" };
  }
}

export async function fetchEInvoicesAction(): Promise<{ pending: PendingOrder[]; invoices: EInvoiceItem[] }> {
  const res = await http.get<{ data: { pending: PendingOrder[]; invoices: EInvoiceItem[] } }>("/einvoices");
  return res.data;
}

export async function fetchEInvoiceConfigAction(): Promise<EInvoiceConfigResponse> {
  const res = await http.get<{ data: EInvoiceConfigResponse }>("/einvoices/config");
  return res.data;
}

export async function saveEInvoiceConfigAction(config: EInvoiceConfig): Promise<ActionResult<EInvoiceConfig>> {
  return run(() => http.put("/einvoices/config", config));
}

export interface RenderedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export async function previewEInvoiceAction(config: EInvoiceConfig): Promise<ActionResult<RenderedRequest>> {
  return run(() => http.post("/einvoices/preview", config));
}

export async function issueEInvoiceAction(orderId: string, payload: IssueInvoicePayload): Promise<ActionResult<{ warnings: string[] }>> {
  return run(() => http.post(`/einvoices/orders/${encodeURIComponent(orderId)}/issue`, payload));
}

export async function resolveEInvoiceAction(orderId: string, payload: ResolveInvoicePayload): Promise<ActionResult<null>> {
  return run(() => http.post(`/einvoices/orders/${encodeURIComponent(orderId)}/resolve`, payload));
}
