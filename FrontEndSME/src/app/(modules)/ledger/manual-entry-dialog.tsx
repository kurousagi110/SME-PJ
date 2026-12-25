"use client";

import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { createLedgerEntryAction, fetchLedgerAccountsAction } from "@/app/actions/ledger";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface DraftLine {
  tk: string;
  no: string;
  co: string;
}

const EMPTY_LINE: DraftLine = { tk: "", no: "", co: "" };
const toAmount = (value: string) => Number(value) || 0;

interface ManualEntryDialogProps {
  defaultDate: string;
  onClose: () => void;
  onSaved: () => void;
}

export function ManualEntryDialog({ defaultDate, onClose, onSaved }: ManualEntryDialogProps) {
  const [date, setDate] = React.useState(defaultDate);
  const [description, setDescription] = React.useState("");
  const [lines, setLines] = React.useState<DraftLine[]>([EMPTY_LINE, EMPTY_LINE]);
  const { data: accounts = [] } = useQuery({
    queryKey: ["ledger", "accounts"], queryFn: () => fetchLedgerAccountsAction(), staleTime: Infinity,
  });

  const totalDebit = lines.reduce((sum, line) => sum + toAmount(line.no), 0);
  const totalCredit = lines.reduce((sum, line) => sum + toAmount(line.co), 0);
  const isBalanced = totalDebit > 0 && totalDebit === totalCredit;

  const save = useMutation({
    mutationFn: createLedgerEntryAction,
    onSuccess: (result) => {
      if (!result.success) return void toast.error(result.message);
      toast.success(result.message);
      onSaved();
    },
  });

  const update = (index: number, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bút toán thủ công</DialogTitle>
          <DialogDescription>
            Dùng cho số dư đầu kỳ, góp vốn, mua tài sản cố định, thuế TNDN, phân bổ giá thành và các điều chỉnh.
          </DialogDescription>
        </DialogHeader>
        <form
          id="manual-entry"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({
              ngay: date,
              dien_giai: description,
              lines: lines.filter((l) => l.tk).map((l) => ({ tk: l.tk.trim(), no: toAmount(l.no), co: toAmount(l.co) })),
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="entry-date">Ngày</Label>
              <Input id="entry-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="entry-description">Diễn giải</Label>
              <Input id="entry-description" required value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
          </div>
          <datalist id="ledger-accounts">
            {accounts.filter((a) => a.chi_tiet).map((a) => <option key={a.tk} value={a.tk}>{a.ten}</option>)}
          </datalist>
          {lines.map((line, index) => (
            <div key={index} className="grid grid-cols-3 gap-2">
              <Input
                aria-label={`Tài khoản dòng ${index + 1}`} list="ledger-accounts" placeholder="Tài khoản"
                value={line.tk} onChange={(e) => update(index, { tk: e.target.value })}
              />
              <Input
                aria-label={`Nợ dòng ${index + 1}`} type="number" min={0} step={1} placeholder="Nợ"
                value={line.no} onChange={(e) => update(index, { no: e.target.value, co: "" })}
              />
              <Input
                aria-label={`Có dòng ${index + 1}`} type="number" min={0} step={1} placeholder="Có"
                value={line.co} onChange={(e) => update(index, { co: e.target.value, no: "" })}
              />
            </div>
          ))}
          <div className="flex items-center justify-between text-sm">
            <Button type="button" variant="outline" size="sm" onClick={() => setLines((prev) => [...prev, EMPTY_LINE])}>Thêm dòng</Button>
            <span className="tabular-nums">
              Nợ {totalDebit.toLocaleString("vi-VN")} · Có {totalCredit.toLocaleString("vi-VN")}
              {!isBalanced && totalDebit + totalCredit > 0 && " · chưa cân"}
            </span>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Đóng</Button>
          <Button type="submit" form="manual-entry" disabled={!isBalanced || save.isPending}>Ghi sổ</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
