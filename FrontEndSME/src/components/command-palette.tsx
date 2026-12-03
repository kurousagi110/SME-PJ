"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  IconDashboard,
  IconPackage,
  IconPackages,
  IconListDetails,
  IconUsers,
  IconBriefcase,
  IconCalendar,
  IconWood,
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
  IconPlus,
  IconTruck,
  IconFileText,
  IconFileCheck,
  IconFileInvoice,
  IconArrowBackUp,
  IconScan,
  IconReportAnalytics,
  IconRobot,
  IconLoader2,
  IconSearch,
  IconDiscount2,
  IconSettings,
  IconScale,
  IconHistory,
} from "@tabler/icons-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { omniSearchAction, type OmniSearchItem } from "@/app/actions/search";
import { useMyProfile } from "@/hooks/use-account";
import {
  canAccessNavScope,
  getRecentRoutes,
  type NavAccessScope,
  type RecentRouteEntry,
} from "@/lib/navigation";

interface CommandPaletteProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

interface CommandEntry {
  label: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClassName?: string;
  accessScope: NavAccessScope;
  shortcut?: string;
}

interface CommandSection {
  heading: string;
  items: CommandEntry[];
}

const CATEGORY_BADGE_STYLE: Record<OmniSearchItem["category"], string> = {
  order: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
  product: "bg-blue-500/10 text-blue-600 border-blue-500/20",
  material: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  partner: "bg-indigo-500/10 text-indigo-600 border-indigo-500/20",
  contract: "bg-teal-500/10 text-teal-600 border-teal-500/20",
  batch: "bg-purple-500/10 text-purple-600 border-purple-500/20",
};

const QUICK_ACTIONS: CommandEntry[] = [
  {
    label: "Mở quầy thu ngân POS bán hàng",
    url: "/pos",
    icon: IconShoppingCart,
    iconClassName: "text-emerald-600",
    accessScope: "sales",
    shortcut: "G P",
  },
  {
    label: "Trung tâm Trình ký & Phê duyệt (Approval Hub)",
    url: "/approvals",
    icon: IconFileCheck,
    iconClassName: "text-indigo-600",
    accessScope: "approvals",
    shortcut: "G A",
  },
  {
    label: "Tạo đơn bán hàng mới",
    url: "/sales",
    icon: IconPlus,
    iconClassName: "text-emerald-600",
    accessScope: "sales",
    shortcut: "G S",
  },
  {
    label: "Lập Báo giá B2B (Quote-to-Order)",
    url: "/quotations",
    icon: IconFileInvoice,
    iconClassName: "text-blue-600",
    accessScope: "sales",
  },
  {
    label: "Định giá khấu hao sàn TMĐT (Shopee / TikTok Shop)",
    url: "/planning?tab=ecommerce",
    icon: IconBrandShopee,
    iconClassName: "text-orange-600",
    accessScope: "all",
  },
  {
    label: "Lập Phiếu Thu / Phiếu Chi Sổ Quỹ",
    url: "/cashbook",
    icon: IconReceipt2,
    iconClassName: "text-emerald-600",
    accessScope: "all",
  },
  {
    label: "In tem mã vạch sản phẩm (Barcode Code128)",
    url: "/barcode",
    icon: IconBarcode,
    iconClassName: "text-sky-600",
    accessScope: "all",
  },
  {
    label: "Ghi nhận chấm công hôm nay",
    url: "/check-in",
    icon: IconCalendar,
    iconClassName: "text-blue-600",
    accessScope: "all",
  },
  {
    label: "Tạo phiếu kiểm kê điều chỉnh kho",
    url: "/stock-adjustments",
    icon: IconAdjustments,
    iconClassName: "text-amber-600",
    accessScope: "all",
  },
];

const MODULE_SECTIONS: CommandSection[] = [
  {
    heading: "Tổng quan & Kế hoạch",
    items: [
      {
        label: "Bảng điều khiển Thống kê & So sánh YoY",
        url: "/dashboard",
        icon: IconDashboard,
        iconClassName: "text-primary",
        accessScope: "all",
        shortcut: "G D",
      },
      {
        label: "Hộp thư Trình ký & Duyệt việc",
        url: "/approvals",
        icon: IconFileCheck,
        iconClassName: "text-indigo-600",
        accessScope: "approvals",
      },
      {
        label: "Demand Planning (Dự báo nhu cầu, MRP, ABC)",
        url: "/planning?tab=forecast",
        icon: IconTrendingUp,
        iconClassName: "text-indigo-600",
        accessScope: "all",
      },
    ],
  },
  {
    heading: "Kinh doanh & Bán hàng",
    items: [
      {
        label: "Quầy Bán Hàng Thu Ngân (POS & Ca Thu Ngân)",
        url: "/pos",
        icon: IconShoppingCart,
        iconClassName: "text-emerald-600",
        accessScope: "sales",
      },
      {
        label: "Phễu Cơ Hội Bán Hàng (CRM Sales Pipeline)",
        url: "/crm-pipeline",
        icon: IconBriefcase,
        iconClassName: "text-indigo-600",
        accessScope: "sales",
      },
      {
        label: "Khuyến Mãi Động & Tích Điểm Loyalty",
        url: "/promotions",
        icon: IconDiscount2,
        iconClassName: "text-pink-600",
        accessScope: "sales",
      },
      {
        label: "Đồng Bộ Sàn TMĐT (Shopee / TikTok / Lazada)",
        url: "/ecommerce-sync",
        icon: IconBrandShopee,
        iconClassName: "text-orange-600",
        accessScope: "all",
      },
      {
        label: "Báo Giá B2B",
        url: "/quotations",
        icon: IconFileInvoice,
        iconClassName: "text-blue-600",
        accessScope: "sales",
      },
      {
        label: "Quản lý Đơn Bán Hàng & In Hóa Đơn",
        url: "/sales",
        icon: IconListDetails,
        accessScope: "sales",
      },
      {
        label: "Quản lý Hợp Đồng B2B & Bảo Hành Sản Phẩm",
        url: "/contracts",
        icon: IconFileText,
        iconClassName: "text-teal-600",
        accessScope: "sales",
      },
      {
        label: "Đổi & Trả Hàng (RMA / QC)",
        url: "/returns",
        icon: IconArrowBackUp,
        iconClassName: "text-rose-600",
        accessScope: "sales",
      },
      {
        label: "Vận Chuyển & Giao Hàng (In Tem Vận Đơn A6)",
        url: "/shipping",
        icon: IconTruck,
        iconClassName: "text-orange-600",
        accessScope: "all",
      },
      {
        label: "Quản lý Khách Hàng & NCC (Mini CRM)",
        url: "/partners",
        icon: IconUsersGroup,
        iconClassName: "text-blue-600",
        accessScope: "all",
      },
      {
        label: "In Tem Mã Vạch (Barcode Generator)",
        url: "/barcode",
        icon: IconBarcode,
        iconClassName: "text-sky-600",
        accessScope: "all",
      },
    ],
  },
  {
    heading: "Kho hàng & Sản xuất",
    items: [
      {
        label: "Kho Hàng Tổng Hợp & Cảnh Báo An Toàn",
        url: "/warehouse",
        icon: IconPackages,
        iconClassName: "text-amber-600",
        accessScope: "all",
        shortcut: "G W",
      },
      {
        label: "Đa Kho, Vị Trí Kệ (Bin) & Điều Chuyển Nội Bộ",
        url: "/warehouses",
        icon: IconTruck,
        iconClassName: "text-blue-600",
        accessScope: "all",
      },
      {
        label: "Mua Hàng Nâng Cao (PR → RFQ → Vendor Scorecard)",
        url: "/procurement",
        icon: IconScale,
        iconClassName: "text-teal-600",
        accessScope: "all",
      },
      {
        label: "Danh mục Sản phẩm & Định mức BOM",
        url: "/product/catalog",
        icon: IconPackage,
        accessScope: "all",
      },
      {
        label: "Lệnh sản xuất thành phẩm & Kanban Xưởng",
        url: "/product/orders",
        icon: IconPackage,
        iconClassName: "text-purple-600",
        accessScope: "all",
      },
      {
        label: "Danh mục Nguyên vật liệu",
        url: "/material/catalog",
        icon: IconWood,
        iconClassName: "text-amber-700",
        accessScope: "all",
      },
      {
        label: "Đơn nhập mua nguyên vật liệu",
        url: "/material/orders",
        icon: IconWood,
        iconClassName: "text-amber-700",
        accessScope: "all",
      },
      {
        label: "Kiểm kê & Điều chỉnh kho",
        url: "/stock-adjustments",
        icon: IconAdjustments,
        iconClassName: "text-amber-600",
        accessScope: "all",
      },
      {
        label: "Truy Xuất Lô Hàng (FEFO)",
        url: "/traceability",
        icon: IconScan,
        iconClassName: "text-purple-600",
        accessScope: "all",
      },
      {
        label: "Thẻ Kho & Báo cáo Xuất - Nhập - Tồn",
        url: "/stock-ledger",
        icon: IconReportAnalytics,
        iconClassName: "text-teal-600",
        accessScope: "all",
      },
    ],
  },
  {
    heading: "Tài chính & Nhân sự",
    items: [
      {
        label: "Báo Cáo Tài Chính & Lãi - Lỗ (P&L, COGS, Tuổi Nợ)",
        url: "/financial-reports",
        icon: IconReportMoney,
        iconClassName: "text-emerald-600",
        accessScope: "finance",
      },
      {
        label: "Thuế GTGT (VAT) · Tài Sản Cố Định · Ngân Sách",
        url: "/fixed-assets",
        icon: IconReportAnalytics,
        iconClassName: "text-blue-600",
        accessScope: "finance",
      },
      {
        label: "Sổ Quỹ Dòng Tiền & Quản Lý Công Nợ",
        url: "/cashbook",
        icon: IconReceipt2,
        iconClassName: "text-emerald-600",
        accessScope: "all",
      },
      {
        label: "Bảng Lương Nhân Viên (Payroll)",
        url: "/payroll",
        icon: IconReportMoney,
        iconClassName: "text-purple-600",
        accessScope: "all",
      },
      {
        label: "Bảng Chấm Công Hàng Ngày",
        url: "/check-in",
        icon: IconCalendar,
        iconClassName: "text-blue-600",
        accessScope: "all",
      },
      {
        label: "Cổng Nhân Sự ESS (Nghỉ phép / OT / QR-GPS)",
        url: "/hr-requests",
        icon: IconFileCheck,
        iconClassName: "text-emerald-600",
        accessScope: "all",
      },
      {
        label: "Danh Sách Nhân Sự & Tài Khoản",
        url: "/staff",
        icon: IconUsers,
        accessScope: "all",
      },
      {
        label: "Cơ Cấu Phòng Ban & Chức Vụ",
        url: "/department",
        icon: IconBriefcase,
        iconClassName: "text-zinc-600",
        accessScope: "director",
      },
    ],
  },
  {
    heading: "Hệ thống & Tiện ích",
    items: [
      {
        label: "Nhập Dữ Liệu Excel Hàng Loạt (Bulk Import)",
        url: "/import",
        icon: IconFileSpreadsheet,
        iconClassName: "text-emerald-600",
        accessScope: "all",
      },
      {
        label: "Nhật Ký Hệ Thống (Audit Log)",
        url: "/audit-log",
        icon: IconClipboardList,
        iconClassName: "text-rose-600",
        accessScope: "director",
      },
      {
        label: "Tự Động Hóa Đa Kênh & Bot (Telegram / Zalo)",
        url: "/automation",
        icon: IconRobot,
        iconClassName: "text-indigo-600",
        accessScope: "director",
      },
      {
        label: "Cấu Hình Doanh Nghiệp, VietQR & Cổng Tích Hợp",
        url: "/settings",
        icon: IconSettings,
        iconClassName: "text-slate-600",
        accessScope: "director",
      },
    ],
  },
];

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    (target instanceof HTMLElement && target.isContentEditable) ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

export function CommandPalette({
  open: controlledOpen,
  onOpenChange: setControlledOpen,
}: CommandPaletteProps = {}) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [liveResults, setLiveResults] = React.useState<OmniSearchItem[]>([]);
  const [recentRoutes, setRecentRoutes] = React.useState<RecentRouteEntry[]>([]);
  const [searching, setSearching] = React.useState(false);
  const router = useRouter();
  const { data: profile } = useMyProfile();

  const profileRecord = profile as Record<string, unknown> | undefined;

  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = React.useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      const nextValue = typeof value === "function" ? value(open) : value;
      if (setControlledOpen) {
        setControlledOpen(nextValue);
      } else {
        setInternalOpen(nextValue);
      }
      if (!nextValue) {
        setSearchQuery("");
        setLiveResults([]);
      }
    },
    [open, setControlledOpen]
  );

  // Tải lịch sử truy cập gần đây mỗi khi mở Command Palette
  React.useEffect(() => {
    if (open) {
      setRecentRoutes(getRecentRoutes());
    }
  }, [open]);

  // Phím tắt toàn cục: Ctrl/Cmd + K, "/", và tổ hợp điều hướng nhanh G + [D/P/S/W/A]
  React.useEffect(() => {
    let awaitingGoKey = false;
    let goTimeout: ReturnType<typeof setTimeout> | null = null;

    const resetGoSequence = () => {
      awaitingGoKey = false;
      if (goTimeout) {
        clearTimeout(goTimeout);
        goTimeout = null;
      }
    };

    const down = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if ((e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) || e.key === "/") {
        e.preventDefault();
        resetGoSequence();
        setOpen((prev) => !prev);
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey || open) return;

      const key = e.key.toLowerCase();
      if (awaitingGoKey) {
        resetGoSequence();
        if (key === "d") router.push("/dashboard");
        else if (key === "p" && canAccessNavScope(profileRecord, "sales")) router.push("/pos");
        else if (key === "s" && canAccessNavScope(profileRecord, "sales")) router.push("/sales");
        else if (key === "w") router.push("/warehouse");
        else if (key === "a" && canAccessNavScope(profileRecord, "approvals"))
          router.push("/approvals");
        return;
      }

      if (key === "g") {
        awaitingGoKey = true;
        goTimeout = setTimeout(resetGoSequence, 1000);
      }
    };

    document.addEventListener("keydown", down);
    return () => {
      resetGoSequence();
      document.removeEventListener("keydown", down);
    };
  }, [open, profileRecord, router, setOpen]);

  // Debounced Omni-Search across DB entities
  React.useEffect(() => {
    const q = searchQuery.trim();
    if (!open || q.length < 2) {
      setLiveResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await omniSearchAction(q);
        if (!cancelled) {
          setLiveResults(res.data || []);
        }
      } catch {
        if (!cancelled) {
          setLiveResults([]);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, open]);

  const runCommand = React.useCallback(
    (command: () => unknown) => {
      setOpen(false);
      command();
    },
    [setOpen]
  );

  const visibleQuickActions = React.useMemo(
    () => QUICK_ACTIONS.filter((item) => canAccessNavScope(profileRecord, item.accessScope)),
    [profileRecord]
  );

  const visibleSections = React.useMemo(
    () =>
      MODULE_SECTIONS.map((section) => ({
        ...section,
        items: section.items.filter((item) =>
          canAccessNavScope(profileRecord, item.accessScope)
        ),
      })).filter((section) => section.items.length > 0),
    [profileRecord]
  );

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput
        value={searchQuery}
        onValueChange={setSearchQuery}
        placeholder="Tìm nhanh tính năng, mã đơn DH-, sản phẩm, khách hàng, SĐT... (⌘K)"
      />
      <CommandList>
        <CommandEmpty>
          {searching ? (
            <span className="inline-flex items-center gap-2 text-muted-foreground">
              <IconLoader2 className="h-4 w-4 animate-spin" /> Đang tìm kiếm dữ liệu...
            </span>
          ) : (
            "Không tìm thấy kết quả phù hợp."
          )}
        </CommandEmpty>

        {/* 0. LIVE OMNI-SEARCH RESULTS */}
        {(searching || liveResults.length > 0) && (
          <>
            <CommandGroup
              heading={
                searching
                  ? "Đang tìm kiếm trong cơ sở dữ liệu..."
                  : `Kết quả dữ liệu (${liveResults.length})`
              }
            >
              {liveResults.map((item) => (
                <CommandItem
                  key={`${item.category}-${item.id}`}
                  value={`${item.title} ${item.code} ${item.subtitle} ${searchQuery}`}
                  onSelect={() => runCommand(() => router.push(item.route))}
                  className="cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <IconSearch className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{item.title}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[10px] shrink-0 ${CATEGORY_BADGE_STYLE[item.category]}`}
                  >
                    {item.categoryLabel}
                  </Badge>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {/* 1. TRUY CẬP GẦN ĐÂY */}
        {!searchQuery.trim() && recentRoutes.length > 0 && (
          <>
            <CommandGroup heading="Truy cập gần đây">
              {recentRoutes.map((entry) => (
                <CommandItem
                  key={`recent-${entry.url}`}
                  value={`gan day ${entry.title} ${entry.groupLabel}`}
                  onSelect={() => runCommand(() => router.push(entry.url))}
                  className="cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <IconHistory className="h-4 w-4 text-muted-foreground shrink-0" />
                    <span className="truncate">{entry.title}</span>
                  </div>
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    {entry.groupLabel}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {/* 2. THAO TÁC NHANH */}
        {visibleQuickActions.length > 0 && (
          <>
            <CommandGroup heading="Thao tác nhanh">
              {visibleQuickActions.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <CommandItem
                    key={`quick-${item.url}-${item.label}`}
                    onSelect={() => runCommand(() => router.push(item.url))}
                    className="cursor-pointer"
                  >
                    <ItemIcon className={`mr-2 h-4 w-4 ${item.iconClassName || ""}`} />
                    <span>{item.label}</span>
                    {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {/* 3. CÁC PHÂN HỆ ĐÃ PHÂN QUYỀN */}
        {visibleSections.map((section, idx) => (
          <React.Fragment key={section.heading}>
            <CommandGroup heading={section.heading}>
              {section.items.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <CommandItem
                    key={`${section.heading}-${item.url}`}
                    onSelect={() => runCommand(() => router.push(item.url))}
                    className="cursor-pointer"
                  >
                    <ItemIcon className={`mr-2 h-4 w-4 ${item.iconClassName || ""}`} />
                    <span>{item.label}</span>
                    {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            {idx < visibleSections.length - 1 && <CommandSeparator />}
          </React.Fragment>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
