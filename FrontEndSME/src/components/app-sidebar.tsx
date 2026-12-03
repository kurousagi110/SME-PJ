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
  IconSearch,
  IconX,
} from "@tabler/icons-react";

import { NavMain, type NavGroup, type NavItem } from "@/components/nav-main";
import { NavUser } from "@/components/nav-user";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import { useMyProfile } from "@/hooks/use-account";
import {
  canAccessNavScope,
  getPinnedRoutes,
  savePinnedRoutes,
} from "@/lib/navigation";

/**
 * Chuẩn hóa chuỗi tiếng Việt không dấu để lọc menu nhanh và chính xác.
 */
function normalizeVietnamese(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { data: profile } = useMyProfile();
  const [filterQuery, setFilterQuery] = React.useState("");
  const [pinnedUrls, setPinnedUrls] = React.useState<string[]>([]);

  React.useEffect(() => {
    setPinnedUrls(getPinnedRoutes());
  }, []);

  const handleTogglePin = React.useCallback((url: string) => {
    setPinnedUrls((prev) => {
      const exists = prev.includes(url);
      const next = exists ? prev.filter((item) => item !== url) : [url, ...prev].slice(0, 6);
      savePinnedRoutes(next);
      return next;
    });
  }, []);

  const profileRecord = profile as Record<string, unknown> | undefined;
  const canSeeApprovals = canAccessNavScope(profileRecord, "approvals");
  const canSeeSalesMenu = canAccessNavScope(profileRecord, "sales");
  const canSeeFinancialMenu = canAccessNavScope(profileRecord, "finance");
  const isDirector = canAccessNavScope(profileRecord, "director");

  // Nhóm các tính năng khoa học theo luồng nghiệp vụ thực tế (đã loại bỏ badge "Mới" gây nhiễu)
  const baseNavGroups: NavGroup[] = React.useMemo(() => {
    const overviewItems: NavItem[] = [
      {
        title: "Bảng Điều Khiển",
        url: "/dashboard",
        icon: IconDashboard,
      },
      ...(canSeeApprovals
        ? [
            {
              title: "Trình Ký & Duyệt Việc",
              url: "/approvals",
              icon: IconFileCheck,
              badge: "Hub",
            },
          ]
        : []),
      {
        title: "Demand Planning",
        icon: IconTrendingUp,
        items: [
          { title: "Dự báo nhu cầu", url: "/planning?tab=forecast" },
          { title: "Kế hoạch MRP", url: "/planning?tab=mrp" },
          { title: "Phân tích ABC", url: "/planning?tab=abc" },
          { title: "Cảnh báo tồn kho", url: "/planning?tab=alerts" },
          { title: "Định giá sàn TMĐT", url: "/planning?tab=ecommerce" },
        ],
      },
    ];

    const salesItems: NavItem[] = [
      ...(canSeeSalesMenu
        ? [
            { title: "Quầy Thu Ngân POS", url: "/pos", icon: IconShoppingCart },
            { title: "Phễu Cơ Hội (CRM)", url: "/crm-pipeline", icon: IconBriefcase },
            { title: "Báo Giá B2B", url: "/quotations", icon: IconFileInvoice },
            { title: "Đơn Bán Hàng", url: "/sales", icon: IconListDetails },
            { title: "Khuyến Mãi & Loyalty", url: "/promotions", icon: IconDiscount2 },
            { title: "Hợp Đồng & Bảo Hành", url: "/contracts", icon: IconFileText },
            { title: "Đổi & Trả Hàng (RMA)", url: "/returns", icon: IconArrowBackUp },
          ]
        : []),
      { title: "Vận Chuyển & Giao Hàng", url: "/shipping", icon: IconTruck },
      { title: "Đồng Bộ Sàn TMĐT", url: "/ecommerce-sync", icon: IconBrandShopee },
      { title: "Khách Hàng & NCC", url: "/partners", icon: IconUsersGroup },
      { title: "In Mã Vạch Tem", url: "/barcode", icon: IconBarcode },
    ];

    const warehouseItems: NavItem[] = [
      {
        title: "Thành Phẩm",
        icon: IconPackage,
        items: [
          { title: "Danh mục sản phẩm", url: "/product/catalog" },
          { title: "Lệnh sản xuất", url: "/product/orders" },
        ],
      },
      {
        title: "Nguyên Vật Liệu",
        icon: IconWood,
        items: [
          { title: "Danh mục vật tư", url: "/material/catalog" },
          { title: "Đơn nhập mua hàng", url: "/material/orders" },
        ],
      },
      { title: "Tồn Kho Tổng Hợp", url: "/warehouse", icon: IconPackages },
      { title: "Đa Kho & Chuyển Kho", url: "/warehouses", icon: IconTruck },
      { title: "Mua Hàng PR / RFQ", url: "/procurement", icon: IconScale },
      { title: "Kiểm Kê Điều Chỉnh", url: "/stock-adjustments", icon: IconAdjustments },
      { title: "Truy Xuất Lô Hàng", url: "/traceability", icon: IconScan },
      { title: "Thẻ Kho & Xuất Nhập Tồn", url: "/stock-ledger", icon: IconReportAnalytics },
    ];

    const financeHrItems: NavItem[] = [
      ...(canSeeFinancialMenu
        ? [
            { title: "Báo Cáo Tài Chính (P&L)", url: "/financial-reports", icon: IconChartBar },
            { title: "Thuế VAT · TSCĐ · Ngân Sách", url: "/fixed-assets", icon: IconReportAnalytics },
          ]
        : []),
      { title: "Sổ Quỹ & Công Nợ", url: "/cashbook", icon: IconReceipt2 },
      { title: "Bảng Lương", url: "/payroll", icon: IconReportMoney },
      { title: "Chấm Công", url: "/check-in", icon: IconCalendar },
      { title: "Đơn Từ Nhân Sự (ESS)", url: "/hr-requests", icon: IconFileCheck },
      { title: "Hồ Sơ Nhân Sự", url: "/staff", icon: IconUsers },
      ...(isDirector
        ? [{ title: "Phòng Ban & Chức Vụ", url: "/department", icon: IconBriefcase }]
        : []),
    ];

    const systemItems: NavItem[] = [
      { title: "Nhập Dữ Liệu Excel", url: "/import", icon: IconFileSpreadsheet },
      ...(isDirector
        ? [
            { title: "Nhật Ký Hệ Thống", url: "/audit-log", icon: IconClipboardList },
            { title: "Tự Động Hóa & Bot", url: "/automation", icon: IconRobot },
            { title: "Cấu Hình Hệ Thống", url: "/settings", icon: IconSettings, badge: "Admin" },
          ]
        : []),
    ];

    return [
      { label: "Tổng Quan & Kế Hoạch", items: overviewItems },
      { label: "Kinh Doanh & Bán Hàng", items: salesItems },
      { label: "Kho & Sản Xuất", items: warehouseItems },
      { label: "Tài Chính & Nhân Sự", items: financeHrItems },
      { label: "Hệ Thống & Tiện Ích", items: systemItems },
    ];
  }, [canSeeApprovals, canSeeSalesMenu, canSeeFinancialMenu, isDirector]);

  // Xây dựng nhóm Ghim yêu thích + áp dụng bộ lọc nhanh nếu có từ khóa
  const displayGroups: NavGroup[] = React.useMemo(() => {
    const normalizedQuery = normalizeVietnamese(filterQuery);

    if (normalizedQuery) {
      return baseNavGroups
        .map((group) => {
          const matchedItems = group.items
            .map((item) => {
              const titleMatches = normalizeVietnamese(item.title).includes(normalizedQuery);
              if (item.items?.length) {
                if (titleMatches) return item;
                const matchedSubs = item.items.filter((sub) =>
                  normalizeVietnamese(sub.title).includes(normalizedQuery)
                );
                if (matchedSubs.length > 0) {
                  return { ...item, items: matchedSubs };
                }
                return null;
              }
              return titleMatches ? item : null;
            })
            .filter((item): item is NavItem => item !== null);

          return { ...group, items: matchedItems };
        })
        .filter((group) => group.items.length > 0);
    }

    if (pinnedUrls.length === 0) return baseNavGroups;

    const allLeafItems = new Map<string, NavItem>();
    for (const group of baseNavGroups) {
      for (const item of group.items) {
        if (item.url) {
          allLeafItems.set(item.url, item);
        }
      }
    }

    const pinnedItems = pinnedUrls
      .map((url) => allLeafItems.get(url))
      .filter((item): item is NavItem => Boolean(item));

    if (pinnedItems.length === 0) return baseNavGroups;

    return [
      { label: "Đã Ghim (Yêu Thích)", items: pinnedItems },
      ...baseNavGroups,
    ];
  }, [baseNavGroups, filterQuery, pinnedUrls]);

  const user = {
    name: profile?.ho_ten || "...",
    chuc_vu: profile?.chuc_vu?.ten || "...",
    phong_ban: profile?.phong_ban?.ten || "...",
    avatar: (profile as { avatar?: string } | undefined)?.avatar || "",
  };

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader className="border-b border-sidebar-border/60 pb-2.5 pt-2 px-2.5 gap-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              size="lg"
              tooltip="Quản Lý Doanh Nghiệp — SME ERP"
              className="h-11 hover:bg-sidebar-accent/60 transition-colors rounded-lg px-2"
            >
              <Link href="/dashboard" className="flex items-center gap-2.5">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary border border-primary/20">
                  <IconBlocks className="size-5" />
                </div>
                <div className="flex flex-col min-w-0 text-left group-data-[collapsible=icon]:hidden">
                  <span className="text-sm font-bold tracking-tight text-foreground truncate leading-tight">
                    Quản Lý Doanh Nghiệp
                  </span>
                  <span className="text-[10px] text-muted-foreground font-medium truncate leading-none mt-0.5">
                    Hệ thống Quản trị SME
                  </span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        {/* Ô lọc nhanh menu (tự ẩn khi thu gọn thành Icon Rail) */}
        <div className="relative px-0.5 group-data-[collapsible=icon]:hidden">
          <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground/70" />
          <SidebarInput
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Lọc nhanh phân hệ..."
            aria-label="Lọc nhanh phân hệ"
            className="h-8 pl-8 pr-7 text-xs bg-background/80 border-sidebar-border/80 focus-visible:ring-1"
          />
          {filterQuery && (
            <button
              type="button"
              onClick={() => setFilterQuery("")}
              aria-label="Xóa bộ lọc menu"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <IconX className="size-3.5" />
            </button>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent>
        {displayGroups.length > 0 ? (
          <React.Suspense fallback={null}>
            <NavMain
              groups={displayGroups}
              pinnedUrls={pinnedUrls}
              onTogglePin={handleTogglePin}
              defaultExpandAll={Boolean(filterQuery.trim())}
            />
          </React.Suspense>
        ) : (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
            Không tìm thấy phân hệ phù hợp với &ldquo;{filterQuery}&rdquo;.
          </div>
        )}
      </SidebarContent>

      <SidebarFooter>
        <NavUser user={user} />
      </SidebarFooter>
    </Sidebar>
  );
}
