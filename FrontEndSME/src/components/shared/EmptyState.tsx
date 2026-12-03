import * as React from "react";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: React.ComponentType<{ className?: string }>;
  title?: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

/**
 * Trạng thái trống (Empty State) chuẩn hóa cho bảng và danh sách ERP.
 */
export function EmptyState({
  icon: Icon = Inbox,
  title = "Chưa có dữ liệu",
  description = "Không tìm thấy bản ghi nào phù hợp với bộ lọc hiện tại.",
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center py-12 px-4 text-center",
        className
      )}
    >
      <div className="flex size-11 items-center justify-center rounded-xl bg-muted/80 text-muted-foreground border border-border/60 mb-3">
        <Icon className="size-5" />
      </div>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
