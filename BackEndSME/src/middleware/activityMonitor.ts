import type { Request, Response, NextFunction } from "express";
import { getDB } from "../config/database.js";
import { logAction } from "../utils/auditLogger.js";
import { notifyUser } from "../utils/socketManager.js";
import { inferRoleCode } from "../utils/permissions.js";
import logger from "../utils/logger.js";
import type { RoleCode, UserRecord } from "../types/index.js";

interface ModuleRouteMeta {
  prefix: string;
  moduleKey: string;
  moduleLabel: string;
  frontendLink: string;
  managerRole: RoleCode | null;
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const IGNORED_PATH_PREFIXES: readonly string[] = [
  "/users/login",
  "/users/refresh",
  "/users/logout",
  "/users/2fa",
  "/notifications",
  "/thong-bao",
  "/ai-copilot",
  "/search",
  "/portal",
  "/health",
];

const MODULE_ROUTE_MAP: readonly ModuleRouteMeta[] = [
  // Kinh doanh & Bán hàng -> sales_manager
  { prefix: "/crm-pipeline", moduleKey: "crm_pipeline", moduleLabel: "Phễu cơ hội (CRM)", frontendLink: "/crm-pipeline", managerRole: "sales_manager" },
  { prefix: "/quotations", moduleKey: "quotations", moduleLabel: "Báo giá B2B", frontendLink: "/quotations", managerRole: "sales_manager" },
  { prefix: "/bao-gia", moduleKey: "quotations", moduleLabel: "Báo giá B2B", frontendLink: "/quotations", managerRole: "sales_manager" },
  { prefix: "/promotions", moduleKey: "promotions", moduleLabel: "Khuyến mãi & Loyalty", frontendLink: "/promotions", managerRole: "sales_manager" },
  { prefix: "/pos-shifts", moduleKey: "pos_shifts", moduleLabel: "Ca thu ngân POS", frontendLink: "/pos", managerRole: "sales_manager" },
  { prefix: "/contracts", moduleKey: "contracts", moduleLabel: "Hợp đồng B2B", frontendLink: "/contracts", managerRole: "sales_manager" },
  { prefix: "/warranty", moduleKey: "warranty", moduleLabel: "Bảo hành sản phẩm", frontendLink: "/contracts", managerRole: "sales_manager" },
  { prefix: "/ecommerce-sync", moduleKey: "ecommerce_sync", moduleLabel: "Đồng bộ sàn TMĐT", frontendLink: "/ecommerce-sync", managerRole: "sales_manager" },
  { prefix: "/orders", moduleKey: "orders", moduleLabel: "Đơn hàng", frontendLink: "/sales", managerRole: "sales_manager" },
  { prefix: "/don-hang", moduleKey: "orders", moduleLabel: "Đơn hàng", frontendLink: "/sales", managerRole: "sales_manager" },
  { prefix: "/returns", moduleKey: "returns", moduleLabel: "Đổi trả hàng (RMA)", frontendLink: "/returns", managerRole: "sales_manager" },
  { prefix: "/doi-tra", moduleKey: "returns", moduleLabel: "Đổi trả hàng (RMA)", frontendLink: "/returns", managerRole: "sales_manager" },
  { prefix: "/shipping", moduleKey: "shipping", moduleLabel: "Vận chuyển & Giao hàng", frontendLink: "/shipping", managerRole: "sales_manager" },
  { prefix: "/van-chuyen", moduleKey: "shipping", moduleLabel: "Vận chuyển & Giao hàng", frontendLink: "/shipping", managerRole: "sales_manager" },
  { prefix: "/partners", moduleKey: "partners", moduleLabel: "Khách hàng & NCC", frontendLink: "/partners", managerRole: "sales_manager" },
  { prefix: "/doi-tac", moduleKey: "partners", moduleLabel: "Khách hàng & NCC", frontendLink: "/partners", managerRole: "sales_manager" },

  // Kho & Mua hàng -> warehouse_manager
  { prefix: "/warehouses", moduleKey: "warehouses", moduleLabel: "Đa kho & Chuyển kho", frontendLink: "/warehouses", managerRole: "warehouse_manager" },
  { prefix: "/procurement", moduleKey: "procurement", moduleLabel: "Mua hàng PR/RFQ", frontendLink: "/procurement", managerRole: "warehouse_manager" },
  { prefix: "/stock-adjustments", moduleKey: "dieu_chinh_kho", moduleLabel: "Kiểm kê điều chỉnh kho", frontendLink: "/stock-adjustments", managerRole: "warehouse_manager" },
  { prefix: "/dieu-chinh-kho", moduleKey: "dieu_chinh_kho", moduleLabel: "Kiểm kê điều chỉnh kho", frontendLink: "/stock-adjustments", managerRole: "warehouse_manager" },
  { prefix: "/stock-ledger", moduleKey: "stock_ledger", moduleLabel: "Thẻ kho & XNT", frontendLink: "/stock-ledger", managerRole: "warehouse_manager" },
  { prefix: "/the-kho", moduleKey: "stock_ledger", moduleLabel: "Thẻ kho & XNT", frontendLink: "/stock-ledger", managerRole: "warehouse_manager" },
  { prefix: "/batches", moduleKey: "batches", moduleLabel: "Lô hàng (FEFO)", frontendLink: "/traceability", managerRole: "warehouse_manager" },
  { prefix: "/lo-hang", moduleKey: "batches", moduleLabel: "Lô hàng (FEFO)", frontendLink: "/traceability", managerRole: "warehouse_manager" },
  { prefix: "/materials", moduleKey: "materials", moduleLabel: "Nguyên vật liệu", frontendLink: "/material/catalog", managerRole: "warehouse_manager" },
  { prefix: "/nguyen-lieu", moduleKey: "materials", moduleLabel: "Nguyên vật liệu", frontendLink: "/material/catalog", managerRole: "warehouse_manager" },

  // Sản xuất -> production_manager
  { prefix: "/production", moduleKey: "production", moduleLabel: "Lệnh sản xuất", frontendLink: "/product/orders", managerRole: "production_manager" },
  { prefix: "/san-xuat", moduleKey: "production", moduleLabel: "Lệnh sản xuất", frontendLink: "/product/orders", managerRole: "production_manager" },
  { prefix: "/bom", moduleKey: "bom", moduleLabel: "Định mức BOM", frontendLink: "/product/catalog", managerRole: "production_manager" },
  { prefix: "/products", moduleKey: "products", moduleLabel: "Danh mục sản phẩm", frontendLink: "/product/catalog", managerRole: "production_manager" },
  { prefix: "/san-pham", moduleKey: "products", moduleLabel: "Danh mục sản phẩm", frontendLink: "/product/catalog", managerRole: "production_manager" },
  { prefix: "/planning", moduleKey: "planning", moduleLabel: "Kế hoạch MRP", frontendLink: "/planning", managerRole: "production_manager" },

  // Tài chính & Kế toán -> chief_accountant
  { prefix: "/cashbook", moduleKey: "cashbook", moduleLabel: "Sổ quỹ & Công nợ", frontendLink: "/cashbook", managerRole: "chief_accountant" },
  { prefix: "/so-quy", moduleKey: "cashbook", moduleLabel: "Sổ quỹ & Công nợ", frontendLink: "/cashbook", managerRole: "chief_accountant" },
  { prefix: "/financial", moduleKey: "financial", moduleLabel: "Báo cáo tài chính", frontendLink: "/financial-reports", managerRole: "chief_accountant" },
  { prefix: "/tai-chinh", moduleKey: "financial", moduleLabel: "Báo cáo tài chính", frontendLink: "/financial-reports", managerRole: "chief_accountant" },
  { prefix: "/accounting", moduleKey: "accounting", moduleLabel: "Thuế VAT · TSCĐ · Ngân sách", frontendLink: "/fixed-assets", managerRole: "chief_accountant" },
  { prefix: "/payments", moduleKey: "payments", moduleLabel: "Thanh toán VietQR", frontendLink: "/cashbook", managerRole: "chief_accountant" },
  { prefix: "/thanh-toan", moduleKey: "payments", moduleLabel: "Thanh toán VietQR", frontendLink: "/cashbook", managerRole: "chief_accountant" },

  // Nhân sự & Tiền lương -> hr_manager
  { prefix: "/hr-requests", moduleKey: "hr_requests", moduleLabel: "Đơn từ nhân sự (ESS)", frontendLink: "/hr-requests", managerRole: "hr_manager" },
  { prefix: "/payroll", moduleKey: "payroll", moduleLabel: "Chấm công & Bảng lương", frontendLink: "/payroll", managerRole: "hr_manager" },
  { prefix: "/luong", moduleKey: "payroll", moduleLabel: "Chấm công & Bảng lương", frontendLink: "/payroll", managerRole: "hr_manager" },
  { prefix: "/departments", moduleKey: "departments", moduleLabel: "Phòng ban & Chức vụ", frontendLink: "/department", managerRole: "hr_manager" },
  { prefix: "/phongban-chucvu", moduleKey: "departments", moduleLabel: "Phòng ban & Chức vụ", frontendLink: "/department", managerRole: "hr_manager" },
  { prefix: "/users", moduleKey: "users", moduleLabel: "Hồ sơ nhân sự", frontendLink: "/staff", managerRole: "hr_manager" },

  // Phê duyệt & Hệ thống -> Giám đốc
  { prefix: "/approvals", moduleKey: "approvals", moduleLabel: "Trình ký & Phê duyệt", frontendLink: "/approvals", managerRole: null },
  { prefix: "/import", moduleKey: "import", moduleLabel: "Nhập dữ liệu Excel", frontendLink: "/import", managerRole: null },
  { prefix: "/settings", moduleKey: "settings", moduleLabel: "Cấu hình hệ thống", frontendLink: "/settings", managerRole: null },
  { prefix: "/bot", moduleKey: "automation", moduleLabel: "Tự động hóa & Bot", frontendLink: "/automation", managerRole: null },
];

function resolveActionVerb(method: string, path: string): { code: string; label: string } {
  const lower = path.toLowerCase();
  if (lower.includes("approve") || lower.includes("duyet")) return { code: "APPROVE", label: "phê duyệt" };
  if (lower.includes("reject") || lower.includes("tu-choi")) return { code: "REJECT", label: "từ chối" };
  if (method === "POST") return { code: "CREATE", label: "tạo mới / ghi nhận" };
  if (method === "DELETE") return { code: "DELETE", label: "xóa" };
  return { code: "UPDATE", label: "cập nhật" };
}

function resolveModuleMeta(subPath: string): ModuleRouteMeta | null {
  for (const entry of MODULE_ROUTE_MAP) {
    if (subPath === entry.prefix || subPath.startsWith(`${entry.prefix}/`)) {
      return entry;
    }
  }
  return null;
}

/**
 * Middleware tự động ghi Audit Log và gửi thông báo real-time tới Giám đốc
 * cùng Trưởng phòng phụ trách phân hệ mỗi khi bất kỳ phân hệ nào ghi nhận thay đổi (2xx).
 */
export function activityAuditAndNotify(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!MUTATION_METHODS.has(req.method)) {
    return next();
  }

  const subPath = req.path || "";
  if (IGNORED_PATH_PREFIXES.some((p) => subPath === p || subPath.startsWith(`${p}/`))) {
    return next();
  }

  const meta = resolveModuleMeta(subPath);
  if (!meta) {
    return next();
  }

  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;

    const actor = req.user as (UserRecord & { _id?: unknown }) | undefined;
    if (!actor || !actor.tai_khoan) return;

    const action = resolveActionVerb(req.method, subPath);
    const actorName = actor.ho_ten || actor.tai_khoan;
    const description = `[${meta.moduleLabel}] ${actorName} (${actor.tai_khoan}) vừa ${action.label} (${req.method} ${subPath})`;
    const ip =
      (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
      req.ip ||
      null;

    // 1. Ghi nhận Audit Log tự động (không chặn luồng phản hồi)
    void logAction(
      action.code,
      meta.moduleKey,
      (req.params?.id as string | undefined) || null,
      description,
      { tai_khoan: actor.tai_khoan, ho_ten: actorName },
      ip
    );

    // 2. Gửi thông báo tới Giám đốc + Trưởng phòng phụ trách phân hệ
    void (async () => {
      try {
        const db = getDB();
        const activeUsers = (await db
          .collection("users")
          .find(
            { trang_thai: { $ne: 0 } },
            { projection: { _id: 1, tai_khoan: 1, ho_ten: 1, role: 1, phong_ban: 1, chuc_vu: 1 } }
          )
          .toArray()) as unknown as (Omit<UserRecord, "_id"> & { _id: unknown })[];

        const actorIdStr = actor._id ? String(actor._id) : "";
        const targetRoles = new Set<RoleCode>(["director"]);
        if (meta.managerRole) {
          targetRoles.add(meta.managerRole);
        }

        const recipients = activeUsers.filter((u) => {
          if (!u.tai_khoan) return false;
          if (actorIdStr && String(u._id) === actorIdStr) return false;
          const role = inferRoleCode(u as unknown as UserRecord);
          return targetRoles.has(role);
        });

        for (const supervisor of recipients) {
          notifyUser(
            supervisor.tai_khoan!,
            {
              title: `${meta.moduleLabel} — Có ghi nhận mới`,
              message: description,
              type: "ACTIVITY_NOTICE",
              lien_ket: meta.frontendLink,
              created_by: { ho_ten: actorName, tai_khoan: actor.tai_khoan },
            },
            String(supervisor._id)
          );
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn("activityAuditAndNotify supervisor dispatch failed", { error: msg });
      }
    })();
  });

  next();
}
