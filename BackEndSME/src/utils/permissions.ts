import type {
  PermissionDefinition,
  RoleCode,
  RoleDefinition,
  UserRecord,
} from "../types/index.js";

/**
 * permissions.ts — Single source of truth cho RBAC 13 Vai trò & Phân quyền cách ly theo Phòng ban.
 *
 * Nguyên tắc phân luồng:
 *   1. `admin` (Quản trị hệ thống): Toàn quyền ("all") — cấu hình, phân quyền, thao tác mọi phân hệ.
 *   2. `director` (Giám đốc): Chỉ giám sát thông tin toàn hệ thống (Read-Only trên toàn bộ phân hệ,
 *      KHÔNG có quyền tạo/sửa/xóa nghiệp vụ hay cấu hình hệ thống).
 *   3. 5 phòng ban nghiệp vụ cách ly chặt chẽ (Kinh doanh, Kho & Mua hàng, Sản xuất, Tài chính/Kế toán, Nhân sự):
 *      Phòng này KHÔNG thể xem hoặc thao tác dữ liệu của phòng khác.
 */
export const PERMISSION_LIST: readonly PermissionDefinition[] = [
  // Kinh doanh & Bán hàng
  { code: "sales.view", label: "Xem đơn bán hàng, CRM, báo giá & khuyến mãi", group: "Kinh doanh" },
  { code: "sales.create", label: "Tạo đơn bán hàng / POS / Báo giá / CRM", group: "Kinh doanh" },
  { code: "sales.approve", label: "Duyệt & vận hành đơn bán hàng, khuyến mãi", group: "Kinh doanh" },
  { code: "partners.manage", label: "Quản lý khách hàng & nhà cung cấp", group: "Kinh doanh" },

  // Kho & Mua hàng
  { code: "warehouse.view", label: "Xem tồn kho, đa kho, lô hàng & thẻ kho", group: "Kho & Mua hàng" },
  { code: "stock_adjustment.create", label: "Tạo phiếu kiểm kê / điều chỉnh kho", group: "Kho & Mua hàng" },
  { code: "warehouse.approve", label: "Duyệt điều chỉnh kho, chuyển kho & xuất nhập kho", group: "Kho & Mua hàng" },
  { code: "purchase.manage", label: "Tạo & duyệt yêu cầu mua hàng (PR/RFQ/PO)", group: "Kho & Mua hàng" },
  { code: "rma.qc", label: "Kiểm định QC & hoàn tất đổi trả (RMA)", group: "Kho & Mua hàng" },

  // Sản xuất
  { code: "production.view", label: "Xem lệnh sản xuất, BOM & Kanban xưởng", group: "Sản xuất" },
  { code: "production.update_stage", label: "Cập nhật tiến độ công đoạn SX", group: "Sản xuất" },
  { code: "production.manage", label: "Tạo lệnh sản xuất & phiếu nhập thành phẩm", group: "Sản xuất" },
  { code: "bom.manage", label: "Thiết lập định mức nguyên vật liệu (BOM)", group: "Sản xuất" },

  // Tài chính & Kế toán
  { code: "finance.view", label: "Xem sổ quỹ, công nợ, VAT, TSCĐ & báo cáo P&L", group: "Tài chính" },
  { code: "cashbook.create", label: "Tạo phiếu thu / phiếu chi sổ quỹ", group: "Tài chính" },
  { code: "cashbook.close_period", label: "Khóa sổ / mở khóa kỳ kế toán & hủy phiếu", group: "Tài chính" },
  { code: "finance.manage", label: "Quản lý giá vốn COGS, VAT, TSCĐ & ngân sách", group: "Tài chính" },

  // Nhân sự & Tiền lương
  { code: "hr.view", label: "Xem hồ sơ nhân sự, đơn từ ESS & chấm công", group: "Nhân sự" },
  { code: "hr.manage", label: "Quản lý danh sách nhân sự & cơ cấu phòng ban", group: "Nhân sự" },
  { code: "attendance.manage", label: "Chấm công & duyệt đơn nghỉ phép/OT", group: "Nhân sự" },
  { code: "payroll.view", label: "Xem bảng lương", group: "Nhân sự" },
  { code: "payroll.manage", label: "Tính lương & duyệt chi trả lương", group: "Nhân sự" },

  // Giám sát, Phê duyệt & Hệ thống
  { code: "approvals.view", label: "Truy cập Hộp thư Trình ký & Phê duyệt", group: "Hệ thống" },
  { code: "approvals.approve", label: "Phê duyệt / từ chối chứng từ trình ký", group: "Hệ thống" },
  { code: "audit.view", label: "Giám sát Nhật ký hệ thống (Audit Log)", group: "Hệ thống" },
  { code: "system.monitor", label: "Giám sát toàn bộ thông tin hệ thống (Chỉ xem)", group: "Hệ thống" },
  { code: "all", label: "Toàn quyền quản trị hệ thống (Admin)", group: "Hệ thống" },
];

export const ROLE_DEFINITIONS: Record<RoleCode, RoleDefinition> = {
  admin: {
    code: "admin",
    label: "Quản trị hệ thống (Admin Toàn quyền)",
    permissions: ["all"],
  },
  director: {
    code: "director",
    label: "Giám đốc (Giám sát & Phê duyệt toàn hệ thống)",
    permissions: [
      "system.monitor",
      "sales.view",
      "sales.approve",
      "warehouse.view",
      "warehouse.approve",
      "production.view",
      "finance.view",
      "hr.view",
      "payroll.view",
      "approvals.view",
      "approvals.approve",
      "audit.view",
    ],
  },
  sales_manager: {
    code: "sales_manager",
    label: "Trưởng phòng Kinh doanh",
    permissions: [
      "sales.view",
      "sales.create",
      "sales.approve",
      "partners.manage",
      "approvals.view",
      "approvals.approve",
      "audit.view",
    ],
  },
  sales_staff: {
    code: "sales_staff",
    label: "Nhân viên Kinh doanh",
    permissions: ["sales.view", "sales.create", "partners.manage"],
  },
  chief_accountant: {
    code: "chief_accountant",
    label: "Kế toán trưởng",
    permissions: [
      "finance.view",
      "finance.manage",
      "cashbook.create",
      "cashbook.close_period",
      "payroll.view",
      "payroll.manage",
      "approvals.view",
      "approvals.approve",
      "audit.view",
    ],
  },
  accountant: {
    code: "accountant",
    label: "Nhân viên Kế toán",
    permissions: ["finance.view", "cashbook.create", "payroll.view"],
  },
  hr_manager: {
    code: "hr_manager",
    label: "Trưởng phòng Nhân sự",
    permissions: [
      "hr.view",
      "hr.manage",
      "attendance.manage",
      "payroll.view",
      "payroll.manage",
      "approvals.view",
      "approvals.approve",
      "audit.view",
    ],
  },
  hr_staff: {
    code: "hr_staff",
    label: "Nhân viên Nhân sự",
    permissions: ["hr.view", "attendance.manage", "payroll.view"],
  },
  warehouse_manager: {
    code: "warehouse_manager",
    label: "Thủ kho / Trưởng kho",
    permissions: [
      "warehouse.view",
      "warehouse.approve",
      "purchase.manage",
      "stock_adjustment.create",
      "rma.qc",
      "approvals.view",
      "approvals.approve",
      "audit.view",
    ],
  },
  warehouse_staff: {
    code: "warehouse_staff",
    label: "Nhân viên Kho",
    permissions: ["warehouse.view", "stock_adjustment.create"],
  },
  production_manager: {
    code: "production_manager",
    label: "Trưởng xưởng / Quản đốc",
    permissions: [
      "production.view",
      "production.update_stage",
      "production.manage",
      "bom.manage",
      "approvals.view",
      "approvals.approve",
      "audit.view",
    ],
  },
  production_staff: {
    code: "production_staff",
    label: "Công nhân Sản xuất",
    permissions: ["production.view", "production.update_stage"],
  },
  user: {
    code: "user",
    label: "Nhân viên cơ bản",
    permissions: [],
  },
};

function isKnownRoleCode(value: string): value is RoleCode {
  return value in ROLE_DEFINITIONS;
}

/**
 * Kiểm tra tài khoản có phải Admin hệ thống toàn quyền hay không.
 * Lưu ý: Giám đốc (`director`) KHÔNG còn gộp vào Admin toàn quyền.
 */
export function isAdminUserRecord(user: UserRecord | null | undefined): boolean {
  if (!user) return false;
  if (user.role === "director") return false;
  if (user.role === "admin" || user.is_admin === true || user.role_id === 1) return true;
  if (user.tai_khoan === "admin") return true;

  const chucVuRoleCode = (user.chuc_vu?.role_code || "").toLowerCase().trim();
  const titleName = (user.chuc_vu?.ten || user.chuc_vu?.code || user.position || "").toLowerCase().trim();
  const deptName = (user.phong_ban?.ten || user.phong_ban?.code || user.department || "").toLowerCase().trim();

  if (chucVuRoleCode === "admin") return true;
  if (titleName === "admin" || titleName === "quản trị hệ thống" || deptName === "admin") return true;

  return false;
}

/**
 * Kiểm tra tài khoản có phải Giám đốc (chỉ giám sát thông tin toàn bộ hệ thống) hay không.
 */
export function isDirectorUserRecord(user: UserRecord | null | undefined): boolean {
  if (!user || isAdminUserRecord(user)) return false;
  if (user.role === "director") return true;

  const chucVuRoleCode = (user.chuc_vu?.role_code || "").toLowerCase().trim();
  if (chucVuRoleCode === "director") return true;

  const deptName = (user.phong_ban?.ten || user.phong_ban?.code || user.department || "").toLowerCase().trim();
  const titleName = (user.chuc_vu?.ten || user.chuc_vu?.code || user.position || "").toLowerCase().trim();

  if (titleName === "thư ký") return false;

  return (
    deptName === "phòng giám đốc" ||
    deptName === "ban giám đốc" ||
    deptName === "board" ||
    titleName === "giám đốc" ||
    titleName === "tổng giám đốc" ||
    titleName === "director"
  );
}

/**
 * Suy luận role_code chuẩn của user từ:
 * 1. Admin hệ thống
 * 2. Giám đốc (director)
 * 3. user.role / user.chuc_vu.role_code
 * 4. Tên chức vụ + tên phòng ban (tương thích ngược dữ liệu cũ)
 */
export function inferRoleCode(user: UserRecord | null | undefined): RoleCode {
  if (!user) return "user";
  if (isAdminUserRecord(user)) return "admin";
  if (isDirectorUserRecord(user)) return "director";

  const directRole = String(user.role || "").trim().toLowerCase();
  if (directRole && directRole !== "user" && isKnownRoleCode(directRole)) {
    return directRole;
  }

  const posRole = String(user.chuc_vu?.role_code || "").trim().toLowerCase();
  if (posRole && isKnownRoleCode(posRole)) {
    return posRole;
  }

  const titleName = (user.chuc_vu?.ten || user.chuc_vu?.code || user.position || "").toLowerCase().trim();
  const deptName = (user.phong_ban?.ten || user.phong_ban?.code || user.department || "").toLowerCase().trim();

  if (titleName.includes("thủ kho") || titleName.includes("trưởng kho") || titleName === "warehouse_manager") {
    return "warehouse_manager";
  }
  if (titleName.includes("nhân viên kho")) return "warehouse_staff";

  if (titleName.includes("trưởng xưởng") || titleName.includes("quản đốc") || titleName === "production_manager") {
    return "production_manager";
  }
  if (titleName.includes("công nhân") || titleName.includes("sản xuất")) return "production_staff";

  if (titleName.includes("kế toán trưởng")) return "chief_accountant";
  if (titleName.includes("kế toán")) return "accountant";

  if (titleName.includes("trưởng phòng kinh doanh")) return "sales_manager";
  if (titleName.includes("trưởng phòng nhân sự")) return "hr_manager";

  if (titleName === "trưởng phòng") {
    if (deptName.includes("kinh doanh")) return "sales_manager";
    if (deptName.includes("nhân sự")) return "hr_manager";
    if (deptName.includes("kế toán")) return "chief_accountant";
    if (deptName.includes("kho")) return "warehouse_manager";
    if (deptName.includes("sản xuất")) return "production_manager";
  }

  if (titleName.includes("kinh doanh") || titleName.includes("sale")) return "sales_staff";
  if (titleName.includes("nhân sự")) return "hr_staff";

  if (deptName.includes("kho") && user.is_approver) return "warehouse_manager";
  if (deptName.includes("sản xuất") && user.is_production_manager) return "production_manager";

  return "user";
}

export function getEffectivePermissions(user: UserRecord | null | undefined): Set<string> {
  if (!user) return new Set<string>();
  const roleCode = inferRoleCode(user);
  const rolePerms = ROLE_DEFINITIONS[roleCode]?.permissions || [];
  const posPerms = Array.isArray(user.chuc_vu?.quyen_han) ? user.chuc_vu.quyen_han : [];
  const userPerms = Array.isArray(user.quyen_han) ? user.quyen_han : [];

  const merged = new Set<string>([...rolePerms, ...posPerms, ...userPerms]);
  if (isAdminUserRecord(user)) {
    merged.add("all");
  }
  return merged;
}

export function hasPermission(
  user: UserRecord | null | undefined,
  required: string | readonly string[]
): boolean {
  if (!user) return false;
  const perms = getEffectivePermissions(user);
  if (perms.has("all")) return true;
  if (Array.isArray(required)) {
    return required.some((p) => perms.has(p));
  }
  return perms.has(required as string);
}

export const DEPARTMENT_MANAGER_ROLES: readonly RoleCode[] = [
  "sales_manager",
  "warehouse_manager",
  "production_manager",
  "chief_accountant",
  "hr_manager",
];

export function isDepartmentManagerRecord(user: UserRecord | null | undefined): boolean {
  if (!user) return false;
  const role = inferRoleCode(user);
  return DEPARTMENT_MANAGER_ROLES.includes(role);
}

/**
 * Danh sách module Audit Log mà từng Trưởng phòng được quyền giám sát.
 * - Admin & Giám đốc (`director`) trả về `null` (xem toàn bộ hệ thống).
 * - Trưởng phòng chỉ xem log thuộc phòng ban của mình.
 * - Nhân viên thường trả về `[]`.
 */
export const DEPARTMENT_AUDIT_MODULES: Record<string, readonly string[]> = {
  sales_manager: [
    "sales",
    "orders",
    "don_hang",
    "crm",
    "crm_pipeline",
    "quotations",
    "bao_gia",
    "promotions",
    "pos",
    "pos_shifts",
    "contracts",
    "warranty",
    "returns",
    "doi_tra",
    "shipping",
    "van_chuyen",
    "partners",
    "doi_tac",
    "ecommerce_sync",
  ],
  warehouse_manager: [
    "warehouse",
    "warehouses",
    "stock_adjustments",
    "dieu_chinh_kho",
    "stock_ledger",
    "the_kho",
    "batches",
    "lo_hang",
    "procurement",
    "materials",
    "nguyen_lieu",
    "returns",
    "doi_tra",
    "shipping",
    "van_chuyen",
  ],
  production_manager: [
    "production",
    "san_xuat",
    "bom",
    "products",
    "san_pham",
    "batches",
    "lo_hang",
    "planning",
  ],
  chief_accountant: [
    "cashbook",
    "so_quy",
    "financial",
    "tai_chinh",
    "accounting",
    "period_closing",
    "payroll",
    "luong",
    "payments",
    "thanh_toan",
    "contracts",
    "partners",
  ],
  hr_manager: [
    "hr",
    "hr_requests",
    "staff",
    "users",
    "departments",
    "phongban_chucvu",
    "payroll",
    "luong",
    "cham_cong",
  ],
};

export function getDepartmentAuditScope(user: UserRecord | null | undefined): readonly string[] | null {
  if (!user) return [];
  if (isAdminUserRecord(user) || isDirectorUserRecord(user)) return null;
  const role = inferRoleCode(user);
  return DEPARTMENT_AUDIT_MODULES[role] || [];
}
