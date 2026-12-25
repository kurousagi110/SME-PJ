// Aggregates all v1 routes with centralized Department Isolation & Director Read-Only guards.
// Mounted at /api/v1 in server.ts.

import { Router } from "express";
import {
  enforceDepartmentAccess,
  verifyApprovalHubAccess,
  verifyToken,
} from "../../middleware/auth.js";
import VanChuyenController from "../../controllers/vanChuyenController.js";
import { activityAuditAndNotify } from "../../middleware/activityMonitor.js";

import healthRoute             from "./health.route.js";
import usersRoute              from "./users.route.js";
import productRoute            from "./product.route.js";
import materialRoute           from "./material.route.js";
import bomRoute                from "./bom.route.js";
import productionRoute         from "./production.route.js";
import orderRoute              from "./order.route.js";
import payrollRoute            from "./payroll.route.js";
import dashboardRoute          from "./dashboard.route.js";
import departmentPositionRoute from "./department-position.route.js";
import stockAdjustmentRoute    from "./stock-adjustment.route.js";
import auditLogRoute           from "./audit-log.route.js";
import cashbookRoute           from "./cashbook.route.js";
import partnerRoute            from "./partner.route.js";
import importRoute             from "./import.route.js";
import planningRoute           from "./planning.route.js";
import aiCopilotRoute          from "./ai-copilot.route.js";
import shippingRoute           from "./shipping.route.js";
import notificationRoute       from "./notification.route.js";
import approvalRoute           from "./approval.route.js";
import returnOrderRoute        from "./return-order.route.js";
import stockLedgerRoute        from "./stock-ledger.route.js";
import quotationRoute          from "./quotation.route.js";
import paymentRoute            from "./payment.route.js";
import batchRoute              from "./batch.route.js";
import financialRoute          from "./financial.route.js";
import botRoute                from "./bot.route.js";
import contractRoute           from "./contract.route.js";
import warrantyRoute           from "./warranty.route.js";
import portalRoute             from "./portal.route.js";
import searchRoute             from "./search.route.js";
import settingsRoute           from "./settings.route.js";
import promotionRoute          from "./promotion.route.js";
import posShiftRoute           from "./pos-shift.route.js";
import hrRequestRoute          from "./hr-request.route.js";
import warehouseRoute          from "./warehouse.route.js";
import crmPipelineRoute        from "./crm-pipeline.route.js";
import procurementRoute        from "./procurement.route.js";
import einvoiceRoute           from "./einvoice.route.js";
import ledgerRoute             from "./ledger.route.js";
import accountingExpRoute      from "./accounting-expansion.route.js";
import ecommerceSyncRoute      from "./ecommerce-sync.route.js";

const v1Router = Router();

/* ─── Tự động ghi Audit Log & gửi thông báo Giám đốc + Trưởng phòng khi có ghi nhận ─── */
v1Router.use(activityAuditAndNotify);

/* ─── Department Permission Scopes (Cách ly dữ liệu từng phòng ban) ─── */
const SALES_ONLY       = enforceDepartmentAccess(["sales.view", "sales.create", "sales.approve"]);
const SALES_OR_FINANCE = enforceDepartmentAccess(["sales.view", "sales.create", "sales.approve", "finance.view"]);
const SALES_OR_WH      = enforceDepartmentAccess(["sales.view", "sales.create", "sales.approve", "warehouse.view", "rma.qc"]);
const PARTNERS_SCOPE   = enforceDepartmentAccess(["partners.manage", "sales.view", "purchase.manage", "finance.view"]);
const WAREHOUSE_ONLY   = enforceDepartmentAccess(["warehouse.view", "stock_adjustment.create", "warehouse.approve", "purchase.manage"]);
const WAREHOUSE_OR_FIN = enforceDepartmentAccess(["warehouse.view", "warehouse.approve", "finance.view"]);
const WAREHOUSE_OR_PRD = enforceDepartmentAccess(["warehouse.view", "warehouse.approve", "purchase.manage", "production.view", "bom.manage"]);
const PRODUCTION_ONLY  = enforceDepartmentAccess(["production.view", "production.update_stage", "production.manage", "bom.manage"]);
const CATALOG_SCOPE    = enforceDepartmentAccess(["sales.view", "warehouse.view", "production.view", "bom.manage", "finance.view"]);
const PLANNING_SCOPE   = enforceDepartmentAccess(["sales.view", "warehouse.view", "production.view", "purchase.manage"]);
const ORDERS_SCOPE     = enforceDepartmentAccess(["sales.view", "sales.create", "sales.approve", "warehouse.view", "production.view", "finance.view"]);
const FINANCE_ONLY     = enforceDepartmentAccess(["finance.view", "cashbook.create", "cashbook.close_period", "finance.manage"]);
const APPROVALS_SCOPE  = [verifyToken, verifyApprovalHubAccess] as const;
const IMPORT_SCOPE     = enforceDepartmentAccess(["warehouse.approve", "purchase.manage", "sales.approve", "hr.manage"]);

/* ─── 1. Public & Self-Service Endpoints (Kiểm soát chi tiết bên trong từng route) ─── */
v1Router.use("/health",             healthRoute);            // Public health check
v1Router.use("/portal",             portalRoute);            // Public customer portal
v1Router.use("/users",              usersRoute);             // Auth, /me & HR/Admin user management
v1Router.use("/departments",        departmentPositionRoute);// Dropdown phòng ban & Admin CRUD
v1Router.use("/dashboard",          dashboardRoute);         // Role-adaptive dashboard
v1Router.use("/notifications",      notificationRoute);      // Personal notifications
v1Router.use("/search",             searchRoute);            // Omni-search
v1Router.use("/ai-copilot",         aiCopilotRoute);         // Role-scoped AI Copilot
v1Router.use("/hr-requests",        hrRequestRoute);         // ESS cá nhân & quản lý HR
v1Router.use("/payroll",            payrollRoute);           // Chấm công/lương cá nhân & HR/Kế toán
v1Router.use("/settings",           settingsRoute);          // GET company info, PUT Admin only
v1Router.use("/payments",           paymentRoute);           // VietQR & Webhook (auth per-route)
v1Router.use("/bot",                botRoute);               // Bot webhook & Admin config

/* Webhook hãng vận chuyển: gọi từ server GHN/GHTK/VTP nên không có JWT. Phải khai báo TRƯỚC
 * lớp SALES_OR_WH; controller tự xác thực bằng SHIPPING_WEBHOOK_SECRET (fail-closed). */
v1Router.post(["/shipping/webhook", "/van-chuyen/webhook"], VanChuyenController.handleCarrierWebhook);

/* ─── 2. Phòng Kinh Doanh & Bán Hàng ─── */
v1Router.use("/crm-pipeline",       SALES_ONLY,       crmPipelineRoute);
v1Router.use("/quotations",         SALES_ONLY,       quotationRoute);
v1Router.use("/promotions",         SALES_ONLY,       promotionRoute);
v1Router.use("/pos-shifts",         SALES_OR_FINANCE, posShiftRoute);
v1Router.use("/contracts",          SALES_OR_FINANCE, contractRoute);
v1Router.use("/warranty",           SALES_OR_FINANCE, warrantyRoute);
v1Router.use("/ecommerce-sync",     SALES_OR_FINANCE, ecommerceSyncRoute);
v1Router.use("/returns",            SALES_OR_WH,      returnOrderRoute);
v1Router.use("/shipping",           SALES_OR_WH,      shippingRoute);
v1Router.use("/partners",           PARTNERS_SCOPE,   partnerRoute);
v1Router.use("/orders",             ORDERS_SCOPE,     orderRoute);

/* ─── 3. Phòng Kho, Mua Hàng & Sản Xuất ─── */
v1Router.use("/warehouses",         WAREHOUSE_ONLY,   warehouseRoute);
v1Router.use("/procurement",        WAREHOUSE_ONLY,   procurementRoute);
v1Router.use("/stock-adjustments",  WAREHOUSE_ONLY,   stockAdjustmentRoute);
v1Router.use("/stock-ledger",       WAREHOUSE_OR_FIN, stockLedgerRoute);
v1Router.use("/batches",            WAREHOUSE_OR_PRD, batchRoute);
v1Router.use("/materials",          WAREHOUSE_OR_PRD, materialRoute);
v1Router.use("/production",         PRODUCTION_ONLY,  productionRoute);
v1Router.use("/bom",                PRODUCTION_ONLY,  bomRoute);
v1Router.use("/products",           CATALOG_SCOPE,    productRoute);
v1Router.use("/planning",           PLANNING_SCOPE,   planningRoute);
v1Router.use("/import",             IMPORT_SCOPE,     importRoute);

/* ─── 4. Phòng Tài Chính & Kế Toán ─── */
v1Router.use("/cashbook",           FINANCE_ONLY,     cashbookRoute);
v1Router.use("/financial",          FINANCE_ONLY,     financialRoute);
v1Router.use("/einvoices",          FINANCE_ONLY,     einvoiceRoute);
v1Router.use("/ledger",             FINANCE_ONLY,     ledgerRoute);
v1Router.use("/accounting",         FINANCE_ONLY,     accountingExpRoute);

/* ─── 5. Phê Duyệt & Giám Sát Hệ Thống ─── */
v1Router.use("/approvals",          ...APPROVALS_SCOPE, approvalRoute);
v1Router.use("/audit-log",          auditLogRoute);          // Admin + Director (verifyAuditViewer)

/* ─── 6. Backward-Compatible Vietnamese Aliases (Áp dụng cùng bộ bảo vệ cách ly) ─── */
v1Router.use("/tai-chinh",          FINANCE_ONLY,     financialRoute);
v1Router.use("/the-kho",            WAREHOUSE_OR_FIN, stockLedgerRoute);
v1Router.use("/bao-gia",            SALES_ONLY,       quotationRoute);
v1Router.use("/thanh-toan",         paymentRoute);
v1Router.use("/lo-hang",            WAREHOUSE_OR_PRD, batchRoute);
v1Router.use("/san-pham",           CATALOG_SCOPE,    productRoute);
v1Router.use("/nguyen-lieu",        WAREHOUSE_OR_PRD, materialRoute);
v1Router.use("/san-xuat",           PRODUCTION_ONLY,  productionRoute);
v1Router.use("/don-hang",           ORDERS_SCOPE,     orderRoute);
v1Router.use("/luong",              payrollRoute);
v1Router.use("/phongban-chucvu",    departmentPositionRoute);
v1Router.use("/dieu-chinh-kho",     WAREHOUSE_ONLY,   stockAdjustmentRoute);
v1Router.use("/so-quy",             FINANCE_ONLY,     cashbookRoute);
v1Router.use("/doi-tac",            PARTNERS_SCOPE,   partnerRoute);
v1Router.use("/van-chuyen",         SALES_OR_WH,      shippingRoute);
v1Router.use("/thong-bao",          notificationRoute);
v1Router.use("/doi-tra",            SALES_OR_WH,      returnOrderRoute);

export default v1Router;
