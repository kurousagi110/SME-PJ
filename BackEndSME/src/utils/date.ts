/**
 * Khóa ngày "YYYY-MM-DD" theo múi giờ của tiến trình (TZ=Asia/Ho_Chi_Minh trong Docker).
 * Không dùng toISOString() vì hàm đó luôn trả ngày UTC, lệch 1 ngày trong khung 00:00–07:00 giờ VN.
 */
export function toLocalDateKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
