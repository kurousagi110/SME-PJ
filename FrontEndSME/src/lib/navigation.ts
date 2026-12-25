import {
  canAccessApprovalsHub,
  hasPermission,
  isAdminOrDirector,
} from "@/lib/permissions";

export type NavAccessScope =
  | "all"
  | "approvals"
  | "sales"
  | "finance"
  | "director";

export interface RouteMeta {
  url: string;
  title: string;
  groupLabel: string;
  accessScope: NavAccessScope;
  parentTitle?: string;
  keywords?: string[];
}

export interface QuickCreateItem {
  title: string;
  description: string;
  url: string;
  accessScope: NavAccessScope;
}

export interface RecentRouteEntry {
  url: string;
  title: string;
  groupLabel: string;
  visitedAt: number;
}

const PINNED_ROUTES_KEY = "sme_erp_pinned_routes_v1";
const RECENT_ROUTES_KEY = "sme_erp_recent_routes_v1";
const MAX_RECENT_ROUTES = 6;

/**
 * Nguồn sự thật duy nhất (Single Source of Truth) cho toàn bộ route ERP.
 * Dùng chung cho Breadcrumb ở Header, ghim yêu thích ở Sidebar và lịch sử ở Command Palette.
 */
export const ROUTE_CATALOG: RouteMeta[] = [
  // 1. Tổng quan & Kế hoạch
  {
    url: "/dashboard",
    title: "Bảng Điều Khiển",
    groupLabel: "Tổng Quan & Kế Hoạch",
    accessScope: "all",
    keywords: ["tong quan", "thong ke", "kpi", "yoy"],
  },
  {
    url: "/approvals",
    title: "Trình Ký & Duyệt Việc",
    groupLabel: "Tổng Quan & Kế Hoạch",
    accessScope: "approvals",
    keywords: ["duyet", "phe duyet", "approval", "hub"],
  },
  {
    url: "/planning",
    title: "Demand Planning",
    groupLabel: "Tổng Quan & Kế Hoạch",
    accessScope: "all",
    keywords: ["du bao", "mrp", "abc", "ke hoach"],
  },

  // 2. Kinh doanh & Bán hàng
  {
    url: "/pos",
    title: "Quầy Thu Ngân POS",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "sales",
    keywords: ["ban le", "thu ngan", "ca ban hang"],
  },
  {
    url: "/crm-pipeline",
    title: "Phễu Cơ Hội (CRM)",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "sales",
    keywords: ["crm", "pipeline", "co hoi", "lead"],
  },
  {
    url: "/quotations",
    title: "Báo Giá B2B",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "sales",
    keywords: ["bao gia", "quote"],
  },
  {
    url: "/sales",
    title: "Đơn Bán Hàng",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "sales",
    keywords: ["don hang", "hoa don", "ban hang"],
  },
  {
    url: "/promotions",
    title: "Khuyến Mãi & Loyalty",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "sales",
    keywords: ["voucher", "giam gia", "tich diem"],
  },
  {
    url: "/contracts",
    title: "Hợp Đồng & Bảo Hành",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "sales",
    keywords: ["hop dong", "b2b", "bao hanh"],
  },
  {
    url: "/returns",
    title: "Đổi & Trả Hàng (RMA)",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "sales",
    keywords: ["rma", "doi tra", "qc"],
  },
  {
    url: "/shipping",
    title: "Vận Chuyển & Giao Hàng",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "all",
    keywords: ["giao hang", "van don", "ship"],
  },
  {
    url: "/ecommerce-sync",
    title: "Đồng Bộ Sàn TMĐT",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "all",
    keywords: ["shopee", "tiktok", "lazada", "omni"],
  },
  {
    url: "/partners",
    title: "Khách Hàng & NCC",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "all",
    keywords: ["khach hang", "nha cung cap", "doi tac"],
  },
  {
    url: "/barcode",
    title: "In Mã Vạch Tem",
    groupLabel: "Kinh Doanh & Bán Hàng",
    accessScope: "all",
    keywords: ["barcode", "tem", "ma vach"],
  },

  // 3. Kho & Sản xuất
  {
    url: "/product/catalog",
    title: "Danh Mục Sản Phẩm",
    groupLabel: "Kho & Sản Xuất",
    parentTitle: "Thành Phẩm",
    accessScope: "all",
    keywords: ["san pham", "bom", "sku"],
  },
  {
    url: "/product/orders",
    title: "Lệnh Sản Xuất",
    groupLabel: "Kho & Sản Xuất",
    parentTitle: "Thành Phẩm",
    accessScope: "all",
    keywords: ["san xuat", "kanban", "xuong"],
  },
  {
    url: "/material/catalog",
    title: "Danh Mục Vật Tư",
    groupLabel: "Kho & Sản Xuất",
    parentTitle: "Nguyên Vật Liệu",
    accessScope: "all",
    keywords: ["vat tu", "nguyen lieu"],
  },
  {
    url: "/material/orders",
    title: "Đơn Nhập Mua Hàng",
    groupLabel: "Kho & Sản Xuất",
    parentTitle: "Nguyên Vật Liệu",
    accessScope: "all",
    keywords: ["nhap mua", "po", "nguyen lieu"],
  },
  {
    url: "/warehouse",
    title: "Tồn Kho Tổng Hợp",
    groupLabel: "Kho & Sản Xuất",
    accessScope: "all",
    keywords: ["ton kho", "kho bai"],
  },
  {
    url: "/warehouses",
    title: "Đa Kho & Chuyển Kho",
    groupLabel: "Kho & Sản Xuất",
    accessScope: "all",
    keywords: ["da kho", "bin", "chuyen kho"],
  },
  {
    url: "/procurement",
    title: "Mua Hàng PR / RFQ",
    groupLabel: "Kho & Sản Xuất",
    accessScope: "all",
    keywords: ["mua hang", "pr", "rfq", "vendor"],
  },
  {
    url: "/stock-adjustments",
    title: "Kiểm Kê Điều Chỉnh",
    groupLabel: "Kho & Sản Xuất",
    accessScope: "all",
    keywords: ["kiem ke", "dieu chinh kho"],
  },
  {
    url: "/dieu-chinh-kho",
    title: "Kiểm Kê Điều Chỉnh",
    groupLabel: "Kho & Sản Xuất",
    accessScope: "all",
  },
  {
    url: "/traceability",
    title: "Truy Xuất Lô Hàng (FEFO)",
    groupLabel: "Kho & Sản Xuất",
    accessScope: "all",
    keywords: ["lo hang", "fefo", "lot"],
  },
  {
    url: "/stock-ledger",
    title: "Thẻ Kho & Xuất Nhập Tồn",
    groupLabel: "Kho & Sản Xuất",
    accessScope: "all",
    keywords: ["the kho", "xuat nhap ton"],
  },

  // 4. Tài chính & Nhân sự
  {
    url: "/financial-reports",
    title: "Báo Cáo Tài Chính (P&L)",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "finance",
    keywords: ["pnl", "lai lo", "cogs", "tai chinh"],
  },
  {
    url: "/ledger",
    title: "Sổ Cái Kế Toán (TT99)",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "finance",
    keywords: ["so cai", "but toan", "nhat ky chung", "can doi phat sinh", "tt99"],
  },
  {
    url: "/e-invoices",
    title: "Hóa Đơn Điện Tử",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "finance",
    keywords: ["hoa don", "hddt", "vat", "misa", "vnpt", "viettel"],
  },
  {
    url: "/fixed-assets",
    title: "Thuế VAT · TSCĐ · Ngân Sách",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "finance",
    keywords: ["vat", "thue", "tai san co dinh", "ngan sach"],
  },
  {
    url: "/cashbook",
    title: "Sổ Quỹ & Công Nợ",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "all",
    keywords: ["so quy", "phieu thu", "phieu chi", "cong no"],
  },
  {
    url: "/payroll",
    title: "Bảng Lương",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "all",
    keywords: ["luong", "payroll"],
  },
  {
    url: "/check-in",
    title: "Chấm Công",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "all",
    keywords: ["cham cong", "diem danh"],
  },
  {
    url: "/hr-requests",
    title: "Đơn Từ Nhân Sự (ESS)",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "all",
    keywords: ["nghi phep", "ot", "ess"],
  },
  {
    url: "/staff",
    title: "Hồ Sơ Nhân Sự",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "all",
    keywords: ["nhan su", "nhan vien"],
  },
  {
    url: "/department",
    title: "Phòng Ban & Chức Vụ",
    groupLabel: "Tài Chính & Nhân Sự",
    accessScope: "director",
    keywords: ["phong ban", "chuc vu", "co cau"],
  },

  // 5. Hệ thống & Tiện ích
  {
    url: "/import",
    title: "Nhập Dữ Liệu Excel",
    groupLabel: "Hệ Thống & Tiện Ích",
    accessScope: "all",
    keywords: ["excel", "import", "csv"],
  },
  {
    url: "/audit-log",
    title: "Nhật Ký Hệ Thống",
    groupLabel: "Hệ Thống & Tiện Ích",
    accessScope: "director",
    keywords: ["audit", "nhat ky", "log"],
  },
  {
    url: "/automation",
    title: "Tự Động Hóa & Bot",
    groupLabel: "Hệ Thống & Tiện Ích",
    accessScope: "director",
    keywords: ["bot", "telegram", "zalo", "automation"],
  },
  {
    url: "/settings",
    title: "Cấu Hình Hệ Thống",
    groupLabel: "Hệ Thống & Tiện Ích",
    accessScope: "director",
    keywords: ["cai dat", "vietqr", "cau hinh"],
  },
  {
    url: "/account",
    title: "Tài Khoản Cá Nhân",
    groupLabel: "Tài Khoản",
    accessScope: "all",
  },
];

export const QUICK_CREATE_ITEMS: QuickCreateItem[] = [
  {
    title: "Đơn bán hàng mới",
    description: "Lập đơn bán hàng B2B / B2C",
    url: "/sales",
    accessScope: "sales",
  },
  {
    title: "Mở quầy thu ngân POS",
    description: "Bán lẻ nhanh & thanh toán VietQR",
    url: "/pos",
    accessScope: "sales",
  },
  {
    title: "Lập báo giá B2B",
    description: "Tạo báo giá chuyển đổi đơn hàng",
    url: "/quotations",
    accessScope: "sales",
  },
  {
    title: "Phiếu thu / Phiếu chi",
    description: "Ghi nhận dòng tiền sổ quỹ",
    url: "/cashbook",
    accessScope: "all",
  },
  {
    title: "Phiếu kiểm kê kho",
    description: "Cân bằng & điều chỉnh tồn kho",
    url: "/stock-adjustments",
    accessScope: "all",
  },
  {
    title: "Chấm công hôm nay",
    description: "Check-in / Check-out nhanh",
    url: "/check-in",
    accessScope: "all",
  },
];

/**
 * Kiểm tra quyền truy cập một phạm vi điều hướng dựa trên hồ sơ người dùng hiện tại.
 */
export function canAccessNavScope(
  profile: Record<string, unknown> | null | undefined,
  scope: NavAccessScope
): boolean {
  if (scope === "all") return true;
  if (!profile) return false;

  const isDirector = isAdminOrDirector(profile);
  if (isDirector) return true;

  const phongBan = profile.phong_ban as { ten?: string } | undefined;
  const deptName = (phongBan?.ten || "").trim().toLowerCase();

  switch (scope) {
    case "director":
      return false;
    case "approvals":
      return canAccessApprovalsHub(profile);
    case "sales":
      return (
        hasPermission(profile, ["sales.view", "sales.create", "sales.approve"]) ||
        deptName.includes("kế toán") ||
        deptName.includes("nhân sự") ||
        deptName.includes("kinh doanh")
      );
    case "finance":
      return (
        hasPermission(profile, ["finance.view", "finance.manage", "cashbook.close_period"]) ||
        deptName.includes("kế toán")
      );
    default:
      return true;
  }
}

/**
 * Phân giải đường dẫn hiện tại thành Breadcrumb phân cấp (Nhóm > Mục cha > Trang hiện tại).
 */
export function resolveRouteBreadcrumb(pathname: string): {
  groupLabel: string;
  parentTitle?: string;
  title: string;
} {
  // Ưu tiên khớp chính xác hoặc prefix dài nhất (ví dụ /warehouses trước /warehouse)
  const sorted = [...ROUTE_CATALOG].sort((a, b) => b.url.length - a.url.length);
  const match = sorted.find(
    (route) => pathname === route.url || pathname.startsWith(`${route.url}/`)
  );

  if (match) {
    return {
      groupLabel: match.groupLabel,
      parentTitle: match.parentTitle,
      title: match.title,
    };
  }

  return {
    groupLabel: "Hệ Thống",
    title: "Quản Lý Doanh Nghiệp",
  };
}

export function getPinnedRoutes(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PINNED_ROUTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function savePinnedRoutes(urls: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PINNED_ROUTES_KEY, JSON.stringify(urls));
  } catch {
    // Bỏ qua lỗi quota hoặc private mode của trình duyệt
  }
}

export function getRecentRoutes(): RecentRouteEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_ROUTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordRecentRoute(pathname: string): void {
  if (typeof window === "undefined" || !pathname || pathname === "/") return;
  try {
    const meta = ROUTE_CATALOG.find(
      (route) => pathname === route.url || pathname.startsWith(`${route.url}/`)
    );
    if (!meta) return;

    const existing = getRecentRoutes().filter((entry) => entry.url !== meta.url);
    const updated: RecentRouteEntry[] = [
      {
        url: meta.url,
        title: meta.title,
        groupLabel: meta.groupLabel,
        visitedAt: Date.now(),
      },
      ...existing,
    ].slice(0, MAX_RECENT_ROUTES);

    window.localStorage.setItem(RECENT_ROUTES_KEY, JSON.stringify(updated));
  } catch {
    // Bỏ qua lỗi lưu trữ cục bộ
  }
}
