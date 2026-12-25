export interface VietQrSettings {
  bank_bin?: string;
  account_number?: string;
  account_name?: string;
  template?: string;
}

export interface VietQrPayment {
  qrUrl: string;
  bankBin: string;
  accountNumber: string;
  accountName: string;
  amount: number;
  transferContent: string;
}

/** Số tài khoản mẫu của các bản cũ, có thể còn nằm trong database. Không bao giờ dùng để nhận tiền. */
const SAMPLE_ACCOUNT_NUMBERS: ReadonlySet<string> = new Set(["0987654321", "0901234567"]);
const DEFAULT_TEMPLATE = "compact2";
const MAX_MEMO_LENGTH = 50;

/** Bỏ trống khi chưa khai: thà không có mã QR còn hơn để khách chuyển tiền nhầm chỗ. */
export const DEFAULT_VIETQR_SETTINGS: Readonly<Required<VietQrSettings>> = {
  bank_bin: process.env.PAYMENT_BANK_BIN || process.env.VIETQR_BANK_ID || "MB",
  account_number: process.env.PAYMENT_ACCOUNT_NO || process.env.VIETQR_ACCOUNT_NO || "",
  account_name: process.env.PAYMENT_ACCOUNT_NAME || process.env.VIETQR_ACCOUNT_NAME || "",
  template: DEFAULT_TEMPLATE,
};

const normalizeAccount = (value: unknown): string => String(value ?? "").replace(/[\s.-]/g, "");

/** Bỏ tài khoản mẫu khỏi cấu hình đã lưu để lấy lại giá trị từ biến môi trường, nếu có. */
export function withoutSampleAccount(stored: VietQrSettings = {}): VietQrSettings {
  const { account_number, account_name, ...rest } = stored;
  return SAMPLE_ACCOUNT_NUMBERS.has(normalizeAccount(account_number)) ? rest : stored;
}

export function buildVietQr(settings: VietQrSettings | undefined, amount: number, memo: string): VietQrPayment | null {
  const accountNumber = normalizeAccount(settings?.account_number);
  const bankBin = String(settings?.bank_bin ?? "").trim();
  if (!bankBin || !accountNumber || SAMPLE_ACCOUNT_NUMBERS.has(accountNumber)) return null;

  const accountName = String(settings?.account_name ?? "").trim();
  const total = Math.max(0, Math.round(Number(amount) || 0));
  const transferContent = String(memo || "Thanh toan").trim().slice(0, MAX_MEMO_LENGTH);
  const query = [`amount=${total}`, `addInfo=${encodeURIComponent(transferContent)}`, `accountName=${encodeURIComponent(accountName)}`];
  const path = [bankBin, accountNumber, settings?.template || DEFAULT_TEMPLATE].map(encodeURIComponent).join("-");
  return {
    qrUrl: `https://img.vietqr.io/image/${path}.png?${query.join("&")}`,
    bankBin, accountNumber, accountName, amount: total, transferContent,
  };
}
