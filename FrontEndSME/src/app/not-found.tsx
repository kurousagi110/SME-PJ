import Link from "next/link";
import { Compass, Home } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/20 mb-5">
        <Compass className="size-7" />
      </div>
      <p className="text-xs font-mono font-semibold uppercase tracking-widest text-primary mb-1.5">
        Lỗi 404
      </p>
      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
        Không tìm thấy trang yêu cầu
      </h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        Đường dẫn bạn truy cập không tồn tại hoặc đã được di chuyển trong hệ thống SME ERP.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <Button asChild className="gap-1.5 rounded-lg">
          <Link href="/dashboard">
            <Home className="size-4" />
            Quay về Bảng điều khiển
          </Link>
        </Button>
      </div>
    </div>
  );
}
