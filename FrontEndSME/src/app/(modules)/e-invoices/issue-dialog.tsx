"use client";

import * as React from "react";
import type { IssueInvoicePayload, PendingOrder } from "@/app/actions/einvoice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const VAT_OPTIONS = [
  { value: "10", label: "10%" },
  { value: "8", label: "8% (đến hết 31/12/2026)" },
  { value: "5", label: "5%" },
  { value: "0", label: "0%" },
  { value: "-1", label: "Không chịu thuế" },
] as const;

/** Để server chọn thuế suất theo ngày giao hàng của đơn. */
const AUTO_RATE = "auto";
const autoRateLabel = (rate: number): string => {
  if (rate === 8) return "Tự động: 8%, hàng giao từ 01/01/2027 là 10%";
  return rate === -1 ? "Tự động: không chịu thuế" : `Tự động: ${rate}%`;
};

interface IssueDialogProps {
  order: PendingOrder;
  isLive: boolean;
  defaultTaxRate: number;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: IssueInvoicePayload) => void;
}

export function IssueDialog({ order, isLive, defaultTaxRate, isSubmitting, onClose, onSubmit }: IssueDialogProps) {
  const [buyer, setBuyer] = React.useState<Partial<IssueInvoicePayload["buyer"]>>({ name: order.khach_hang_ten ?? "" });
  const [taxRate, setTaxRate] = React.useState(AUTO_RATE);
  const hasOrderTax = (order.thue_tien ?? 0) > 0;

  const field = (key: keyof IssueInvoicePayload["buyer"], label: string, placeholder = "") => (
    <div className="space-y-1.5">
      <Label htmlFor={`buyer-${key}`}>{label}</Label>
      <Input
        id={`buyer-${key}`}
        placeholder={placeholder}
        value={buyer[key] ?? ""}
        onChange={(event) => setBuyer((prev) => ({ ...prev, [key]: event.target.value }))}
      />
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isLive ? "Phát hành hóa đơn" : "Xem trước hóa đơn"} cho đơn {order.ma_dh}</DialogTitle>
          <DialogDescription>
            Tổng thanh toán {order.tong_tien.toLocaleString("vi-VN")} đ.{" "}
            {isLive ? "Hóa đơn đã phát hành không thu hồi được tại đây." : "Đang ở chế độ xem trước, chưa gửi cơ quan thuế."}
          </DialogDescription>
        </DialogHeader>
        <form
          id="issue-invoice"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            // Ô không nhập thì bỏ qua để hệ thống lấy từ hồ sơ khách hàng.
            const filled = Object.fromEntries(Object.entries(buyer).filter(([, value]) => value?.trim()));
            onSubmit({ taxRate: taxRate === AUTO_RATE ? undefined : Number(taxRate), buyer: filled as IssueInvoicePayload["buyer"] });
          }}
        >
          {field("name", "Tên người mua / đơn vị")}
          {field("taxCode", "Mã số thuế", "Để trống: lấy từ hồ sơ khách hàng")}
          {field("address", "Địa chỉ", "Để trống: lấy từ hồ sơ khách hàng")}
          {field("email", "Email nhận hóa đơn", "Để trống: lấy từ hồ sơ khách hàng")}
          <div className="space-y-1.5">
            <Label htmlFor="tax-rate">Thuế suất GTGT</Label>
            {hasOrderTax ? (
              <p className="text-sm text-muted-foreground">
                Dùng thuế đã tính trên đơn: {(order.thue_tien ?? 0).toLocaleString("vi-VN")} đ
              </p>
            ) : (
              <>
                <Select value={taxRate} onValueChange={setTaxRate}>
                  <SelectTrigger id="tax-rate"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO_RATE}>{autoRateLabel(defaultTaxRate)}</SelectItem>
                    {VAT_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Đơn chưa tính thuế: giá bán được coi là đã gồm thuế.</p>
              </>
            )}
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Đóng</Button>
          <Button type="submit" form="issue-invoice" disabled={isSubmitting}>
            {isSubmitting ? "Đang gửi..." : isLive ? "Phát hành" : "Tạo bản xem trước"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
