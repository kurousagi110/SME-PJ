"use server";

import { http } from "@/lib/http";

export interface LedgerPeriod {
  nam: number;
  thang: number;
}

export interface LedgerLine {
  tk: string;
  no: number;
  co: number;
}

export interface LedgerEntry {
  _id: string;
  ngay: string;
  loai: string;
  so_chung_tu: string;
  dien_giai: string;
  lines: LedgerLine[];
  uoc_tinh: boolean;
  auto: boolean;
}

export interface TrialBalanceAmounts {
  dau_no: number;
  dau_co: number;
  ps_no: number;
  ps_co: number;
  cuoi_no: number;
  cuoi_co: number;
}

export interface TrialBalance {
  rows: (TrialBalanceAmounts & { tk: string; ten: string })[];
  tong: TrialBalanceAmounts;
  can_ket_chuyen: boolean;
}

export interface LedgerAccount {
  tk: string;
  ten: string;
  chi_tiet: boolean;
}

export interface LedgerActionResult<TData = unknown> {
  success: boolean;
  message: string;
  data?: TData;
}

async function run<TData>(request: () => Promise<{ message: string; data: TData }>): Promise<LedgerActionResult<TData>> {
  try {
    const res = await request();
    return { success: true, message: res.message, data: res.data };
  } catch (err: unknown) {
    return { success: false, message: err instanceof Error ? err.message : "Không thực hiện được" };
  }
}

export async function fetchTrialBalanceAction({ nam, thang }: LedgerPeriod): Promise<TrialBalance> {
  const res = await http.get<{ data: TrialBalance }>(`/ledger/trial-balance?nam=${nam}&thang=${thang}`);
  return res.data;
}

export async function fetchJournalAction(
  { nam, thang }: LedgerPeriod,
  page: number,
  account: string
): Promise<{ items: LedgerEntry[]; total: number; limit: number }> {
  const query = new URLSearchParams({ nam: String(nam), thang: String(thang), page: String(page) });
  if (account) query.set("tk", account);
  const res = await http.get<{ data: { items: LedgerEntry[]; total: number; limit: number } }>(`/ledger/journal?${query}`);
  return res.data;
}

export async function fetchLedgerAccountsAction(): Promise<LedgerAccount[]> {
  const res = await http.get<{ data: { items: LedgerAccount[] } }>("/ledger/accounts");
  return res.data.items;
}

export async function syncLedgerAction(period: LedgerPeriod): Promise<LedgerActionResult<{ canh_bao: string[] }>> {
  return run(() => http.post("/ledger/sync", period));
}

export async function closeLedgerMonthAction(period: LedgerPeriod): Promise<LedgerActionResult> {
  return run(() => http.post("/ledger/close-month", period));
}

export async function createLedgerEntryAction(payload: {
  ngay: string;
  dien_giai: string;
  lines: LedgerLine[];
}): Promise<LedgerActionResult> {
  return run(() => http.post("/ledger/entries", payload));
}

export async function deleteLedgerEntryAction(id: string): Promise<LedgerActionResult> {
  return run(() => http.delete(`/ledger/entries/${encodeURIComponent(id)}`));
}
