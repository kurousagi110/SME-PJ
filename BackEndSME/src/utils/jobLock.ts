import type { Collection } from "mongodb";
import { getDB } from "../config/database.js";

interface JobRunDoc {
  _id: string;
  created_at: Date;
}

const runsCol = (): Collection<JobRunDoc> => getDB().collection("job_runs");
const RETENTION_SECONDS = 7 * 86_400;

export async function ensureJobLockIndexes(): Promise<void> {
  await runsCol().createIndex({ created_at: 1 }, { expireAfterSeconds: RETENTION_SECONDS });
}

/**
 * Giành quyền chạy một lượt của tác vụ định kỳ. Khóa chính trùng nghĩa là lượt này đã chạy ở server khác
 * hoặc trước khi khởi động lại, nên không gửi báo cáo hay tạo đơn mua hai lần.
 * @param slot Khóa của lượt chạy, ví dụ "2026-12-25" hoặc số thứ tự khoảng thời gian.
 */
export async function claimJobRun(jobKey: string, slot: string): Promise<boolean> {
  try {
    await runsCol().insertOne({ _id: `${jobKey}:${slot}`, created_at: new Date() });
    return true;
  } catch (err: unknown) {
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}
