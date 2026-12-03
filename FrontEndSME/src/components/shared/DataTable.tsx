"use client";

// ─────────────────────────────────────────────────────────────────────────────
// Enterprise Server-Side-Paginated DataTable
// Built on @tanstack/react-table v8 + Shadcn/UI primitives
// Hỗ trợ: Skeleton rows, EmptyState có CTA, Density Toggle (Compact/Comfortable),
// Column Visibility Toggle, Sticky Header, và onRowClick (mở Drawer chi tiết).
// ─────────────────────────────────────────────────────────────────────────────

import * as React from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
  getSortedRowModel,
} from "@tanstack/react-table";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  SlidersHorizontal,
  Rows3,
  Rows4,
} from "lucide-react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/EmptyState";
import { cn } from "@/lib/utils";

export interface ServerPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type TableDensity = "comfortable" | "compact";

interface DataTableProps<TData> {
  columns: ColumnDef<TData>[];
  data: TData[];
  /** Pagination meta returned by the backend. Omit for client-only tables. */
  pagination?: ServerPagination;
  onPageChange?: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  loading?: boolean;
  /** Optional caption shown below the table */
  caption?: string;
  /** Thanh công cụ tùy biến phía trên bảng */
  toolbarLeft?: React.ReactNode;
  toolbarRight?: React.ReactNode;
  /** Hiển thị bộ điều khiển Mật độ & Cột hiển thị */
  showViewControls?: boolean;
  defaultDensity?: TableDensity;
  stickyHeader?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  onRowClick?: (row: TData) => void;
}

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export function DataTable<TData>({
  columns,
  data,
  pagination,
  onPageChange,
  onLimitChange,
  loading = false,
  caption,
  toolbarLeft,
  toolbarRight,
  showViewControls = true,
  defaultDensity = "comfortable",
  stickyHeader = true,
  emptyTitle = "Không có dữ liệu",
  emptyDescription = "Chưa có bản ghi nào phù hợp với điều kiện lọc hiện tại.",
  emptyAction,
  onRowClick,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const [density, setDensity] = React.useState<TableDensity>(defaultDensity);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    // Disable built-in pagination — server handles it
    manualPagination: !!pagination,
    pageCount: pagination?.totalPages ?? -1,
  });

  const currentPage = pagination?.page ?? 1;
  const totalPages = pagination?.totalPages ?? 1;
  const total = pagination?.total ?? data.length;
  const limit = pagination?.limit ?? data.length;

  const hideableColumns = table
    .getAllColumns()
    .filter((column) => column.getCanHide());

  const hasToolbar = Boolean(toolbarLeft || toolbarRight || showViewControls);
  const cellPaddingClass = density === "compact" ? "py-1.5 px-3 text-xs" : "py-2.5 px-3.5 text-sm";

  return (
    <div className="space-y-3">
      {/* ── Toolbar (Filter / Density / Column Visibility) ─────────────────── */}
      {hasToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {toolbarLeft}
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            {toolbarRight}

            {showViewControls && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setDensity((prev) =>
                      prev === "comfortable" ? "compact" : "comfortable"
                    )
                  }
                  title={
                    density === "compact"
                      ? "Chuyển sang hiển thị thoáng"
                      : "Chuyển sang hiển thị gọn (Compact)"
                  }
                  className="h-8 gap-1.5 text-xs text-muted-foreground"
                >
                  {density === "compact" ? (
                    <Rows4 className="size-3.5 text-primary" />
                  ) : (
                    <Rows3 className="size-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {density === "compact" ? "Gọn" : "Thoáng"}
                  </span>
                </Button>

                {hideableColumns.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 text-xs text-muted-foreground"
                      >
                        <SlidersHorizontal className="size-3.5" />
                        <span className="hidden sm:inline">Cột</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                        Hiển thị cột
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {hideableColumns.map((column) => {
                        const headerLabel =
                          typeof column.columnDef.header === "string"
                            ? column.columnDef.header
                            : column.id;
                        return (
                          <DropdownMenuCheckboxItem
                            key={column.id}
                            className="text-xs capitalize cursor-pointer"
                            checked={column.getIsVisible()}
                            onCheckedChange={(value) =>
                              column.toggleVisibility(!!value)
                            }
                          >
                            {headerLabel}
                          </DropdownMenuCheckboxItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Table ─────────────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-border/75 bg-card shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader
              className={cn(
                "bg-muted/45",
                stickyHeader && "sticky top-0 z-10 backdrop-blur-xs"
              )}
            >
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id} className="hover:bg-transparent border-b border-border/70">
                  {headerGroup.headers.map((header) => {
                    const canSort = header.column.getCanSort();
                    const sorted = header.column.getIsSorted();
                    return (
                      <TableHead
                        key={header.id}
                        style={{
                          width: header.getSize() !== 150 ? header.getSize() : undefined,
                        }}
                        className={cn(
                          "text-xs font-semibold text-muted-foreground whitespace-nowrap",
                          density === "compact" ? "h-8 px-3" : "h-10 px-3.5"
                        )}
                      >
                        {header.isPlaceholder ? null : canSort ? (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}
                            {sorted === "asc" ? (
                              <ArrowUp className="h-3 w-3 text-primary" />
                            ) : sorted === "desc" ? (
                              <ArrowDown className="h-3 w-3 text-primary" />
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-40" />
                            )}
                          </button>
                        ) : (
                          flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>

            <TableBody>
              {loading ? (
                Array.from({ length: 6 }).map((_, rowIdx) => (
                  <TableRow key={`skeleton-${rowIdx}`}>
                    {table.getVisibleLeafColumns().map((col) => (
                      <TableCell key={`skeleton-${rowIdx}-${col.id}`} className={cellPaddingClass}>
                        <Skeleton className="h-4 w-full max-w-[160px] rounded" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : table.getRowModel().rows.length ? (
                table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    data-state={row.getIsSelected() ? "selected" : undefined}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                    className={cn(
                      "transition-colors hover:bg-muted/35",
                      onRowClick && "cursor-pointer"
                    )}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id} className={cellPaddingClass}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={table.getVisibleLeafColumns().length || columns.length} className="p-0">
                    <EmptyState
                      title={emptyTitle}
                      description={emptyDescription}
                      action={emptyAction}
                    />
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {caption && (
          <p className="border-t border-border/60 px-4 py-2 text-xs text-muted-foreground">
            {caption}
          </p>
        )}
      </div>

      {/* ── Pagination controls ────────────────────────────────────────────── */}
      {pagination && (
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm">
          <span className="text-muted-foreground tabular-nums">
            {total === 0
              ? "Không có bản ghi"
              : `${(currentPage - 1) * limit + 1}–${Math.min(currentPage * limit, total)} / ${total} bản ghi`}
          </span>

          <div className="flex items-center gap-2">
            {onLimitChange && (
              <div className="flex items-center gap-1.5">
                <span className="text-muted-foreground hidden sm:inline">Hiển thị</span>
                <Select
                  value={String(limit)}
                  onValueChange={(v) => onLimitChange(Number(v))}
                >
                  <SelectTrigger className="h-8 w-[70px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {onPageChange && (
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => onPageChange(1)}
                  disabled={currentPage <= 1}
                  aria-label="Trang đầu"
                >
                  <ChevronsLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => onPageChange(currentPage - 1)}
                  disabled={currentPage <= 1}
                  aria-label="Trang trước"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <span className="px-2 text-muted-foreground tabular-nums font-medium">
                  {currentPage} / {totalPages}
                </span>

                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => onPageChange(currentPage + 1)}
                  disabled={currentPage >= totalPages}
                  aria-label="Trang sau"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => onPageChange(totalPages)}
                  disabled={currentPage >= totalPages}
                  aria-label="Trang cuối"
                >
                  <ChevronsRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
