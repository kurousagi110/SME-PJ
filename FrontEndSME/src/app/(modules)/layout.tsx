import { AppSidebar } from "@/components/app-sidebar";
import { SiteHeader } from "@/components/site-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { SocketProvider } from "@/hooks/useSocket";
import { AiCopilotLauncher } from "@/components/ai-copilot-launcher";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";

export default function ModuleLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <SocketProvider>
      <SidebarProvider
        style={
          {
            "--sidebar-width": "18.5rem",
            "--header-height": "3.5rem",
          } as React.CSSProperties
        }
      >
        <AppSidebar variant="inset" />
        <SidebarInset>
          <SiteHeader />
          <div className="flex flex-1 flex-col pb-16 md:pb-0">
            <div className="@container/main flex flex-1 flex-col gap-2">
              <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
                {children}
              </div>
            </div>
          </div>
          <AiCopilotLauncher />
          <MobileBottomNav />
        </SidebarInset>
      </SidebarProvider>
    </SocketProvider>
  );
}
