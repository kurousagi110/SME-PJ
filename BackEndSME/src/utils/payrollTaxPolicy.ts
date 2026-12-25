/**
 * Các mức do nhà nước quy định, thay đổi theo kỳ lương.
 * Tính lại lương tháng cũ vẫn phải dùng mức của chính tháng đó.
 */
export interface PayrollPeriod {
  month: number;
  year: number;
}

export interface PitBracket {
  upTo: number;
  rate: number;
}

/** Mốc áp dụng dạng YYYYMM, sắp xếp tăng dần. Kỳ trước mốc đầu tiên dùng mức đầu tiên. */
type Schedule<T> = ReadonlyArray<{ from: number; value: T }>;

/** Nghị quyết 110/2025/UBTVQH15: 15,5 và 6,2 triệu từ kỳ tính thuế 2026. */
export const PERSONAL_DEDUCTION: Schedule<number> = [
  { from: 202007, value: 11_000_000 },
  { from: 202601, value: 15_500_000 },
];

export const DEPENDENT_DEDUCTION: Schedule<number> = [
  { from: 202007, value: 4_400_000 },
  { from: 202601, value: 6_200_000 },
];

/** 20 lần lương cơ sở: 2,34 triệu, rồi 2,53 triệu từ 01/07/2026. */
export const INSURANCE_CAP: Schedule<number> = [
  { from: 202407, value: 46_800_000 },
  { from: 202607, value: 50_600_000 },
];

/** Luật 109/2025/QH15 rút từ 7 bậc còn 5 bậc, áp dụng cho tiền lương từ kỳ tính thuế 2026. */
const PIT_BRACKETS: Schedule<ReadonlyArray<PitBracket>> = [
  {
    from: 200901,
    value: [
      { upTo: 5_000_000, rate: 0.05 },
      { upTo: 10_000_000, rate: 0.1 },
      { upTo: 18_000_000, rate: 0.15 },
      { upTo: 32_000_000, rate: 0.2 },
      { upTo: 52_000_000, rate: 0.25 },
      { upTo: 80_000_000, rate: 0.3 },
      { upTo: Infinity, rate: 0.35 },
    ],
  },
  {
    from: 202601,
    value: [
      { upTo: 10_000_000, rate: 0.05 },
      { upTo: 30_000_000, rate: 0.1 },
      { upTo: 60_000_000, rate: 0.2 },
      { upTo: 100_000_000, rate: 0.3 },
      { upTo: Infinity, rate: 0.35 },
    ],
  },
];

export function currentPayrollPeriod(date: Date = new Date()): PayrollPeriod {
  return { month: date.getMonth() + 1, year: date.getFullYear() };
}

function valueAt<T>(schedule: Schedule<T>, { month, year }: PayrollPeriod): T {
  const key = year * 100 + month;
  return (schedule.filter((item) => item.from <= key).at(-1) ?? schedule[0]).value;
}

export const pitBracketsAt = (period: PayrollPeriod): ReadonlyArray<PitBracket> => valueAt(PIT_BRACKETS, period);

/**
 * Cấu hình đang lưu mức chuẩn (của bất kỳ thời kỳ nào) thì lấy mức chuẩn đúng kỳ lương;
 * công ty nhập số khác mức chuẩn thì tôn trọng số đó.
 */
export function statutoryAmountAt(schedule: Schedule<number>, configured: unknown, period: PayrollPeriod): number {
  const amount = Number(configured);
  const isCustom = configured != null && Number.isFinite(amount) && !schedule.some((item) => item.value === amount);
  return isCustom ? Math.max(0, amount) : valueAt(schedule, period);
}
