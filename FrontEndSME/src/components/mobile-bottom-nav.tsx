"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IconDashboard,
  IconShoppingCart,
  IconPackages,
  IconFileCheck,
  IconCalendar,
  IconReceipt2,
} from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { useMyProfile } from "@/hooks/use-account";
import { canAccessNavScope } from "@/lib/navigation";

interface MobileNavItem {
  label: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
}

/**
 * Thanh điều hướng đáy dành riêng cho màn hình điện thoại (md:hidden),
 * giúp truy cập nhanh 4 nghiệp vụ cốt lõi (Tổng quan, POS/Chấm công, Kho, Duyệt việc/Sổ quỹ).
 */
export function MobileBottomNav() {
  const pathname = usePathname();
  const { data: profile } = useMyProfile();
  const profileRecord = profile as Record<string, unknown> | undefined;

  const canSeeSales = canAccessNavScope(profileRecord, "sales");
  const canSeeApprovals = canAccessNavScope(profileRecord, "approvals");

  const items: MobileNavItem[] = React.useMemo(
    () => [
      { label: "Tổng quan", url: "/dashboard", icon: IconDashboard },
      canSeeSales
        ? { label: "Bán POS", url: "/pos", icon: IconShoppingCart }
        : { label: "Chấm công", url: "/check-in", icon: IconCalendar },
      { label: "Kho hàng", url: "/warehouse", icon: IconPackages },
      canSeeApprovals
        ? { label: "Trình ký", url: "/approvals", icon: IconFileCheck }
        : { label: "Sổ quỹ", url: "/cashbook", icon: IconReceipt2 },
    ],
    [canSeeSales, canSeeApprovals]
  );

  return (
    <nav
      aria-label="Điều hướng nhanh trên di động"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border/70 bg-background/92 backdrop-blur-md md:hidden"
    >
      <div className="grid grid-cols-4 h-15 px-1">
        {items.map((item) => {
          const isActive =
            pathname === item.url || pathname.startsWith(`${item.url}/`);
          const ItemIcon = item.icon;
          return (
            <Link
              key={item.url}
              href={item.url}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium transition-colors",
                isActive
                  ? "text-primary font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <ItemIcon className="size-5 shrink-0" />
              <span className="truncate max-w-full px-1">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
