"use client";

import { PlusCircle, ClipboardList } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/PageHeader";
import CreateOrder from "./orders";
import OrdersManagerment from "./managerment";

export default function Page() {
  return (
    <div className="px-4 lg:px-6 space-y-5 pb-10">
      <PageHeader
        title="Đơn Nhập Mua Hàng"
        description="Khởi tạo phiếu đặt mua nguyên vật liệu từ nhà cung cấp và theo dõi tiến độ nhập kho."
      />

      <Tabs defaultValue="create" className="w-full space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="create" className="gap-1.5">
            <PlusCircle className="size-4" />
            <span>Tạo đơn nhập</span>
          </TabsTrigger>
          <TabsTrigger value="manage" className="gap-1.5">
            <ClipboardList className="size-4" />
            <span>Quản lý đơn nhập</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="create" className="w-full mt-0">
          <CreateOrder />
        </TabsContent>

        <TabsContent value="manage" className="w-full mt-0">
          <OrdersManagerment />
        </TabsContent>
      </Tabs>
    </div>
  );
}
