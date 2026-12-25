import type { ClientSession, MongoClient } from "mongodb";

const STANDALONE_ERROR = "Transaction numbers are only allowed";

/**
 * Chạy `work` trong một MongoDB transaction. Driver có thể gọi lại `work` khi gặp xung đột ghi,
 * nên `work` chỉ được thao tác DB, không gửi thông báo hay gọi API ngoài.
 *
 * MongoDB standalone (máy dev không bật replica set) không hỗ trợ transaction và báo lỗi ngay ở
 * lệnh đầu tiên, khi chưa ghi gì; khi đó chạy lại không có session.
 */
export async function runInTransaction<TResult>(
  client: MongoClient,
  work: (session: ClientSession | undefined) => Promise<TResult>
): Promise<TResult> {
  const session = client.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes(STANDALONE_ERROR)) {
      return work(undefined);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
