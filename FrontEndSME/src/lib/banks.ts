/** Mã ngân hàng theo chuẩn VietQR, dùng chung cho màn hình Cấu hình và mã QR tại quầy. */
export const BANK_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "MB", label: "MB Bank (970422)" },
  { value: "VCB", label: "Vietcombank (970436)" },
  { value: "TCB", label: "Techcombank (970407)" },
  { value: "BIDV", label: "BIDV (970418)" },
  { value: "ICB", label: "VietinBank (970415)" },
  { value: "ACB", label: "ACB (970416)" },
  { value: "VPB", label: "VPBank (970432)" },
  { value: "TPB", label: "TPBank (970423)" },
];

export const bankLabel = (code: string): string => BANK_OPTIONS.find((bank) => bank.value === code)?.label ?? code;
