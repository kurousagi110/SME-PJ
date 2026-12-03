import { PlusCircle, ClipboardList } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/PageHeader";
import Orders from "./orders";
import OrdersManagement from "./management";

export default function Page() {
  return (
    <div className="px-4 lg:px-6 space-y-5 pb-10">
      <PageHeader
        title="Đơn Bán Hàng"
        description="Lập đơn bán hàng mới, theo dõi trạng thái xử lý, giao hàng và in hóa đơn."
      />

      <Tabs defaultValue="create" className="w-full space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="create" className="gap-1.5">
            <PlusCircle className="size-4" />
            <span>Tạo đơn bán hàng</span>
          </TabsTrigger>
          <TabsTrigger value="manage" className="gap-1.5">
            <ClipboardList className="size-4" />
            <span>Quản lý đơn hàng</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="create" className="w-full mt-0">
          <Orders />
        </TabsContent>
        <TabsContent value="manage" className="w-full mt-0">
          <OrdersManagement />
        </TabsContent>
      </Tabs>
    </div>
  );
}
