"use client";

import * as React from "react";
import Link from "next/link";
import {
  IconDashboard,
  IconPackage,
  IconPackages,
  IconListDetails,
  IconUsers,
  IconBriefcase,
  IconCalendar,
  IconWood,
  IconBlocks,
  IconAdjustments,
  IconClipboardList,
  IconReportMoney,
  IconReceipt2,
  IconUsersGroup,
  IconShoppingCart,
  IconBarcode,
  IconFileSpreadsheet,
  IconTrendingUp,
  IconBrandShopee,
  IconScale,
  IconTruck,
  IconFileCheck,
  IconArrowBackUp,
  IconScan,
  IconReportAnalytics,
  IconFileInvoice,
  IconRobot,
  IconChartBar,
  IconFileText,
  IconDiscount2,
  IconSettings,
} from "@tabler/icons-react";

import { NavMain, type NavGroup, type NavItem } from "@/components/nav-main";
import { NavUser } from "@/components/nav-user";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import { useMyProfile } from "@/hooks/use-account";
import {
  isSystemAdmin,
  isDirectorRole,
  hasPermission,
  canAccessApprovalsHub,
} from "@/lib/permissions";

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { data: profile } = useMyProfile();

  const isAdmin = isSystemAdmin(profile);
  const isDirector = isDirectorRole(profile);
  const canSeeApprovals = canAccessApprovalsHub(profile);

  // Phân quyền cách ly chặt chẽ theo từng phòng ban:
  // - Admin: thấy toàn bộ kể cả Cấu hình & Tự động hóa.
  // - Giám đốc (director): giám sát toàn bộ các phòng ban + Nhật ký hệ thống (chỉ xem).
  // - Mỗi phòng ban chỉ thấy đúng phân hệ của mình + mục cá nhân ESS (Chấm công, Đơn từ).
  const canSeeSales = isAdmin || isDirector || hasPermission(profile, ["sales.view", "sales.create", "sales.approve"]);
  const canSeeWarehouse = isAdmin || isDirector || hasPermission(profile, ["warehouse.view", "stock_adjustment.create", "warehouse.approve", "purchase.manage"]);
  const canSeeProduction = isAdmin || isDirector || hasPermission(profile, ["production.view", "production.update_stage", "production.manage", "bom.manage"]);
  const canSeeFinance = isAdmin || isDirector || hasPermission(profile, ["finance.view", "cashbook.create", "cashbook.close_period", "finance.manage"]);
  const canSeeHR = isAdmin || isDirector || hasPermission(profile, ["hr.view", "hr.manage", "attendance.manage"]);
  const canSeePayroll = isAdmin || isDirector || hasPermission(profile, ["payroll.view", "payroll.manage", "finance.view"]);
  const canSeePartners = canSeeSales || canSeeFinance || hasPermission(profile, ["partners.manage", "purchase.manage"]);
  const canSeePlanning = canSeeSales || canSeeWarehouse || canSeeProduction;
  const canSeeAuditLog = isAdmin || isDirector || hasPermission(profile, "audit.view");
  const canSeeBulkImport = isAdmin || hasPermission(profile, ["warehouse.approve", "purchase.manage", "sales.approve", "hr.manage"]);

  const navGroups: NavGroup[] = React.useMemo(() => {
    const overviewItems: NavItem[] = [
      {
        title: "Bảng Điều Khiển",
        url: "/dashboard",
        icon: IconDashboard,
        badge: isDirector ? "Giám sát" : undefined,
      },
      ...(canSeeApprovals
        ? [
            {
              title: "Trình Ký & Duyệt Việc",
              url: "/approvals",
              icon: IconFileCheck,
              badge: isDirector ? "Duyệt" : "Hub",
            },
          ]
        : []),
      ...(canSeePlanning
        ? [
            {
              title: "Demand Planning",
              icon: IconTrendingUp,
              items: [
                { title: "Dự báo nhu cầu", url: "/planning?tab=forecast" },
                { title: "Kế hoạch MRP", url: "/planning?tab=mrp" },
                { title: "Phân tích ABC", url: "/planning?tab=abc" },
                { title: "Cảnh báo tồn kho", url: "/planning?tab=alerts" },
                ...(canSeeSales ? [{ title: "Định giá sàn TMĐT", url: "/planning?tab=ecommerce" }] : []),
              ],
            },
          ]
        : []),
    ];

    const salesItems: NavItem[] = [
      ...(canSeeSales
        ? [
            { title: "Quầy Thu Ngân POS", url: "/pos", icon: IconShoppingCart },
            { title: "Phễu Cơ Hội (CRM)", url: "/crm-pipeline", icon: IconBriefcase },
            { title: "Báo Giá B2B", url: "/quotations", icon: IconFileInvoice },
            { title: "Đơn Bán Hàng", url: "/sales", icon: IconListDetails },
            { title: "Khuyến Mãi & Loyalty", url: "/promotions", icon: IconDiscount2 },
            { title: "Đồng Bộ Sàn TMĐT", url: "/ecommerce-sync", icon: IconBrandShopee },
          ]
        : []),
      ...(canSeeSales || canSeeFinance
        ? [{ title: "Hợp Đồng & Bảo Hành", url: "/contracts", icon: IconFileText }]
        : []),
      ...(canSeeSales || canSeeWarehouse
        ? [
            { title: "Đổi & Trả Hàng (RMA)", url: "/returns", icon: IconArrowBackUp },
            { title: "Vận Chuyển & Giao Hàng", url: "/shipping", icon: IconTruck },
            { title: "In Mã Vạch Tem", url: "/barcode", icon: IconBarcode },
          ]
        : []),
      ...(canSeePartners
        ? [{ title: "Khách Hàng & NCC", url: "/partners", icon: IconUsersGroup }]
        : []),
    ];

    const warehouseProdItems: NavItem[] = [
      ...(canSeeProduction
        ? [
            {
              title: "Thành Phẩm & Sản Xuất",
              icon: IconPackage,
              items: [
                { title: "Danh mục sản phẩm & BOM", url: "/product/catalog" },
                { title: "Lệnh sản xuất & Kanban", url: "/product/orders" },
              ],
            },
          ]
        : []),
      ...(canSeeWarehouse || canSeeProduction
        ? [
            {
              title: "Nguyên Vật Liệu",
              icon: IconWood,
              items: [
                { title: "Danh mục vật tư", url: "/material/catalog" },
                ...(canSeeWarehouse ? [{ title: "Đơn nhập mua hàng", url: "/material/orders" }] : []),
              ],
            },
          ]
        : []),
      ...(canSeeWarehouse
        ? [
            { title: "Tồn Kho Tổng Hợp", url: "/warehouse", icon: IconPackages },
            { title: "Đa Kho & Chuyển Kho", url: "/warehouses", icon: IconTruck },
            { title: "Mua Hàng PR / RFQ", url: "/procurement", icon: IconScale },
            { title: "Kiểm Kê Điều Chỉnh", url: "/stock-adjustments", icon: IconAdjustments },
          ]
        : []),
      ...(canSeeWarehouse || canSeeProduction
        ? [{ title: "Truy Xuất Lô Hàng", url: "/traceability", icon: IconScan }]
        : []),
      ...(canSeeWarehouse || canSeeFinance
        ? [{ title: "Thẻ Kho & Xuất Nhập Tồn", url: "/stock-ledger", icon: IconReportAnalytics }]
        : []),
    ];

    const financeHrItems: NavItem[] = [
      ...(canSeeFinance
        ? [
            { title: "Báo Cáo Tài Chính (P&L)", url: "/financial-reports", icon: IconChartBar },
            { title: "Sổ Cái Kế Toán (TT99)", url: "/ledger", icon: IconListDetails },
            { title: "Hóa Đơn Điện Tử", url: "/e-invoices", icon: IconFileInvoice },
            { title: "Thuế VAT · TSCĐ · Ngân Sách", url: "/fixed-assets", icon: IconReportAnalytics },
            { title: "Sổ Quỹ & Công Nợ", url: "/cashbook", icon: IconReceipt2 },
          ]
        : []),
      ...(canSeePayroll
        ? [{ title: "Bảng Lương", url: "/payroll", icon: IconReportMoney }]
        : []),
      // Chấm công & Đơn từ ESS cá nhân — mọi nhân viên đều sử dụng cho bản thân
      { title: "Chấm Công", url: "/check-in", icon: IconCalendar },
      { title: "Đơn Từ Nhân Sự (ESS)", url: "/hr-requests", icon: IconFileCheck },
      ...(canSeeHR
        ? [{ title: "Hồ Sơ Nhân Sự", url: "/staff", icon: IconUsers }]
        : []),
      ...(isAdmin || isDirector || hasPermission(profile, "hr.manage")
        ? [{ title: "Phòng Ban & Chức Vụ", url: "/department", icon: IconBriefcase }]
        : []),
    ];

    const systemItems: NavItem[] = [
      ...(canSeeBulkImport
        ? [{ title: "Nhập Dữ Liệu Excel", url: "/import", icon: IconFileSpreadsheet }]
        : []),
      ...(canSeeAuditLog
        ? [
            {
              title: isAdmin || isDirector ? "Nhật Ký Hệ Thống" : "Nhật Ký Phòng Ban",
              url: "/audit-log",
              icon: IconClipboardList,
            },
          ]
        : []),
      ...(isAdmin
        ? [
            { title: "Tự Động Hóa & Bot", url: "/automation", icon: IconRobot, badge: "Admin" },
            { title: "Cấu Hình Hệ Thống", url: "/settings", icon: IconSettings, badge: "Admin" },
          ]
        : []),
    ];

    return [
      { label: "Tổng Quan & Giám Sát", items: overviewItems },
      { label: "Kinh Doanh & Bán Hàng", items: salesItems },
      { label: "Kho & Sản Xuất", items: warehouseProdItems },
      { label: "Tài Chính & Nhân Sự", items: financeHrItems },
      { label: "Hệ Thống & Tiện Ích", items: systemItems },
    ].filter((g) => g.items.length > 0);
  }, [
    isAdmin,
    isDirector,
    canSeeApprovals,
    canSeePlanning,
    canSeeSales,
    canSeeWarehouse,
    canSeeProduction,
    canSeeFinance,
    canSeeHR,
    canSeePayroll,
    canSeePartners,
    canSeeAuditLog,
    canSeeBulkImport,
    profile,
  ]);

  const data = {
    user: {
      name: profile?.ho_ten || "...",
      chuc_vu: profile?.chuc_vu?.ten || "...",
      phong_ban: profile?.phong_ban?.ten || "...",
      avatar: (profile as { avatar?: string } | undefined)?.avatar || "",
    },
    navGroups,
  };

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader className="border-b border-sidebar-border/60 pb-2.5 pt-2 px-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              size="lg"
              className="h-11 hover:bg-sidebar-accent/60 transition-colors rounded-lg px-2"
            >
              <Link href="/dashboard" className="flex items-center gap-2.5">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
                  <IconBlocks className="size-5" />
                </div>
                <div className="flex flex-col min-w-0 text-left">
                  <span className="text-sm font-bold tracking-tight text-foreground truncate leading-tight">
                    Quản Lý Doanh Nghiệp
                  </span>
                  <span className="text-[10px] text-muted-foreground font-medium truncate leading-none mt-0.5">
                    {isDirector ? "Giám sát & Phê duyệt" : "Hệ thống Quản trị SME"}
                  </span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <React.Suspense fallback={null}>
          <NavMain groups={data.navGroups} />
        </React.Suspense>
      </SidebarContent>

      <SidebarFooter>
        <NavUser user={data.user} />
      </SidebarFooter>
    </Sidebar>
  );
}
