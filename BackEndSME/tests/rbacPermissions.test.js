import test from "node:test";
import assert from "node:assert/strict";
import {
  ROLE_DEFINITIONS,
  PERMISSION_LIST,
  isAdminUserRecord,
  isDirectorUserRecord,
  getDepartmentAuditScope,
  inferRoleCode,
  hasPermission,
  getEffectivePermissions,
} from "../src/utils/permissions.js";

test("RBAC - inferRoleCode resolves Vietnamese titles and explicit role_code", () => {
  assert.equal(inferRoleCode({ role: "admin" }), "admin");
  assert.equal(
    inferRoleCode({ chuc_vu: { ten: "Trưởng phòng kinh doanh" }, phong_ban: { ten: "Phòng kinh doanh" } }),
    "sales_manager"
  );
  assert.equal(
    inferRoleCode({ chuc_vu: { ten: "Kế toán trưởng" }, phong_ban: { ten: "Phòng kế toán" } }),
    "chief_accountant"
  );
  assert.equal(
    inferRoleCode({ chuc_vu: { ten: "Trưởng phòng nhân sự" }, phong_ban: { ten: "Phòng nhân sự" } }),
    "hr_manager"
  );
  assert.equal(
    inferRoleCode({ chuc_vu: { ten: "Thủ kho" }, phong_ban: { ten: "Phòng kho" } }),
    "warehouse_manager"
  );
  assert.equal(
    inferRoleCode({ chuc_vu: { ten: "Trưởng xưởng" }, phong_ban: { ten: "Phòng sản xuất" } }),
    "production_manager"
  );
  assert.equal(
    inferRoleCode({ chuc_vu: { ten: "Phó giám đốc phụ trách tài chính", role_code: "chief_accountant" } }),
    "chief_accountant"
  );
});

test("RBAC - Secretary in Phòng giám đốc does NOT get automatic admin", () => {
  const secretary = {
    role: "user",
    phong_ban: { ten: "Phòng giám đốc" },
    chuc_vu: { ten: "Thư ký" },
  };
  assert.equal(isAdminUserRecord(secretary), false);
  assert.notEqual(inferRoleCode(secretary), "admin");
  assert.equal(hasPermission(secretary, "all"), false);
});

test("RBAC - getEffectivePermissions merges role, position, and user custom permissions", () => {
  const customUser = {
    role: "sales_staff",
    chuc_vu: { ten: "Nhân viên kinh doanh", quyen_han: ["approvals.view"] },
    quyen_han: ["sales.approve"],
  };
  const perms = getEffectivePermissions(customUser);
  assert.equal(perms.has("sales.view"), true);
  assert.equal(perms.has("approvals.view"), true);
  assert.equal(perms.has("sales.approve"), true);
  assert.equal(perms.has("cashbook.close_period"), false);
});

test("RBAC - Department permissions match business roles", () => {
  const admin = { role: "admin" };
  const truongKd = { chuc_vu: { ten: "Trưởng phòng kinh doanh" }, phong_ban: { ten: "Phòng kinh doanh" } };
  const keToanTruong = { chuc_vu: { ten: "Kế toán trưởng" }, phong_ban: { ten: "Phòng kế toán" } };
  const nhanSuTr = { chuc_vu: { ten: "Trưởng phòng nhân sự" }, phong_ban: { ten: "Phòng nhân sự" } };
  const thuKho = { chuc_vu: { ten: "Thủ kho" }, phong_ban: { ten: "Phòng kho" } };
  const truongXuong = { chuc_vu: { ten: "Trưởng xưởng" }, phong_ban: { ten: "Phòng sản xuất" } };
  const saleStaff = { chuc_vu: { ten: "Nhân viên kinh doanh" }, phong_ban: { ten: "Phòng kinh doanh" } };

  assert.equal(hasPermission(admin, "cashbook.close_period"), true);
  assert.equal(hasPermission(keToanTruong, "cashbook.close_period"), true);
  assert.equal(hasPermission(thuKho, "cashbook.close_period"), false);

  assert.equal(hasPermission(truongKd, "sales.approve"), true);
  assert.equal(hasPermission(saleStaff, "sales.approve"), false);

  assert.equal(hasPermission(nhanSuTr, "hr.manage"), true);
  assert.equal(hasPermission(nhanSuTr, "attendance.manage"), true);
  assert.equal(hasPermission(saleStaff, "hr.manage"), false);

  assert.equal(hasPermission(thuKho, "warehouse.approve"), true);
  assert.equal(hasPermission(truongKd, "warehouse.approve"), false);

  assert.equal(hasPermission(truongXuong, "production.manage"), true);
  assert.equal(hasPermission(thuKho, "production.manage"), false);
});

test("RBAC - ROLE_DEFINITIONS and PERMISSION_LIST are complete", () => {
  assert.ok(ROLE_DEFINITIONS.admin);
  assert.ok(ROLE_DEFINITIONS.director);
  assert.ok(ROLE_DEFINITIONS.sales_manager);
  assert.ok(ROLE_DEFINITIONS.chief_accountant);
  assert.ok(ROLE_DEFINITIONS.hr_manager);
  assert.ok(ROLE_DEFINITIONS.warehouse_manager);
  assert.ok(ROLE_DEFINITIONS.production_manager);
  assert.ok(PERMISSION_LIST.length >= 20);
});

test("RBAC - Admin has full privileges while Director is strictly read-only system monitor", () => {
  const admin = { tai_khoan: "admin", role: "admin" };
  const director = {
    tai_khoan: "giamdoc",
    role: "director",
    phong_ban: { ten: "Phòng giám đốc" },
    chuc_vu: { ten: "Giám đốc", role_code: "director" },
  };

  assert.equal(isAdminUserRecord(admin), true);
  assert.equal(isDirectorUserRecord(admin), false);
  assert.equal(hasPermission(admin, "all"), true);

  assert.equal(isAdminUserRecord(director), false);
  assert.equal(isDirectorUserRecord(director), true);
  assert.equal(inferRoleCode(director), "director");
  assert.equal(hasPermission(director, "system.monitor"), true);
  assert.equal(hasPermission(director, "sales.view"), true);
  assert.equal(hasPermission(director, "warehouse.view"), true);
  assert.equal(hasPermission(director, "production.view"), true);
  assert.equal(hasPermission(director, "finance.view"), true);
  assert.equal(hasPermission(director, "hr.view"), true);
  assert.equal(hasPermission(director, "audit.view"), true);

  // Director has monitoring + approval rights, but must NOT have operational write/admin privileges
  assert.equal(hasPermission(director, "approvals.approve"), true);
  assert.equal(hasPermission(director, "sales.approve"), true);
  assert.equal(hasPermission(director, "warehouse.approve"), true);
  assert.equal(hasPermission(director, "all"), false);
  assert.equal(hasPermission(director, "sales.create"), false);
  assert.equal(hasPermission(director, "cashbook.create"), false);
  assert.equal(hasPermission(director, "hr.manage"), false);
  assert.equal(hasPermission(director, "production.manage"), false);

  // Department manager audit scopes are isolated strictly to their own department
  assert.equal(getDepartmentAuditScope(admin), null);
  assert.equal(getDepartmentAuditScope(director), null);
  const salesMgrScope = getDepartmentAuditScope({ role: "sales_manager" });
  assert.ok(salesMgrScope?.includes("crm_pipeline"));
  assert.ok(!salesMgrScope?.includes("cashbook"));
  const finMgrScope = getDepartmentAuditScope({ role: "chief_accountant" });
  assert.ok(finMgrScope?.includes("cashbook"));
  assert.ok(!finMgrScope?.includes("crm_pipeline"));
  assert.deepEqual(getDepartmentAuditScope({ role: "sales_staff" }), []);
});

test("RBAC - Strict cross-department isolation prevents reading other departments", () => {
  const sale = { role: "sales_staff" };
  const warehouse = { role: "warehouse_staff" };
  const accountant = { role: "accountant" };
  const hr = { role: "hr_staff" };
  const production = { role: "production_staff" };

  // Sales cannot read finance, warehouse, production, HR, audit
  assert.equal(hasPermission(sale, "finance.view"), false);
  assert.equal(hasPermission(sale, "warehouse.view"), false);
  assert.equal(hasPermission(sale, "production.view"), false);
  assert.equal(hasPermission(sale, "hr.view"), false);
  assert.equal(hasPermission(sale, "audit.view"), false);

  // Warehouse cannot read sales, finance, HR, payroll
  assert.equal(hasPermission(warehouse, "sales.view"), false);
  assert.equal(hasPermission(warehouse, "finance.view"), false);
  assert.equal(hasPermission(warehouse, "hr.view"), false);
  assert.equal(hasPermission(warehouse, "payroll.view"), false);

  // Accountant cannot read/write sales, warehouse, production, HR manage
  assert.equal(hasPermission(accountant, "sales.create"), false);
  assert.equal(hasPermission(accountant, "warehouse.view"), false);
  assert.equal(hasPermission(accountant, "production.view"), false);
  assert.equal(hasPermission(accountant, "hr.manage"), false);

  // HR cannot read sales, warehouse, production, finance
  assert.equal(hasPermission(hr, "sales.view"), false);
  assert.equal(hasPermission(hr, "warehouse.view"), false);
  assert.equal(hasPermission(hr, "production.view"), false);
  assert.equal(hasPermission(hr, "finance.view"), false);

  // Production cannot read sales, finance, HR, payroll
  assert.equal(hasPermission(production, "sales.view"), false);
  assert.equal(hasPermission(production, "finance.view"), false);
  assert.equal(hasPermission(production, "hr.view"), false);
  assert.equal(hasPermission(production, "payroll.view"), false);
});
