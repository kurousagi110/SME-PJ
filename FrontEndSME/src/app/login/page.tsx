import { Suspense } from "react";
import { IconBlocks } from "@tabler/icons-react";
import { LoginForm } from "@/components/login-form";
import { ThemeToggle } from "@/components/theme-toggle";

export default function Page() {
  return (
    <div className="relative flex min-h-svh w-full flex-col items-center justify-center overflow-hidden bg-background p-6 md:p-10">
      {/* Ánh sáng nền nhẹ mang nhận diện thương hiệu */}
      <div className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 h-72 w-[36rem] rounded-full bg-primary/10 blur-3xl" />

      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>

      <div className="relative z-10 w-full max-w-sm space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 text-primary border border-primary/25 shadow-xs">
            <IconBlocks className="size-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-foreground">
              Quản Lý Doanh Nghiệp
            </h1>
            <p className="text-xs text-muted-foreground">
              Hệ thống Quản trị Tổng thể SME ERP
            </p>
          </div>
        </div>

        <Suspense
          fallback={
            <div className="rounded-xl border border-border/75 bg-card p-8 text-center text-sm text-muted-foreground shadow-sm">
              Đang tải biểu mẫu đăng nhập...
            </div>
          }
        >
          <LoginForm />
        </Suspense>

        <p className="text-center text-[11px] text-muted-foreground">
          Bảo mật phiên làm việc với JWT &amp; xác thực 2 lớp (2FA)
        </p>
      </div>
    </div>
  );
}
