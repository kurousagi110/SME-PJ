"use client";

import * as React from "react";
import { type Icon, IconChevronRight, IconPin, IconPinFilled } from "@tabler/icons-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

export type NavSubItem = {
  title: string;
  url: string;
  icon?: Icon;
  badge?: string;
};

export type NavItem = {
  title: string;
  url?: string;
  icon?: Icon;
  badge?: string;
  items?: NavSubItem[];
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

interface NavMainProps {
  groups: NavGroup[];
  pinnedUrls?: string[];
  onTogglePin?: (url: string) => void;
  defaultExpandAll?: boolean;
}

/**
 * So khớp đường dẫn hiện tại (hỗ trợ cả sub-route và query string như /planning?tab=mrp).
 */
function isUrlActive(
  targetUrl: string | undefined,
  pathname: string,
  searchParamsString: string
): boolean {
  if (!targetUrl || targetUrl === "#") return false;

  const [basePath, queryPart] = targetUrl.split("?");
  if (queryPart) {
    if (pathname !== basePath) return false;
    const targetParams = new URLSearchParams(queryPart);
    const currentParams = new URLSearchParams(searchParamsString);
    for (const [key, value] of targetParams.entries()) {
      if (currentParams.get(key) !== value) return false;
    }
    return true;
  }

  return pathname === basePath || pathname.startsWith(`${basePath}/`);
}

export function NavMain({
  groups,
  pinnedUrls = [],
  onTogglePin,
  defaultExpandAll = false,
}: NavMainProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchString = searchParams?.toString() ?? "";

  const pinnedSet = React.useMemo(() => new Set(pinnedUrls), [pinnedUrls]);

  return (
    <div className="flex flex-col gap-0.5 py-1 px-1">
      {groups.map((group, groupIdx) => {
        if (!group.items || group.items.length === 0) return null;

        return (
          <SidebarGroup
            key={group.label}
            className={cn(
              "p-1",
              groupIdx > 0 && "mt-1 pt-1.5 border-t border-sidebar-border/45"
            )}
          >
            <SidebarGroupLabel className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75 px-2.5 h-6 flex items-center whitespace-nowrap select-none">
              {group.label}
            </SidebarGroupLabel>

            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {group.items.map((item) => {
                  const isActive = Boolean(
                    isUrlActive(item.url, pathname, searchString) ||
                      item.items?.some((sub) =>
                        isUrlActive(sub.url, pathname, searchString)
                      )
                  );

                  if (item.items?.length) {
                    return (
                      <SidebarMenuItem key={`${group.label}-${item.title}`}>
                        <Collapsible
                          defaultOpen={isActive || defaultExpandAll}
                          className="group/collapsible"
                        >
                          <CollapsibleTrigger asChild>
                            <SidebarMenuButton
                              tooltip={item.title}
                              isActive={isActive}
                              className="h-9 px-2.5 text-[13px] font-medium data-[active=true]:font-semibold"
                            >
                              {item.icon && (
                                <item.icon
                                  className={cn(
                                    "size-4.5 shrink-0 transition-colors",
                                    isActive
                                      ? "text-primary"
                                      : "text-muted-foreground group-hover/collapsible:text-foreground"
                                  )}
                                />
                              )}
                              <span className="truncate flex-1 text-left">
                                {item.title}
                              </span>
                              <div className="ml-auto flex items-center gap-1.5 shrink-0 group-data-[collapsible=icon]:hidden">
                                {item.badge && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/12 text-primary border border-primary/20 leading-none whitespace-nowrap">
                                    {item.badge}
                                  </span>
                                )}
                                <IconChevronRight
                                  className={cn(
                                    "size-4 shrink-0 transition-transform duration-200 text-muted-foreground/60",
                                    "group-data-[state=open]/collapsible:rotate-90"
                                  )}
                                />
                              </div>
                            </SidebarMenuButton>
                          </CollapsibleTrigger>

                          <CollapsibleContent>
                            <SidebarMenuSub className="my-0.5 ml-4.5 border-l border-sidebar-border/70 pl-2.5 space-y-0.5">
                              {item.items.map((sub) => {
                                const subActive = isUrlActive(
                                  sub.url,
                                  pathname,
                                  searchString
                                );
                                return (
                                  <SidebarMenuSubItem key={sub.url}>
                                    <Link href={sub.url}>
                                      <SidebarMenuButton
                                        isActive={subActive}
                                        size="sm"
                                        className="text-xs h-7.5 px-2 font-normal data-[active=true]:font-semibold data-[active=true]:text-primary"
                                      >
                                        {sub.icon && (
                                          <sub.icon className="size-3.5 shrink-0 text-muted-foreground" />
                                        )}
                                        <span className="truncate flex-1 text-left">
                                          {sub.title}
                                        </span>
                                        {sub.badge && (
                                          <span className="ml-auto shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground leading-none whitespace-nowrap">
                                            {sub.badge}
                                          </span>
                                        )}
                                      </SidebarMenuButton>
                                    </Link>
                                  </SidebarMenuSubItem>
                                );
                              })}
                            </SidebarMenuSub>
                          </CollapsibleContent>
                        </Collapsible>
                      </SidebarMenuItem>
                    );
                  }

                  const itemUrl = item.url || "#";
                  const isPinned = pinnedSet.has(itemUrl);

                  return (
                    <SidebarMenuItem key={`${group.label}-${itemUrl}`}>
                      <SidebarMenuButton
                        asChild
                        tooltip={item.title}
                        isActive={isActive}
                        className="h-9 px-2.5 text-[13px] font-medium data-[active=true]:font-semibold"
                      >
                        <Link href={itemUrl}>
                          {item.icon && (
                            <item.icon
                              className={cn(
                                "size-4.5 shrink-0 transition-colors",
                                isActive ? "text-primary" : "text-muted-foreground"
                              )}
                            />
                          )}
                          <span className="truncate flex-1 text-left">
                            {item.title}
                          </span>
                          {item.badge && (
                            <span className="ml-auto shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/12 text-primary border border-primary/20 leading-none whitespace-nowrap group-data-[collapsible=icon]:hidden">
                              {item.badge}
                            </span>
                          )}
                        </Link>
                      </SidebarMenuButton>

                      {/* Nút Ghim / Bỏ ghim mục yêu thích khi di chuột */}
                      {onTogglePin && itemUrl !== "#" && (
                        <SidebarMenuAction
                          showOnHover={!isPinned}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onTogglePin(itemUrl);
                          }}
                          title={isPinned ? "Bỏ ghim khỏi Yêu thích" : "Ghim lên Yêu thích"}
                          aria-label={isPinned ? "Bỏ ghim khỏi Yêu thích" : "Ghim lên Yêu thích"}
                          className={cn(
                            "transition-colors",
                            isPinned
                              ? "text-primary hover:text-primary/80"
                              : "text-muted-foreground/60 hover:text-foreground"
                          )}
                        >
                          {isPinned ? (
                            <IconPinFilled className="size-3.5" />
                          ) : (
                            <IconPin className="size-3.5" />
                          )}
                        </SidebarMenuAction>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        );
      })}
    </div>
  );
}
