import { z } from "zod";

const dateText = z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), "Ngày không hợp lệ");

export const closePeriodSchema = z
  .object({
    ky: z.string().trim().min(1).max(40),
    tu_ngay: dateText,
    den_ngay: dateText,
    ghi_chu: z.string().trim().max(1000).optional(),
  })
  .refine((v) => Date.parse(v.tu_ngay) <= Date.parse(v.den_ngay), {
    path: ["den_ngay"],
    message: "Phải sau hoặc bằng ngày bắt đầu",
  });
