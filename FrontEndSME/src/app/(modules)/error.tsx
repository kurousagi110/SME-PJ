"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface ModuleErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Error Boundary cho toàn bộ nhóm module ERP:
 * Ngăn màn hình trắng khi có lỗi runtime hoặc mất kết nối API, cho phép thử lại ngay.
 */
export default function ModulesError({ error, reset }: ModuleErrorProps) {
  React.useEffect(() => {
    console.error("[SME Module Error]", error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md border-destructive/25 shadow-sm">
        <CardContent className="flex flex-col items-center text-center p-6 sm:p-8 space-y-4">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive border border-destructive/20">
            <AlertTriangle className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              Đã xảy ra sự cố khi tải trang
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Hệ thống gặp lỗi tạm thời trong quá trình xử lý dữ liệu. Vui lòng thử tải lại hoặc quay về Bảng điều khiển.
            </p>
            {error?.digest && (
              <p className="text-[11px] font-mono text-muted-foreground/80 pt-1">
                Mã tham chiếu: {error.digest}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <Button onClick={reset} size="sm" className="gap-1.5 rounded-lg">
              <RefreshCw className="size-3.5" />
              Thử lại
            </Button>
            <Button asChild variant="outline" size="sm" className="gap-1.5 rounded-lg">
              <Link href="/dashboard">
                <Home className="size-3.5" />
                Về Bảng điều khiển
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
