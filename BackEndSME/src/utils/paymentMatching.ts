/** Logic thuần (không chạm DB) cho việc khớp và phân bổ tiền chuyển khoản. */

export interface ContractMilestone {
  dot?: number;
  ten_dot?: string;
  so_tien?: number;
  so_tien_da_thu?: number;
  trang_thai?: string;
  ma_phieu_thu?: string;
  paid_at?: Date;
  [key: string]: unknown;
}

export interface MilestoneAllocation {
  index: number;
  amount: number;
  completed: boolean;
}

export interface AllocationResult {
  milestones: ContractMilestone[];
  allocations: MilestoneAllocation[];
  /** Phần tiền còn dư sau khi mọi đợt đã thu đủ. */
  surplus: number;
  allPaid: boolean;
}

interface PayableOrder {
  da_thanh_toan?: number;
  thanh_toan?: { amount?: number; da_thanh_toan?: number } | null;
}

/** Số tiền đã thu của đơn. Webhook/CRUD ghi `amount`, dữ liệu cũ có thể dùng `da_thanh_toan`. */
export function getPaidAmount(order: PayableOrder | null | undefined): number {
  const candidates = [order?.thanh_toan?.da_thanh_toan, order?.thanh_toan?.amount, order?.da_thanh_toan];
  return Math.max(0, ...candidates.map((v) => Number(v) || 0));
}

export function getMilestoneRemaining(milestone: ContractMilestone): number {
  if (milestone.trang_thai === "paid") return 0;
  return Math.max(0, Number(milestone.so_tien || 0) - Number(milestone.so_tien_da_thu || 0));
}

/**
 * Rút các mã chứng từ có thể có trong nội dung chuyển khoản, ứng viên dài nhất đứng trước.
 * Mỗi ứng viên phải được so khớp CHÍNH XÁC với mã trong DB, không so khớp chuỗi con.
 *
 * Hai trường hợp thực tế được xử lý:
 *  - Nội dung nối thêm sau mã: "DH-20261225-AB12CD-CHUYEN" -> thử lần lượt từng đoạn ngắn hơn.
 *  - Ngân hàng bỏ dấu gạch: "DH20261225AB12CD" -> dựng lại "DH-20261225-AB12CD".
 */
export function extractPaymentCodes(content: unknown): string[] {
  const text = String(content ?? "").toUpperCase().slice(0, 500);
  const codes = new Set<string>();

  for (const token of text.match(/[A-Z0-9]+(?:[-_][A-Z0-9]+)*/g) ?? []) {
    if (!/\d/.test(token)) continue;
    const segments = token.split("-");
    for (let end = segments.length; end >= 1; end--) {
      const candidate = segments.slice(0, end).join("-");
      if (candidate.length >= 6 && /\d/.test(candidate)) codes.add(candidate);
    }
  }

  // genOrderCode: 2 chữ + YYYYMMDD + tối đa 6 ký tự; ContractDAO.create: HD + năm + số thứ tự.
  for (const m of text.matchAll(/(?<![A-Z0-9])DH[\s-]?(20\d{6})[\s-]?([A-Z0-9]{6})(?![A-Z0-9])/g)) {
    codes.add(`DH-${m[1]}-${m[2]}`);
  }
  for (const m of text.matchAll(/(?<![A-Z0-9])HD[\s-]?(20\d{2})[\s-]?(\d{4,})(?![A-Z0-9])/g)) {
    codes.add(`HD-${m[1]}-${m[2]}`);
  }

  return [...codes].sort((a, b) => b.length - a.length).slice(0, 40);
}

/**
 * Phân bổ số tiền thực nhận vào các đợt chưa thu đủ, theo thứ tự. Đợt chỉ chuyển sang "paid" khi
 * đã thu đủ; nếu còn thiếu thì giữ "pending" và cộng dồn vào `so_tien_da_thu`.
 */
export function allocateToMilestones(
  source: readonly ContractMilestone[],
  amount: number,
  paidAt: Date = new Date()
): AllocationResult {
  let left = Math.max(0, Math.round(Number(amount) || 0));
  const allocations: MilestoneAllocation[] = [];

  const milestones = source.map((item, index) => {
    const remaining = getMilestoneRemaining(item);
    if (left <= 0 || remaining <= 0) return { ...item };

    const applied = Math.min(left, remaining);
    left -= applied;
    const completed = applied === remaining;
    allocations.push({ index, amount: applied, completed });
    return {
      ...item,
      so_tien_da_thu: Number(item.so_tien_da_thu || 0) + applied,
      ...(completed ? { trang_thai: "paid", paid_at: paidAt } : {}),
    };
  });

  return {
    milestones,
    allocations,
    surplus: left,
    allPaid: milestones.length > 0 && milestones.every((m) => m.trang_thai === "paid"),
  };
}
