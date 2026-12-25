"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { IconCheck, IconCopy, IconLoader2, IconQrcode } from "@tabler/icons-react";
import { toast } from "sonner";
import { fetchVietQrAction } from "@/app/actions/pos";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { bankLabel } from "@/lib/banks";

interface VietQRDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderCode: string;
  amount: number;
  onSuccess: () => void;
}

function DetailRow({ label, value, copyValue }: { label: string; value: string; copyValue?: string }) {
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Đã sao chép ${label.toLowerCase()}`);
    } catch {
      toast.error("Trình duyệt không cho sao chép, hãy nhập tay");
    }
  };
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex items-center gap-1 text-right font-semibold">
        {value}
        {copyValue && (
          <Button type="button" variant="ghost" size="icon" className="size-6" aria-label={`Sao chép ${label.toLowerCase()}`} onClick={() => void copy(copyValue)}>
            <IconCopy className="size-3.5" />
          </Button>
        )}
      </dd>
    </div>
  );
}

export function VietQRDialog({ open, onOpenChange, orderCode, amount, onSuccess }: VietQRDialogProps) {
  const { data, isFetching } = useQuery({
    queryKey: ["vietqr", orderCode, amount],
    queryFn: () => fetchVietQrAction(orderCode, amount),
    enabled: open && Boolean(orderCode) && amount > 0,
    // Luôn hỏi lại server: tài khoản nhận tiền có thể vừa được đổi trong Cấu hình.
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const payment = isFetching ? null : data?.payment ?? null;
  const error = isFetching ? "" : data?.error ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <IconQrcode className="size-5 text-primary" /> Thanh toán chuyển khoản VietQR
          </DialogTitle>
          <DialogDescription>Khách quét mã bằng ứng dụng ngân hàng bất kỳ.</DialogDescription>
        </DialogHeader>

        {isFetching && (
          <p className="flex h-56 items-center justify-center gap-2 text-sm text-muted-foreground">
            <IconLoader2 className="size-4 animate-spin" /> Đang tạo mã...
          </p>
        )}
        {error && <p role="alert" className="rounded-md border border-destructive/50 p-3 text-sm">{error}</p>}
        {payment && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh QR đổi theo từng đơn, không cần tối ưu */}
            <img src={payment.qrUrl} alt="Mã VietQR" className="mx-auto h-auto w-56 rounded-lg border bg-white p-2" />
            <dl className="divide-y rounded-lg bg-muted/40 px-3 py-1 text-sm">
              <DetailRow label="Ngân hàng" value={bankLabel(payment.bankBin)} />
              <DetailRow label="Chủ tài khoản" value={payment.accountName || "Chưa khai"} />
              <DetailRow label="Số tài khoản" value={payment.accountNumber} copyValue={payment.accountNumber} />
              <DetailRow label="Số tiền" value={`${payment.amount.toLocaleString("vi-VN")} đ`} copyValue={String(payment.amount)} />
              <DetailRow label="Nội dung" value={payment.transferContent} copyValue={payment.transferContent} />
            </dl>
            <p className="text-xs text-muted-foreground">
              Chỉ xác nhận khi tiền đã vào tài khoản cửa hàng, không dựa vào ảnh chụp màn hình của khách.
            </p>
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Đóng</Button>
          <Button
            disabled={!payment}
            onClick={() => {
              onSuccess();
              onOpenChange(false);
            }}
          >
            <IconCheck className="size-4" /> Đã nhận được tiền
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
