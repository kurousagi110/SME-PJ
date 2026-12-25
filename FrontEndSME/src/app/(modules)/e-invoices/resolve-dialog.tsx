"use client";

import * as React from "react";
import type { EInvoiceItem, ResolveInvoicePayload } from "@/app/actions/einvoice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ResolveDialogProps {
  invoice: EInvoiceItem;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: ResolveInvoicePayload) => void;
}

export function ResolveDialog({ invoice, isSubmitting, onClose, onSubmit }: ResolveDialogProps) {
  const [invoiceNumber, setInvoiceNumber] = React.useState("");
  const [note, setNote] = React.useState("");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Đối chiếu hóa đơn đơn {invoice.ma_dh}</DialogTitle>
          <DialogDescription>
            Mở trang của nhà cung cấp, tìm hóa đơn {invoice.total.toLocaleString("vi-VN")} đ của {invoice.buyer}, rồi chọn kết quả bên dưới.
          </DialogDescription>
        </DialogHeader>
        {invoice.error && <p className="text-sm text-muted-foreground">Lỗi ghi nhận: {invoice.error}</p>}
        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="invoice-number">Số hóa đơn (nếu hãng đã phát hành)</Label>
            <Input id="invoice-number" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="resolve-note">Căn cứ xác nhận</Label>
            <Input id="resolve-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={isSubmitting || !note.trim() || Boolean(invoiceNumber.trim())}
            onClick={() => onSubmit({ outcome: "not_issued", note })}
          >
            Hãng chưa phát hành, cho gửi lại
          </Button>
          <Button
            disabled={isSubmitting || !invoiceNumber.trim()}
            onClick={() => onSubmit({ outcome: "issued", invoiceNumber, note })}
          >
            Đã phát hành
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
