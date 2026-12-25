"use client";

import * as React from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  closeLedgerMonthAction, deleteLedgerEntryAction, fetchJournalAction, fetchTrialBalanceAction, syncLedgerAction,
  type LedgerActionResult, type LedgerPeriod, type TrialBalanceAmounts,
} from "@/app/actions/ledger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMyProfile } from "@/hooks/use-account";
import { exportToCSV } from "@/lib/export";
import { hasPermission } from "@/lib/permissions";
import { ManualEntryDialog } from "./manual-entry-dialog";

const AMOUNT_COLUMNS: { key: keyof TrialBalanceAmounts; label: string }[] = [
  { key: "dau_no", label: "Đầu kỳ Nợ" },
  { key: "dau_co", label: "Đầu kỳ Có" },
  { key: "ps_no", label: "Phát sinh Nợ" },
  { key: "ps_co", label: "Phát sinh Có" },
  { key: "cuoi_no", label: "Cuối kỳ Nợ" },
  { key: "cuoi_co", label: "Cuối kỳ Có" },
];

const formatAmount = (value: number) => (value === 0 ? "" : value.toLocaleString("vi-VN"));

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

const subscribeNever = () => () => {};

function toPeriod(month: string): LedgerPeriod {
  const [nam, thang] = month.split("-").map(Number);
  return { nam, thang };
}

export default function LedgerPage() {
  const queryClient = useQueryClient();
  const { data: profile } = useMyProfile();
  // Trang được dựng sẵn lúc build nên tháng hiện tại chỉ đọc ở trình duyệt.
  const thisMonth = React.useSyncExternalStore(subscribeNever, currentMonth, () => "");
  const [selectedMonth, setMonth] = React.useState("");
  const month = selectedMonth || thisMonth;
  // Hồ sơ người dùng lưu ở trình duyệt, nên chờ hydrate xong mới hiện nút theo quyền.
  const canPost = thisMonth !== "" && hasPermission(profile, "finance.manage");
  const [account, setAccount] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [warnings, setWarnings] = React.useState<string[]>([]);
  const [isAdding, setIsAdding] = React.useState(false);
  const period = toPeriod(month);
  const accountFilter = /^\d{3,5}$/.test(account) ? account : "";

  const balance = useQuery({ queryKey: ["ledger", "balance", month], queryFn: () => fetchTrialBalanceAction(period), enabled: month !== "" });
  const journal = useQuery({
    queryKey: ["ledger", "journal", month, accountFilter, page],
    queryFn: () => fetchJournalAction(period, page, accountFilter),
    enabled: month !== "",
    placeholderData: keepPreviousData,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["ledger"] });

  const report = (result: LedgerActionResult) => {
    if (!result.success) return void toast.error(result.message);
    toast.success(result.message);
    return refresh();
  };
  const sync = useMutation({
    mutationFn: syncLedgerAction,
    onSuccess: (result) => {
      setWarnings(result.data?.canh_bao ?? []);
      return report(result);
    },
  });
  const close = useMutation({ mutationFn: closeLedgerMonthAction, onSuccess: report });
  const remove = useMutation({ mutationFn: deleteLedgerEntryAction, onSuccess: report });

  const rows = balance.data?.rows ?? [];
  const entries = journal.data?.items ?? [];
  const pageCount = Math.max(1, Math.ceil((journal.data?.total ?? 0) / (journal.data?.limit ?? 50)));

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Sổ cái kế toán</h1>
          <p className="text-sm text-muted-foreground">Ghi sổ kép theo hệ thống tài khoản Thông tư 99/2025/TT-BTC.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="month" aria-label="Kỳ kế toán" className="w-44" value={month}
            onChange={(event) => {
              if (!event.target.value) return;
              setMonth(event.target.value);
              setPage(1);
              setWarnings([]);
            }}
          />
          {canPost && (
            <>
              <Button disabled={sync.isPending} onClick={() => sync.mutate(period)}>
                {sync.isPending ? "Đang hạch toán..." : "Hạch toán từ chứng từ"}
              </Button>
              <Button variant="outline" disabled={close.isPending} onClick={() => close.mutate(period)}>Kết chuyển cuối kỳ</Button>
              <Button variant="outline" onClick={() => setIsAdding(true)}>Bút toán thủ công</Button>
            </>
          )}
        </div>
      </div>

      {warnings.length > 0 && (
        <div role="alert" className="rounded-md border border-amber-500/50 p-3 text-sm">
          <p className="font-medium">Cần kiểm tra</p>
          <ul className="list-disc pl-5">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>
      )}

      <Tabs defaultValue="balance">
        <TabsList>
          <TabsTrigger value="balance">Bảng cân đối phát sinh</TabsTrigger>
          <TabsTrigger value="journal">Nhật ký chung và sổ cái</TabsTrigger>
        </TabsList>

        <TabsContent value="balance">
          <Card>
            <CardContent className="space-y-3 overflow-x-auto">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  {balance.data?.can_ket_chuyen ? "Doanh thu, chi phí của kỳ chưa kết chuyển hết." : ""}
                </p>
                <Button
                  size="sm" variant="outline" disabled={rows.length === 0}
                  onClick={() => exportToCSV(`can-doi-phat-sinh-${month}`, [
                    { key: "tk", label: "Tài khoản" }, { key: "ten", label: "Tên tài khoản" }, ...AMOUNT_COLUMNS,
                  ], rows)}
                >
                  Xuất CSV
                </Button>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>TK</TableHead>
                    <TableHead>Tên tài khoản</TableHead>
                    {AMOUNT_COLUMNS.map((c) => <TableHead key={c.key} className="text-right">{c.label}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                        {balance.isPending ? "Đang tải..." : balance.isError ? balance.error.message : "Chưa có bút toán. Bấm “Hạch toán từ chứng từ” để bắt đầu."}
                      </TableCell>
                    </TableRow>
                  )}
                  {rows.map((row) => (
                    <TableRow key={row.tk}>
                      <TableCell className="font-mono">{row.tk}</TableCell>
                      <TableCell>{row.ten}</TableCell>
                      {AMOUNT_COLUMNS.map((c) => <TableCell key={c.key} className="text-right tabular-nums">{formatAmount(row[c.key])}</TableCell>)}
                    </TableRow>
                  ))}
                </TableBody>
                {balance.data && rows.length > 0 && (
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={2}>Tổng cộng</TableCell>
                      {AMOUNT_COLUMNS.map((c) => (
                        <TableCell key={c.key} className="text-right tabular-nums">{formatAmount(balance.data.tong[c.key])}</TableCell>
                      ))}
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="journal">
          <Card>
            <CardContent className="space-y-3 overflow-x-auto">
              <Input
                aria-label="Lọc theo tài khoản" placeholder="Lọc sổ cái theo tài khoản, ví dụ 131" className="max-w-xs"
                value={account} onChange={(event) => { setAccount(event.target.value.trim()); setPage(1); }}
              />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ngày</TableHead>
                    <TableHead>Chứng từ</TableHead>
                    <TableHead>Diễn giải</TableHead>
                    <TableHead>TK</TableHead>
                    <TableHead className="text-right">Nợ</TableHead>
                    <TableHead className="text-right">Có</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                        {journal.isPending ? "Đang tải..." : journal.isError ? journal.error.message : "Không có bút toán."}
                      </TableCell>
                    </TableRow>
                  )}
                  {entries.map((entry) => entry.lines.map((line, index) => (
                    <TableRow key={`${entry._id}-${index}`}>
                      <TableCell className="text-xs">{index === 0 && new Date(entry.ngay).toLocaleDateString("vi-VN")}</TableCell>
                      <TableCell className="font-mono text-xs">{index === 0 && entry.so_chung_tu}</TableCell>
                      <TableCell className="max-w-72 whitespace-normal text-xs">
                        {index === 0 && entry.dien_giai}
                        {index === 0 && entry.uoc_tinh && <Badge variant="outline" className="ml-1.5">Ước tính</Badge>}
                      </TableCell>
                      <TableCell className="font-mono">{line.tk}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatAmount(line.no)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatAmount(line.co)}</TableCell>
                      <TableCell className="text-right">
                        {index === 0 && canPost && !entry.auto && (
                          <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(entry._id)}>Xóa</Button>
                        )}
                      </TableCell>
                    </TableRow>
                  )))}
                </TableBody>
              </Table>
              <div className="flex items-center justify-end gap-2 text-sm">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</Button>
                <span>Trang {page}/{pageCount}</span>
                <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Sau</Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {isAdding && (
        <ManualEntryDialog
          defaultDate={`${month}-01`}
          onClose={() => setIsAdding(false)}
          onSaved={() => { setIsAdding(false); void refresh(); }}
        />
      )}
    </div>
  );
}
