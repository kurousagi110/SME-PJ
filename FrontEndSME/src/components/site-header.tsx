"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { usePathname } from "next/navigation";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NotificationBell } from "@/components/NotificationBell";
import { StockAlertBadge } from "@/components/stock-alert-badge";
import { CommandPalette } from "@/components/command-palette";
import { ThemeToggle } from "@/components/theme-toggle";
import { useMyProfile } from "@/hooks/use-account";
import {
  QUICK_CREATE_ITEMS,
  canAccessNavScope,
  recordRecentRoute,
  resolveRouteBreadcrumb,
} from "@/lib/navigation";

export function SiteHeader() {
  const [openCommand, setOpenCommand] = React.useState(false);
  const pathname = usePathname();
  const { data: profile } = useMyProfile();

  const breadcrumb = React.useMemo(
    () => resolveRouteBreadcrumb(pathname),
    [pathname]
  );

  // Tự động ghi nhận lịch sử trang vừa truy cập cho Command Palette
  React.useEffect(() => {
    recordRecentRoute(pathname);
  }, [pathname]);

  const allowedQuickCreate = React.useMemo(
    () =>
      QUICK_CREATE_ITEMS.filter((item) =>
        canAccessNavScope(profile as Record<string, unknown> | undefined, item.accessScope)
      ),
    [profile]
  );

  return (
    <header className="sticky top-0 z-20 flex h-(--header-height) shrink-0 items-center gap-2 border-b border-border/60 backdrop-blur-md bg-background/85 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-(--header-height)">
      <div className="flex w-full items-center gap-2 px-4 lg:gap-3 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator
          orientation="vertical"
          className="mx-1 data-[orientation=vertical]:h-4 text-border/60"
        />

        {/* Breadcrumb phân cấp tự động đồng bộ toàn bộ 37+ module */}
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap text-xs">
            <BreadcrumbItem className="hidden lg:inline-flex shrink-0">
              <span className="text-muted-foreground font-medium">
                {breadcrumb.groupLabel}
              </span>
            </BreadcrumbItem>
            <BreadcrumbSeparator className="hidden lg:inline-flex shrink-0" />
            {breadcrumb.parentTitle && (
              <>
                <BreadcrumbItem className="hidden xl:inline-flex shrink-0">
                  <span className="text-muted-foreground font-medium">
                    {breadcrumb.parentTitle}
                  </span>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden xl:inline-flex shrink-0" />
              </>
            )}
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="font-semibold text-foreground truncate max-w-[180px] sm:max-w-[260px]">
                {breadcrumb.title}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        {/* Command palette search trigger */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => setOpenCommand(true)}
          className="hidden md:flex ml-2 h-8 w-56 lg:w-64 items-center justify-between text-xs text-muted-foreground bg-muted/40 border-border/70 hover:bg-muted/70 rounded-lg shadow-2xs"
        >
          <div className="flex items-center gap-2 truncate">
            <Search className="size-3.5 text-muted-foreground/75 shrink-0" />
            <span className="truncate">Tìm kiếm nhanh...</span>
          </div>
          <kbd className="pointer-events-none inline-flex h-5 select-none items-center gap-0.5 rounded border border-border/80 bg-background/80 px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
            <span>⌘</span>K
          </kbd>
        </Button>

        {/* Mobile search trigger */}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setOpenCommand(true)}
          aria-label="Tìm kiếm nhanh"
          className="md:hidden h-8 w-8 text-muted-foreground"
        >
          <Search className="size-4" />
        </Button>

        <div className="ml-auto flex items-center gap-2">
          {/* Nút Tạo Nhanh các chứng từ/nghiệp vụ thường dùng */}
          {allowedQuickCreate.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  className="h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium shadow-2xs"
                >
                  <Plus className="size-3.5" />
                  <span className="hidden sm:inline">Tạo nhanh</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="text-xs text-muted-foreground font-medium">
                  Thao tác tạo nhanh
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {allowedQuickCreate.map((item) => (
                  <DropdownMenuItem key={item.url} asChild className="cursor-pointer py-2">
                    <Link href={item.url} className="flex flex-col items-start gap-0.5">
                      <span className="text-xs font-medium text-foreground">
                        {item.title}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {item.description}
                      </span>
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Live system status pill */}
          <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-[11px] font-medium select-none">
            <span className="size-1.5 rounded-full bg-primary animate-pulse" />
            Trực tuyến
          </div>

          {/* Cảnh báo tồn kho an toàn */}
          <StockAlertBadge />

          <Separator
            orientation="vertical"
            className="mx-0.5 h-4 data-[orientation=vertical]:h-4 text-border/60"
          />

          {/* Chuông thông báo Socket.io */}
          <NotificationBell />

          {/* Nút chuyển đổi giao diện Sáng / Tối */}
          <ThemeToggle />
        </div>
      </div>

      {/* Global Command Palette Dialog */}
      <CommandPalette open={openCommand} onOpenChange={setOpenCommand} />
    </header>
  );
}
