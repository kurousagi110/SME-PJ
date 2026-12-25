import bcrypt from "bcrypt";
import type { MongoClient } from "mongodb";
import logger from "./utils/logger.js";
import { buildPhongBanDocs, buildUserDocs, seedIfEmpty } from "./seed.js";

const MIN_ADMIN_PASSWORD_LENGTH = 12;

/**
 * Chuẩn bị dữ liệu khi khởi động.
 *  - Production: KHÔNG nạp dữ liệu mẫu, không xóa gì. Nếu chưa có tài khoản nào thì tạo đúng một admin
 *    với mật khẩu lấy từ INITIAL_ADMIN_PASSWORD.
 *  - Môi trường khác: nạp dữ liệu mẫu nếu database hoàn toàn trống.
 */
export async function prepareInitialData(client: MongoClient): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    await createInitialAdmin(client);
    return;
  }
  await seedIfEmpty(client);
}

export async function createInitialAdmin(client: MongoClient): Promise<boolean> {
  const db = client.db(process.env.SME_DB_NAME || process.env.DB_NAME);
  if ((await db.collection("users").countDocuments({}, { limit: 1 })) > 0) return false;

  const password = process.env.INITIAL_ADMIN_PASSWORD || "";
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    logger.error(
      `Chưa có tài khoản nào. Đặt INITIAL_ADMIN_PASSWORD (tối thiểu ${MIN_ADMIN_PASSWORD_LENGTH} ký tự) rồi khởi động lại để tạo tài khoản "admin".`
    );
    return false;
  }

  if ((await db.collection("phongban_chucvu").countDocuments({}, { limit: 1 })) === 0) {
    await db.collection("phongban_chucvu").insertMany(buildPhongBanDocs());
  }
  const [admin] = buildUserDocs(await bcrypt.hash(password, 12));
  await db.collection("users").insertOne({ ...admin, ho_ten: "Quản trị hệ thống" });
  logger.info('Đã tạo tài khoản "admin". Hãy đăng nhập, bật 2FA và xóa INITIAL_ADMIN_PASSWORD khỏi môi trường.');
  return true;
}
