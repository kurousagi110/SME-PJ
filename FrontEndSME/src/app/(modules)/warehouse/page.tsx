import { Package, Boxes } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/PageHeader";
import FinishedGoods from "./finished-goods";
import RawMaterialInventory from "./raw-material-inventory";

export default function Page() {
  return (
    <div className="px-4 lg:px-6 space-y-5 pb-10">
      <PageHeader
        title="Tồn Kho Tổng Hợp"
        description="Theo dõi số lượng tồn kho thành phẩm, nguyên vật liệu và cảnh báo định mức an toàn."
      />

      <Tabs defaultValue="finished" className="w-full space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="finished" className="gap-1.5">
            <Package className="size-4" />
            <span>Kho thành phẩm</span>
          </TabsTrigger>
          <TabsTrigger value="materials" className="gap-1.5">
            <Boxes className="size-4" />
            <span>Kho nguyên vật liệu</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="finished" className="w-full mt-0">
          <FinishedGoods />
        </TabsContent>
        <TabsContent value="materials" className="w-full mt-0">
          <RawMaterialInventory />
        </TabsContent>
      </Tabs>
    </div>
  );
}
