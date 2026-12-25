"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  fetchEInvoiceConfigAction, fetchEInvoicesAction, issueEInvoiceAction, resolveEInvoiceAction,
  type EInvoiceItem, type EInvoiceStatus, type IssueInvoicePayload, type PendingOrder, type ResolveInvoicePayload,
} from "@/app/actions/einvoice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMyProfile } from "@/hooks/use-account";
import { isSystemAdmin } from "@/lib/permissions";
import { ConfigTab } from "./config-tab";
import { IssueDialog } from "./issue-dialog";
import { ResolveDialog } from "./resolve-dialog";

const STATUS: Record<EInvoiceStatus, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  mock: { label: "Xem trước", variant: "outline" },
  sending: { label: "Đang gửi", variant: "secondary" },
  issued: { label: "Đã phát hành", variant: "default" },
  failed: { label: "Bị từ chối", variant: "destructive" },
  uncertain: { label: "Cần đối chiếu", variant: "destructive" },
};

const formatVnd = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
const formatDate = (value: string) => new Date(value).toLocaleString("vi-VN");
const toOrder = (invoice: EInvoiceItem): PendingOrder => ({
  _id: invoice.order_id, ma_dh: invoice.ma_dh, khach_hang_ten: invoice.buyer, tong_tien: invoice.total, created_at: invoice.updated_at,
});

function EmptyRow({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="py-8 text-center text-sm text-muted-foreground">{children}</TableCell>
    </TableRow>
  );
}

export default function EInvoicesPage() {
  const queryClient = useQueryClient();
  const { data: profile } = useMyProfile();
  const [issuing, setIssuing] = React.useState<PendingOrder | null>(null);
  const [resolving, setResolving] = React.useState<EInvoiceItem | null>(null);

  const list = useQuery({ queryKey: ["einvoices", "list"], queryFn: () => fetchEInvoicesAction() });
  const settings = useQuery({ queryKey: ["einvoices", "config"], queryFn: () => fetchEInvoiceConfigAction() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["einvoices", "list"] });

  const issue = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: IssueInvoicePayload }) => issueEInvoiceAction(id, payload),
    onSuccess: (result) => {
      if (result.success) toast.success(result.message);
      else toast.error(result.message, { duration: 10_000 });
      result.data?.warnings.forEach((warning) => toast.warning(warning, { duration: 10_000 }));
    },
    onError: () => toast.error("Mất kết nối. Kiểm tra trạng thái trong danh sách trước khi gửi lại."),
    onSettled: () => {
      setIssuing(null);
      return refresh();
    },
  });
  const resolve = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ResolveInvoicePayload }) => resolveEInvoiceAction(id, payload),
    onSuccess: (result) => {
      if (!result.success) return void toast.error(result.message);
      toast.success(result.message);
      setResolving(null);
      return refresh();
    },
  });

  const { pending = [], invoices = [] } = list.data ?? {};
  const isLive = settings.data?.config.mode === "live";
  const needsReview = invoices.filter((i) => i.status === "uncertain").length;
  const placeholder = list.isPending ? "Đang tải..." : list.isError ? list.error.message : null;

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Hóa đơn điện tử</h1>
          <p className="text-sm text-muted-foreground">
            Mỗi đơn hàng chỉ được phát hành một hóa đơn. Điều chỉnh, thay thế hoặc hủy thực hiện trên trang của nhà cung cấp.
          </p>
        </div>
        {settings.data && (
          <Badge variant={isLive ? "default" : "outline"}>{isLive ? "Phát hành thật" : "Chế độ xem trước"}</Badge>
        )}
      </div>

      {settings.data && isLive && settings.data.status.missing_credentials.length > 0 && (
        <p role="alert" className="rounded-md border border-destructive/50 p-3 text-sm">
          Server chưa đặt biến môi trường: {settings.data.status.missing_credentials.join(", ")}. Chưa phát hành được hóa đơn.
        </p>
      )}

      <Tabs defaultValue="pending">
        <TabsList>
          <TabsTrigger value="pending">Chờ xuất ({pending.length})</TabsTrigger>
          <TabsTrigger value="invoices">Đã xử lý{needsReview > 0 ? ` (${needsReview} cần đối chiếu)` : ""}</TabsTrigger>
          <TabsTrigger value="config">Cấu hình</TabsTrigger>
        </TabsList>

        <TabsContent value="pending">
          <Card>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã đơn</TableHead>
                    <TableHead>Khách hàng</TableHead>
                    <TableHead>Ngày tạo</TableHead>
                    <TableHead className="text-right">Tổng tiền</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pending.length === 0 && <EmptyRow colSpan={5}>{placeholder ?? "Không có đơn nào chờ xuất hóa đơn."}</EmptyRow>}
                  {pending.map((order) => (
                    <TableRow key={order._id}>
                      <TableCell className="font-mono text-xs">{order.ma_dh}</TableCell>
                      <TableCell>{order.khach_hang_ten || "Khách lẻ"}</TableCell>
                      <TableCell className="text-xs">{formatDate(order.created_at)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatVnd(order.tong_tien)}</TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" onClick={() => setIssuing(order)}>{isLive ? "Xuất hóa đơn" : "Xem trước"}</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="invoices">
          <Card>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã đơn</TableHead>
                    <TableHead>Người mua</TableHead>
                    <TableHead>Số hóa đơn</TableHead>
                    <TableHead className="text-right">Tiền thuế</TableHead>
                    <TableHead className="text-right">Tổng tiền</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.length === 0 && <EmptyRow colSpan={7}>{placeholder ?? "Chưa có hóa đơn nào."}</EmptyRow>}
                  {invoices.map((invoice) => (
                    <TableRow key={invoice.order_id}>
                      <TableCell className="font-mono text-xs">{invoice.ma_dh}</TableCell>
                      <TableCell>{invoice.buyer}</TableCell>
                      <TableCell className="text-xs">
                        {invoice.result ? `${invoice.series} · ${invoice.result.invoiceNumber}` : "—"}
                        {invoice.result?.lookupCode && <div className="text-muted-foreground">Tra cứu: {invoice.result.lookupCode}</div>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatVnd(invoice.tax_amount)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatVnd(invoice.total)}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS[invoice.status].variant}>{STATUS[invoice.status].label}</Badge>
                        {invoice.error && <div className="mt-1 max-w-64 whitespace-normal text-xs text-muted-foreground">{invoice.error}</div>}
                      </TableCell>
                      <TableCell className="space-x-2 text-right">
                        {(invoice.status === "failed" || (invoice.status === "mock" && isLive)) && (
                          <Button size="sm" onClick={() => setIssuing(toOrder(invoice))}>Gửi lại</Button>
                        )}
                        {(invoice.status === "uncertain" || invoice.status === "failed") && (
                          <Button size="sm" variant="outline" onClick={() => setResolving(invoice)}>Đối chiếu</Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="config">
          {settings.data
            ? <ConfigTab data={settings.data} canEdit={isSystemAdmin(profile)} />
            : <p className="py-8 text-center text-sm text-muted-foreground">{settings.isError ? settings.error.message : "Đang tải..."}</p>}
        </TabsContent>
      </Tabs>

      {issuing && settings.data && (
        <IssueDialog
          key={issuing._id}
          order={issuing}
          isLive={isLive}
          defaultTaxRate={settings.data.config.defaultTaxRate}
          isSubmitting={issue.isPending}
          onClose={() => setIssuing(null)}
          onSubmit={(payload) => issue.mutate({ id: issuing._id, payload })}
        />
      )}
      {resolving && (
        <ResolveDialog
          key={resolving.order_id}
          invoice={resolving}
          isSubmitting={resolve.isPending}
          onClose={() => setResolving(null)}
          onSubmit={(payload) => resolve.mutate({ id: resolving.order_id, payload })}
        />
      )}
    </div>
  );
}
