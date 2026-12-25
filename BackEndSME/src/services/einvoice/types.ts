/** Giá trị JSON dùng trong mẫu request của nhà cung cấp. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface HttpStep {
  method: "GET" | "POST" | "PUT";
  path: string;
  headers?: Record<string, string>;
  bodyType: "json" | "text";
  body?: JsonValue;
}

/** Trích một giá trị: "a.b.0.c" (chèn `$json` để đọc chuỗi JSON lồng) hoặc "regex:..." lấy nhóm 1. */
export type Extractor = string;

/** Mẫu kết nối của một nhà cung cấp. Người dùng có thể sửa toàn bộ trong phần cấu hình. */
export interface EInvoiceTemplate {
  auth?: HttpStep & { token: Extractor };
  publish: HttpStep;
  response: {
    success: { path: Extractor; equals?: string[] };
    error?: Extractor;
    invoiceNumber: Extractor;
    lookupCode?: Extractor;
    taxAuthorityCode?: Extractor;
  };
}

export type TemplateConfidence = "official_doc" | "community" | "custom";

export interface EInvoicePreset {
  code: string;
  label: string;
  confidence: TemplateConfidence;
  note: string;
  credentials: string[];
  template: EInvoiceTemplate;
}

export interface InvoiceLine {
  no: number;
  code: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  amount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
}

export interface InvoiceParty {
  name: string;
  contactName: string;
  taxCode: string;
  address: string;
  email: string;
  phone: string;
}

export interface InvoiceDocument {
  /** UUID cố định theo đơn hàng: gửi lại vẫn cùng mã để nhà cung cấp chặn trùng. */
  id: string;
  orderCode: string;
  form: string;
  /** Mẫu số do hãng cấp, ví dụ "1/001". Mặc định là chữ số mẫu hóa đơn. */
  templateCode: string;
  serial: string;
  date: string;
  dateVn: string;
  epochMs: number;
  paymentMethod: string;
  taxRate: number;
  subtotal: number;
  discount: number;
  netAmount: number;
  taxAmount: number;
  total: number;
  totalInWords: string;
  isCashRegister: boolean;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  lines: InvoiceLine[];
}

export interface EInvoiceConfig {
  mode: "mock" | "live";
  provider: string;
  baseUrl: string;
  series: string;
  templateCode: string;
  defaultTaxRate: number;
  autoIssuePos: boolean;
  /** null = dùng mẫu có sẵn của nhà cung cấp. */
  customTemplate: EInvoiceTemplate | null;
}

export type InvoiceStatus = "mock" | "sending" | "issued" | "failed" | "uncertain";

export interface IssuedInvoice {
  invoiceNumber: string;
  lookupCode: string | null;
  taxAuthorityCode: string | null;
}
