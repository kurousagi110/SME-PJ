import { Kanban, ClipboardList, PlusCircle } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/PageHeader";
import CreateProductionOrder from "./create-production-order";
import ProductionOrdersManagement from "./production-orders-management";
import ProductionKanban from "./production-kanban";

export default function Page() {
  return (
    <div className="px-4 lg:px-6 space-y-5 pb-10">
      <PageHeader
        title="Lệnh Sản Xuất"
        description="Điều độ tiến độ xưởng theo bảng Kanban, theo dõi hao hụt định mức BOM và quản lý lệnh sản xuất."
      />

      <Tabs defaultValue="manage" className="w-full space-y-4">
        <TabsList className="grid w-full max-w-2xl grid-cols-3">
          <TabsTrigger value="kanban" className="gap-1.5">
            <Kanban className="size-4" />
            <span className="truncate">Tiến độ xưởng (Kanban)</span>
          </TabsTrigger>
          <TabsTrigger value="manage" className="gap-1.5">
            <ClipboardList className="size-4" />
            <span className="truncate">Danh sách lệnh SX</span>
          </TabsTrigger>
          <TabsTrigger value="create" className="gap-1.5">
            <PlusCircle className="size-4" />
            <span className="truncate">Tạo lệnh sản xuất</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="kanban" className="w-full mt-0">
          <ProductionKanban />
        </TabsContent>

        <TabsContent value="manage" className="w-full mt-0">
          <ProductionOrdersManagement />
        </TabsContent>

        <TabsContent value="create" className="w-full mt-0">
          <CreateProductionOrder />
        </TabsContent>
      </Tabs>
    </div>
  );
}
