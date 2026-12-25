"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { assignUnmatchedPaymentAction, fetchUnmatchedPaymentsAction } from "@/app/actions/cashbook";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const QUERY_KEY = ["cashbook", "unmatched-payments"] as const;

const REASON_LABELS: Record<string, string> = {
  not_found: "Không tìm thấy mã đơn/hợp đồng",
  order_already_paid: "Đơn đã thanh toán đủ",
  order_cancelled: "Đơn đã hủy",
  contract_already_paid: "Hợp đồng đã thu đủ",
  contract_cancelled: "Hợp đồng đã hủy",
  receipt_rejected: "Không tạo được phiếu thu (kỳ đã chốt sổ?)",
};

interface UnmatchedPaymentsTabProps {
  onAssigned: () => void;
}

export function UnmatchedPaymentsTab({ onAssigned }: UnmatchedPaymentsTabProps) {
  const queryClient = useQueryClient();
  const [codes, setCodes] = React.useState<Record<string, string>>({});

  const { data: items = [], isPending, isError, error } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => fetchUnmatchedPaymentsAction(),
  });

  const assign = useMutation({
    mutationFn: ({ id, code }: { id: string; code: string }) => assignUnmatchedPaymentAction(id, code),
    onSuccess: async (result) => {
      if (!result.success) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      onAssigned();
    },
    onError: () => toast.error("Lỗi mạng khi đối soát"),
  });

  const emptyMessage = isPending
    ? "Đang tải..."
    : isError
      ? error.message
      : "Không có khoản tiền nào cần đối soát.";

  return (
    <Card className="border shadow-sm">
      <CardHeader className="border-b pb-3">
        <CardTitle className="text-base font-bold">Đối soát chuyển khoản chưa khớp</CardTitle>
        <p className="text-xs text-muted-foreground">
          Tiền đã vào tài khoản nhưng hệ thống chưa xác định được chứng từ. Nhập mã đơn hàng hoặc hợp đồng để tạo phiếu thu.
        </p>
      </CardHeader>
      <CardContent className="overflow-x-auto p-4 sm:p-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Thời gian</TableHead>
              <TableHead>Mã giao dịch</TableHead>
              <TableHead>Nội dung</TableHead>
              <TableHead className="text-right">Số tiền</TableHead>
              <TableHead>Lý do</TableHead>
              <TableHead>Gán vào chứng từ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                  {emptyMessage}
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => {
                const code = (codes[item._id] ?? "").trim();
                return (
                  <TableRow key={item._id}>
                    <TableCell className="text-xs">{new Date(item.created_at).toLocaleString("vi-VN")}</TableCell>
                    <TableCell className="font-mono text-xs">{item.trans_id}</TableCell>
                    <TableCell className="max-w-64 whitespace-normal break-words text-xs">{item.content || "—"}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {item.amount.toLocaleString("vi-VN")} đ
                    </TableCell>
                    <TableCell className="text-xs">{REASON_LABELS[item.reason] ?? item.reason}</TableCell>
                    <TableCell>
                      <form
                        className="flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (code) assign.mutate({ id: item._id, code });
                        }}
                      >
                        <Input
                          aria-label={`Mã chứng từ cho giao dịch ${item.trans_id}`}
                          placeholder="DH-... hoặc HD-..."
                          className="h-8 w-48 text-xs"
                          value={codes[item._id] ?? ""}
                          onChange={(event) => setCodes((prev) => ({ ...prev, [item._id]: event.target.value }))}
                        />
                        <Button type="submit" size="sm" className="h-8" disabled={!code || assign.isPending}>
                          Ghi nhận
                        </Button>
                      </form>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
