import { z } from "zod";
import { isPostableAccount } from "../config/chartOfAccounts.js";
import { isBalanced } from "../utils/ledgerRules.js";

const amount = z.number().int("Số tiền phải là số nguyên").min(0).max(1e14);

export const periodSchema = z.object({
  nam: z.coerce.number().int().min(2020).max(2100),
  thang: z.coerce.number().int().min(1).max(12),
});

export const journalQuerySchema = periodSchema.extend({
  tk: z.string().regex(/^\d{3,5}$/, "Mã tài khoản không hợp lệ").optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const manualEntrySchema = z.object({
  ngay: z.iso.date("Ngày phải có dạng YYYY-MM-DD"),
  so_chung_tu: z.string().trim().max(50).optional(),
  dien_giai: z.string().trim().min(1, "Nhập diễn giải").max(500),
  lines: z
    .array(
      z
        .object({
          tk: z.string().refine(isPostableAccount, "Tài khoản không có trong Thông tư 99 hoặc còn tài khoản chi tiết"),
          no: amount.default(0),
          co: amount.default(0),
        })
        .refine((line) => (line.no > 0) !== (line.co > 0), "Mỗi dòng chỉ ghi Nợ hoặc Có")
    )
    .min(2, "Cần ít nhất 2 dòng")
    .max(100)
    .refine((lines) => isBalanced(lines), "Tổng Nợ phải bằng tổng Có"),
});

export type ManualEntryInput = z.infer<typeof manualEntrySchema>;
