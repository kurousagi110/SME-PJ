// @ts-nocheck — Pending incremental strict-type hardening
import { ObjectId } from "mongodb";
import crypto from "node:crypto";
import logger from "../utils/logger.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { escapeRegex } from "../utils/escapeRegex.js";
import { hashRefreshToken, verifyHmacRefreshTokenHash } from "../utils/securityHelpers.js";
import { ROLE_DEFINITIONS } from "../utils/permissions.js";
import {
  generateTotpSecret,
  verifyTotp,
  buildOtpAuthUri,
  encryptTotpSecret,
  decryptTotpSecret,
  generateRecoveryCodes,
  normalizeRecoveryCode,
} from "../utils/totp.js";

const SAFE_USER_PROJECTION = {
  mat_khau: 0,
  tokens: 0,
  two_factor_secret: 0,
  two_factor_pending_secret: 0,
  two_factor_recovery_codes: 0,
};

let users;

const getAccessExpires = () => process.env.ACCESS_EXPIRES || "1h";
const getRefreshExpires = () => process.env.REFRESH_EXPIRES || "7d";
const SALT_ROUNDS = 12;

/**
 * Dẫn xuất khóa ký riêng cho tempToken 2FA để không bao giờ dùng được như accessToken.
 */
function getTwoFaChallengeKey() {
  return crypto
    .createHmac("sha256", String(process.env.JWT_SECRET || ""))
    .update("sme_2fa_challenge_v1")
    .digest("hex");
}

export default class UsersDAO {
  static async injectDB(conn) {
    if (users) return;
    const dbName = process.env.SME_DB_NAME || process.env.DB_NAME;
    if (!dbName) throw new Error("UsersDAO.injectDB: missing SME_DB_NAME env var");
    try {
      users = await conn.db(dbName).collection("users");
      await users.createIndex({ tai_khoan: 1 }, { unique: true });
      await users.createIndex({ ho_ten: "text" });
      await users.createIndex({ trang_thai: 1 });
    } catch (e) {
      logger.error("Unable to establish a collection handle in usersDAO", { error: e.message });
    }
  }



  /* =============== JWT helpers =============== */
  static _signAccessToken(uid, role = null) {
    // role: {ten, heSoluong} hoặc null
    return jwt.sign({ uid, role }, process.env.JWT_SECRET, { expiresIn: getAccessExpires() });
  }
  static _signRefreshToken(uid, role = null) {
    return jwt.sign({ uid, role }, process.env.JWT_REFRESH_SECRET, { expiresIn: getRefreshExpires() });
  }
  static _hashRefreshToken(refreshToken) {
    return hashRefreshToken(refreshToken);
  }
  static async _verifyRefreshTokenHash(refreshToken, storedHash) {
    const hmacMatch = verifyHmacRefreshTokenHash(refreshToken, storedHash);
    if (hmacMatch !== null) return hmacMatch;
    // Tương thích ngược với các token cũ đã lưu bằng bcrypt trước bản vá
    return bcrypt.compare(refreshToken, storedHash);
  }
  static async _storeRefreshToken(userId, refreshToken) {
    const hashed = this._hashRefreshToken(refreshToken);
    return users.updateOne(
      { _id: new ObjectId(userId) },
      {
        $push: {
          tokens: {
            $each: [{ _id: new ObjectId(), hashed, createdAt: new Date() }],
            $slice: -10,
          },
        },
        $set: { updateAt: new Date() },
      }
    );
  }
  static async _hasRefreshToken(user, refreshToken) {
    for (const t of user?.tokens || []) {
      if (await this._verifyRefreshTokenHash(refreshToken, t.hashed)) return true;
    }
    return false;
  }

  static async getUserById(id) {
    try {
      if (!ObjectId.isValid(id)) return { error: new Error("Invalid user id") };
      const user = await users.findOne(
        { _id: new ObjectId(id) },
        { projection: SAFE_USER_PROJECTION }
      );
      if (!user) return { error: new Error("User not found") };
      return user;
    } catch (e) {
      logger.error("getUserById error", { error: e.message });
      return { error: e };
    }
  }

  /* =============== User CRUD =============== */
  static async registerUser(
    ho_ten,
    ngay_sinh,
    tai_khoan,
    password,
    chuc_vu,
    phong_ban,
    roleInput = "user",
    quyenHanInput = []
  ) {
    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

    // chuẩn hóa: nếu truyền gì khác object thì thành null
    const role = chuc_vu && typeof chuc_vu === "object" ? {
      ten: chuc_vu.ten || "",
      mo_ta: chuc_vu.mo_ta || "",
      heSoluong: chuc_vu.heSoluong ?? null,
      ...(chuc_vu.role_code ? { role_code: chuc_vu.role_code } : {}),
      ...(Array.isArray(chuc_vu.quyen_han) ? { quyen_han: chuc_vu.quyen_han } : {}),
    } : null;

    const dept = phong_ban && typeof phong_ban === "object" ? {
      ten: phong_ban.ten || "",
      mo_ta: phong_ban.mo_ta || "",
    } : null;

    const safeRole = ROLE_DEFINITIONS[String(roleInput || "user").toLowerCase()]
      ? String(roleInput).toLowerCase()
      : "user";
    const safeQuyenHan = Array.isArray(quyenHanInput)
      ? [...new Set(quyenHanInput.map((q) => String(q).trim()).filter(Boolean))]
      : [];

    const doc = {
      ho_ten,
      ngay_sinh,
      tai_khoan,
      mat_khau: hashedPassword,
      role: safeRole,
      quyen_han: safeQuyenHan,
      trang_thai: 1,
      chuc_vu: role,       // <- object hoặc null
      phong_ban: dept,     // <- object hoặc null
      tokens: [],          // refresh tokens (hash)
      updateAt: new Date(),
      createAt: new Date(),
    };

    try {
      const check = await users.findOne({ tai_khoan: doc.tai_khoan });
      if (check) {
        // SECURITY: register is public. If the account already exists — even
        // soft-deleted (trang_thai === 0) — we MUST refuse rather than
        // overwrite password / role / department. Otherwise an attacker can
        // take over any account by POSTing /register with the victim's
        // tai_khoan + a new password.
        return { error: new Error("Tài khoản đã tồn tại") };
      }
      const res = await users.insertOne(doc);
      return { insertedId: res.insertedId };
    } catch (e) {
      if (e?.code === 11000) return { error: new Error("Tài khoản đã tồn tại") };
      logger.error("Unable to register user", { error: e.message });
      return { error: e };
    }
  }



  static async getMyUser(id, { includeSensitive = false } = {}) {
    try {
      const projection = includeSensitive ? {} : SAFE_USER_PROJECTION;
      const user = await users.findOne({ _id: new ObjectId(id) }, { projection });
      if (!user) return { error: new Error("User not found") };
      return user;
    } catch (e) {
      logger.error("getMyUser error", { error: e.message });
      return { error: e };
    }
  }



  static async findUsers({
    q = "",
    page = 1,
    limit = 20,
    trang_thai,
    phong_ban,
    chuc_vu,
  } = {}) {
    const filter = {};

    // SECURITY: escape regex metacharacters before passing to MongoDB.
    // Without this, a search like ?q=.*.*.*.*.*(a+)+$ causes ReDoS on
    // the mongod event loop, or a full scan via regex injection.
    if (q) {
      const safe = escapeRegex(q);
      filter.$or = [
        { ho_ten: { $regex: safe, $options: "i" } },
        { tai_khoan: { $regex: safe, $options: "i" } },
      ];
    }

    // filter trạng thái
    if (typeof trang_thai === "number") {
      filter.trang_thai = trang_thai;
    }

    // filter theo phòng ban (tên)
    if (phong_ban && phong_ban.trim()) {
      filter["phong_ban.ten"] = { $regex: escapeRegex(phong_ban.trim()), $options: "i" };
    }

    // filter theo chức vụ (tên)
    if (chuc_vu && chuc_vu.trim()) {
      filter["chuc_vu.ten"] = { $regex: escapeRegex(chuc_vu.trim()), $options: "i" };
    }

    const skip = Math.max(0, (Number(page) - 1) * Number(limit));
    // SECURITY: Cap page size to prevent OOM via ?limit=99999999.
    const safeLimit = Math.min(Math.max(1, Number(limit) || 20), 100);
    const projection = SAFE_USER_PROJECTION;

    const [items, total] = await Promise.all([
      users
        .find(filter, { projection })
        .skip(skip)
        .limit(safeLimit)
        .toArray(),
      users.countDocuments(filter),
    ]);

    return {
      items,
      page: Number(page),
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit) || 1,
    };
  }

  static async softDeleteUser(id) {
    try {
      return await users.updateOne({ _id: new ObjectId(id) }, { $set: { trang_thai: 0, updateAt: new Date() } });
    } catch (e) {
      logger.error("softDeleteUser error", { error: e.message }); return { error: e };
    }
  }
  static async restoreUser(id) {
    try {
      return await users.updateOne({ _id: new ObjectId(id) }, { $set: { trang_thai: 1, updateAt: new Date() } });
    } catch (e) {
      logger.error("restoreUser error", { error: e.message }); return { error: e };
    }
  }


  /* =============== Chức vụ / Phòng ban / Role (object) =============== */
  // set/overwrite chức vụ
  static async setChucVu(
    id_user,
    { ten = "", mo_ta = "", heSoluong = null, role_code = undefined, quyen_han = undefined } = {}
  ) {
    try {
      const chucVuObj = { ten, mo_ta, heSoluong };
      if (role_code !== undefined) chucVuObj.role_code = role_code;
      if (Array.isArray(quyen_han)) chucVuObj.quyen_han = quyen_han;

      return await users.updateOne(
        { _id: new ObjectId(id_user) },
        { $set: { chuc_vu: chucVuObj, updateAt: new Date() } }
      );
    } catch (e) {
      logger.error("setChucVu error", { error: e.message }); return { error: e };
    }
  }

  static async setUserRole(id_user, { role = "user", quyen_han } = {}) {
    try {
      const safeRole = ROLE_DEFINITIONS[String(role || "user").toLowerCase()]
        ? String(role).toLowerCase()
        : "user";
      const $set = { role: safeRole, updateAt: new Date() };
      if (Array.isArray(quyen_han)) {
        $set.quyen_han = [...new Set(quyen_han.map((q) => String(q).trim()).filter(Boolean))];
      }
      return await users.updateOne({ _id: new ObjectId(id_user) }, { $set });
    } catch (e) {
      logger.error("setUserRole error", { error: e.message });
      return { error: e };
    }
  }


  // update một phần trường của chức vụ (không ghi đè toàn bộ)
  static async updateChucVu(id_user, payload = {}) {
    const allowed = ["ten", "mo_ta", "heSoluong"];
    const $set = {};
    for (const k of allowed) if (payload[k] !== undefined) $set[`chuc_vu.${k}`] = payload[k];
    if (!Object.keys($set).length) return { error: new Error("No valid fields") };
    $set.updateAt = new Date();
    try {
      return await users.updateOne({ _id: new ObjectId(id_user) }, { $set });
    } catch (e) {
      logger.error("updateChucVu error", { error: e.message }); return { error: e };
    }
  }


  static async clearChucVu(id_user) {
    try {
      return await users.updateOne(
        { _id: new ObjectId(id_user) },
        { $unset: { chuc_vu: "" }, $set: { updateAt: new Date() } }
      );
    } catch (e) {
      logger.error("clearChucVu error", { error: e.message }); return { error: e };
    }
  }


  static async setPhongBan(id_user, { ten = "", mo_ta = "" } = {}) {
    try {
      return await users.updateOne(
        { _id: new ObjectId(id_user) },
        { $set: { phong_ban: { ten, mo_ta }, updateAt: new Date() } }
      );
    } catch (e) {
      logger.error("setPhongBan error", { error: e.message }); return { error: e };
    }
  }


  static async updatePhongBan(id_user, payload = {}) {
    const allowed = ["ten", "mo_ta"];
    const $set = {};
    for (const k of allowed) if (payload[k] !== undefined) $set[`phong_ban.${k}`] = payload[k];
    if (!Object.keys($set).length) return { error: new Error("No valid fields") };
    $set.updateAt = new Date();
    try {
      return await users.updateOne({ _id: new ObjectId(id_user) }, { $set });
    } catch (e) {
      logger.error("updatePhongBan error", { error: e.message }); return { error: e };
    }
  }


  static async clearPhongBan(id_user) {
    try {
      return await users.updateOne(
        { _id: new ObjectId(id_user) },
        { $unset: { phong_ban: "" }, $set: { updateAt: new Date() } }
      );
    } catch (e) {
      logger.error("clearPhongBan error", { error: e.message }); return { error: e };
    }
  }



  /* =============== Auth flows =============== */
  static async loginUser(tai_khoan, password) {
    try {
      // Phase 5: unified error message chống user enumeration.
      // Cả "user không tồn tại", "user bị khoá", "sai password" → cùng 1 message.
      // Phân biệt chỉ log nội bộ để debug.
      const GENERIC_MSG = "Sai tài khoản hoặc mật khẩu";

      const user = await users.findOne({ tai_khoan, trang_thai: 1 });
      if (!user) {
        // vẫn chạy bcrypt.compare để tránh timing attack đoán user tồn tại
        await bcrypt.compare(password, "$2b$12$invalidhashtopreventtimingattacks00000000000000000");
        throw new Error(GENERIC_MSG);
      }

      const ok = await bcrypt.compare(password, user.mat_khau);
      if (!ok) throw new Error(GENERIC_MSG);

      // Nếu tài khoản đã bật 2FA (TOTP), trả về tempToken ký bằng khóa riêng (không có uid)
      if (user.two_factor_enabled && user.two_factor_secret) {
        const tempToken = jwt.sign(
          { pendingUid: user._id.toString(), purpose: "2fa_challenge" },
          getTwoFaChallengeKey(),
          { expiresIn: "5m" }
        );
        return { requires2fa: true, tempToken };
      }

      // vì là object nên role đơn giản
      const role = user.chuc_vu
        ? { ten: user.chuc_vu.ten || "", heSoluong: user.chuc_vu.heSoluong ?? null }
        : null;

      const accessToken = this._signAccessToken(user._id.toString(), role);
      const refreshToken = this._signRefreshToken(user._id.toString(), role);
      await this._storeRefreshToken(user._id, refreshToken);

      return { userId: user._id, accessToken, refreshToken };
    } catch (e) {
      logger.error("Unable to login user", { error: e.message });
      return { error: e };
    }
  }

  static async _verifyTotpOrRecovery(user, code) {
    const secret = decryptTotpSecret(user.two_factor_secret);
    if (verifyTotp(secret, code, { window: 1 })) {
      return { ok: true, usedRecoveryCode: false, matchedEntryId: null };
    }

    const normalized = normalizeRecoveryCode(code);
    for (const entry of user.two_factor_recovery_codes || []) {
      // eslint-disable-next-line no-await-in-loop
      if (await bcrypt.compare(normalized, entry.hashed)) {
        return { ok: true, usedRecoveryCode: true, matchedEntryId: entry.id };
      }
    }
    return { ok: false, usedRecoveryCode: false, matchedEntryId: null };
  }

  static async verifyTwoFactorLogin(tempToken, code) {
    try {
      if (!tempToken || !code) throw new Error("Thiếu tempToken hoặc mã OTP");
      const decoded = jwt.verify(tempToken, getTwoFaChallengeKey());
      if (decoded?.purpose !== "2fa_challenge" || !ObjectId.isValid(decoded?.pendingUid)) {
        throw new Error("Phiên xác thực 2FA không hợp lệ hoặc đã hết hạn");
      }

      const user = await users.findOne({ _id: new ObjectId(decoded.pendingUid), trang_thai: 1 });
      if (!user || !user.two_factor_enabled || !user.two_factor_secret) {
        throw new Error("Tài khoản chưa kích hoạt 2FA");
      }

      const check = await this._verifyTotpOrRecovery(user, code);
      if (!check.ok) {
        throw new Error("Mã OTP hoặc mã khôi phục không chính xác");
      }

      if (check.usedRecoveryCode && check.matchedEntryId) {
        // Xóa atomic mã khôi phục đã sử dụng để chống dùng lại
        const pulled = await users.findOneAndUpdate(
          { _id: user._id, "two_factor_recovery_codes.id": check.matchedEntryId },
          { $pull: { two_factor_recovery_codes: { id: check.matchedEntryId } }, $set: { updateAt: new Date() } }
        );
        if (!pulled) {
          throw new Error("Mã khôi phục đã được sử dụng");
        }
      }

      const role = user.chuc_vu
        ? { ten: user.chuc_vu.ten || "", heSoluong: user.chuc_vu.heSoluong ?? null }
        : null;

      const accessToken = this._signAccessToken(user._id.toString(), role);
      const refreshToken = this._signRefreshToken(user._id.toString(), role);
      await this._storeRefreshToken(user._id, refreshToken);

      return { userId: user._id, accessToken, refreshToken, usedRecoveryCode: check.usedRecoveryCode };
    } catch (e) {
      logger.error("verifyTwoFactorLogin error", { error: e.message });
      return { error: e };
    }
  }

  static async setupTwoFactor(userId) {
    try {
      if (!ObjectId.isValid(userId)) throw new Error("Invalid userId");
      const user = await users.findOne({ _id: new ObjectId(userId), trang_thai: 1 });
      if (!user) throw new Error("User not found");

      const secret = generateTotpSecret(20);
      const encrypted = encryptTotpSecret(secret);
      await users.updateOne(
        { _id: user._id },
        { $set: { two_factor_pending_secret: encrypted, updateAt: new Date() } }
      );

      const otpauthUri = buildOtpAuthUri({
        secret,
        accountName: user.tai_khoan || user.ho_ten || "user",
        issuer: "SME ERP",
      });

      return { secret, otpauthUri };
    } catch (e) {
      logger.error("setupTwoFactor error", { error: e.message });
      return { error: e };
    }
  }

  static async enableTwoFactor(userId, code) {
    try {
      if (!ObjectId.isValid(userId)) throw new Error("Invalid userId");
      const user = await users.findOne({ _id: new ObjectId(userId), trang_thai: 1 });
      if (!user || !user.two_factor_pending_secret) {
        throw new Error("Vui lòng khởi tạo thiết lập 2FA trước");
      }

      const secret = decryptTotpSecret(user.two_factor_pending_secret);
      if (!verifyTotp(secret, code, { window: 1 })) {
        throw new Error("Mã OTP xác nhận không chính xác");
      }

      const recoveryCodes = generateRecoveryCodes(8);
      const hashedCodes = await Promise.all(
        recoveryCodes.map(async (c) => ({
          id: new ObjectId().toString(),
          hashed: await bcrypt.hash(normalizeRecoveryCode(c), 10),
        }))
      );

      await users.updateOne(
        { _id: user._id },
        {
          $set: {
            two_factor_enabled: true,
            two_factor_secret: user.two_factor_pending_secret,
            two_factor_recovery_codes: hashedCodes,
            two_factor_enabled_at: new Date(),
            updateAt: new Date(),
          },
          $unset: { two_factor_pending_secret: "" },
        }
      );

      return { enabled: true, recoveryCodes };
    } catch (e) {
      logger.error("enableTwoFactor error", { error: e.message });
      return { error: e };
    }
  }

  static async disableTwoFactor(userId, password, code) {
    try {
      if (!ObjectId.isValid(userId)) throw new Error("Invalid userId");
      const user = await users.findOne({ _id: new ObjectId(userId), trang_thai: 1 });
      if (!user) throw new Error("User not found");

      const passOk = await bcrypt.compare(String(password || ""), user.mat_khau);
      if (!passOk) throw new Error("Mật khẩu không chính xác");

      if (user.two_factor_enabled && user.two_factor_secret) {
        const check = await this._verifyTotpOrRecovery(user, code);
        if (!check.ok) {
          throw new Error("Mã OTP hoặc mã khôi phục không chính xác");
        }
      }

      await users.updateOne(
        { _id: user._id },
        {
          $set: { two_factor_enabled: false, updateAt: new Date() },
          $unset: {
            two_factor_secret: "",
            two_factor_pending_secret: "",
            two_factor_recovery_codes: "",
          },
        }
      );

      return { enabled: false };
    } catch (e) {
      logger.error("disableTwoFactor error", { error: e.message });
      return { error: e };
    }
  }



  // SECURITY: userId giờ được derive từ refreshToken payload (jwt.verify),
  // không nhận từ argument nữa → chặn forced-logout hoặc refresh spoof.
  static async resetToken(refreshToken) {
    try {
      const payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
      const userId = payload.uid;
      if (!userId || !ObjectId.isValid(userId)) throw new Error("Invalid refresh token payload");

      const user = await users.findOne({ _id: new ObjectId(userId), trang_thai: 1 });
      if (!user) throw new Error("User not found or inactive");

      // Single-use rotation: identify the SPECIFIC stored token matching this
      // refreshToken (HMAC-SHA256 timing-safe, fallback bcrypt cho token cũ) so we can target
      // it in the atomic update below. If no match → invalid/replayed.
      let matchedTokenId = null;
      for (const t of user?.tokens || []) {
        // eslint-disable-next-line no-await-in-loop
        if (await this._verifyRefreshTokenHash(refreshToken, t.hashed)) {
          matchedTokenId = t._id;
          break;
        }
      }
      if (!matchedTokenId) throw new Error("Refresh token not recognized");

      const role = user.chuc_vu
        ? { ten: user.chuc_vu.ten || "", heSoluong: user.chuc_vu.heSoluong ?? null }
        : null;

      const newAccessToken = this._signAccessToken(userId, role);
      const newRefreshToken = this._signRefreshToken(userId, role);
      const hashedNewRefresh = this._hashRefreshToken(newRefreshToken);

      // SECURITY: Atomic single-use rotation. The filter requires the OLD token
      // to still exist by its _id — if another concurrent /refresh already
      // pulled it, this update matches 0 docs and we throw "replay detected"
      // instead of silently issuing a second valid refresh.
      //
      // Also: cap token history at MAX_REFRESH_TOKENS so storage cannot grow
      // unbounded across many logins.
      const MAX_REFRESH_TOKENS = 10;
      const rotation = await users.findOneAndUpdate(
        {
          _id: new ObjectId(userId),
          trang_thai: 1,
          "tokens._id": matchedTokenId,
        },
        {
          $pull: { tokens: { _id: matchedTokenId } },
          $set: { updateAt: new Date() },
        }
      );

      if (!rotation) {
        throw new Error("Refresh token already rotated — possible replay");
      }

      await users.updateOne(
        { _id: new ObjectId(userId) },
        {
          $push: {
            tokens: {
              $each: [
                { _id: new ObjectId(), hashed: hashedNewRefresh, createdAt: new Date() },
              ],
              $slice: -MAX_REFRESH_TOKENS,
            },
          },
          $set: { updateAt: new Date() },
        }
      );

      return { accessToken: newAccessToken, refreshToken: newRefreshToken };
    } catch (error) {
      logger.error("Unable to reset token", { error: error.message });
      return { error };
    }
  }



  static async logoutUser(userId, refreshToken) {
    try {
      const user = await users.findOne({ _id: new ObjectId(userId) }, { projection: { tokens: 1 } });
      if (!user) throw new Error("User not found");
      for (const t of user.tokens || []) {
        if (await this._verifyRefreshTokenHash(refreshToken, t.hashed)) {
          await users.updateOne(
            { _id: new ObjectId(userId) },
            { $pull: { tokens: { _id: t._id } }, $set: { updateAt: new Date() } }
          );
          return { ok: true };
        }
      }
      return { ok: false, message: "Token not found" };
    } catch (e) {
      logger.error("logoutUser error", { error: e.message });
      return { error: e };
    }
  }



  static async logoutAll(userId) {
    try {
      return await users.updateOne(
        { _id: new ObjectId(userId) },
        { $set: { tokens: [], updateAt: new Date() } }
      );
    } catch (e) {
      logger.error("logoutAll error", { error: e.message }); return { error: e };
    }
  }



  static async updatePassword(userId, oldPassword, newPassword) {
    try {
      const user = await users.findOne({ _id: new ObjectId(userId) }, { projection: { mat_khau: 1 } });
      if (!user) throw new Error("User not found");

      const ok = await bcrypt.compare(oldPassword, user.mat_khau);
      if (!ok) throw new Error("Old password incorrect");

      const hashed = await bcrypt.hash(newPassword, SALT_ROUNDS);
      return await users.updateOne(
        { _id: new ObjectId(userId) },
        { $set: { mat_khau: hashed, updateAt: new Date() } }
      );
    } catch (e) {
      logger.error("updatePassword error", { error: e.message });
      return { error: e };
    }
  }



  static async updateProfile(userId, payload = {}) {
    const allowed = ["ho_ten", "ngay_sinh"];
    const $set = {};
    for (const k of allowed) if (payload[k] !== undefined) $set[k] = payload[k];
    if (!Object.keys($set).length) return { error: new Error("No valid fields") };
    $set.updateAt = new Date();
    try {
      return await users.updateOne({ _id: new ObjectId(userId) }, { $set });
    } catch (e) {
      logger.error("updateProfile error", { error: e.message }); return { error: e };
    }
  }

  // Lấy danh sách nhân viên (id + ma_nv + ho_ten + chuc_vu + phong_ban) theo filter
  static async getDanhSachNhanVien(filter = {}) {
  try {
    const list = await users
      .aggregate([
        {
          $match: {
            trang_thai: { $ne: 0 }, // 0 = đã xóa
            ...filter,
          },
        },
        {
          $project: {
            _id: 1,
            ma_nv: 1,
            ho_ten: 1,
            chuc_vu: "$chuc_vu.ten",
            phong_ban: "$phong_ban.ten",
          },
        },
        {
          $sort: { ho_ten: 1 },
        },
      ])
      .toArray();

    return list;
  } catch (e) {
    logger.error("getDanhSachNhanVien error", { error: e.message });
    return { error: e };
  }
}

}
