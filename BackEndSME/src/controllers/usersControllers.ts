// @ts-nocheck — Pending incremental strict-type hardening
// Refactored: 2026-04-02 | Issues fixed: C1, C2, C3, C4 | Original: usersControllers.js

import asyncHandler from "../middleware/asyncHandler.js";
import { sendSuccess, buildPagination } from "../utils/response.js";
import UserService from "../services/userService.js";

export default class UsersController {
  /* ─── AUTH ─── */
  static register = asyncHandler(async (req, res) => {
    // SECURITY: Trong môi trường production ERP nội bộ, tắt tự đăng ký công khai
    // trừ khi bật rõ ràng ALLOW_PUBLIC_REGISTER=true.
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_PUBLIC_REGISTER !== "true") {
      return res.status(403).json({
        success: false,
        message: "Chức năng tự đăng ký đã bị khóa. Vui lòng liên hệ Quản trị viên hoặc Nhân sự để được cấp tài khoản.",
      });
    }
    const { ho_ten, ngay_sinh, tai_khoan, password } = req.body || {};
    const data = await UserService.register({ ho_ten, ngay_sinh, tai_khoan, password });
    return sendSuccess(res, data, "Đăng ký thành công", 201);
  });

  /* Admin tạo nhân viên mới kèm phòng ban, chức vụ & phân quyền */
  static createByAdmin = asyncHandler(async (req, res) => {
    const {
      ho_ten,
      ngay_sinh,
      tai_khoan,
      password,
      chuc_vu = null,
      phong_ban = null,
      role = "user",
      quyen_han = [],
    } = req.body || {};
    const data = await UserService.createByAdmin({
      ho_ten,
      ngay_sinh,
      tai_khoan,
      password,
      chuc_vu,
      phong_ban,
      role,
      quyen_han,
    });
    return sendSuccess(res, data, "Tạo nhân viên thành công", 201);
  });

  static getRoleMetadata = asyncHandler(async (_req, res) => {
    const data = UserService.getRoleMetadata();
    return sendSuccess(res, data, "Lấy danh mục vai trò và quyền hạn thành công");
  });

  static login = asyncHandler(async (req, res) => {
    const { tai_khoan, password } = req.body || {};
    const data = await UserService.login({ tai_khoan, password });
    return sendSuccess(res, data, data?.requires2fa ? "Vui lòng nhập mã xác thực 2FA" : "Đăng nhập thành công");
  });

  static verifyTwoFactorLogin = asyncHandler(async (req, res) => {
    const { tempToken, code } = req.body || {};
    const data = await UserService.verifyTwoFactorLogin({ tempToken, code });
    return sendSuccess(res, data, "Xác thực 2FA và đăng nhập thành công");
  });

  static setupTwoFactor = asyncHandler(async (req, res) => {
    const userId = req.user._id.toString();
    const data = await UserService.setupTwoFactor(userId);
    return sendSuccess(res, data, "Đã tạo khóa thiết lập 2FA");
  });

  static enableTwoFactor = asyncHandler(async (req, res) => {
    const userId = req.user._id.toString();
    const { code } = req.body || {};
    const data = await UserService.enableTwoFactor(userId, { code });
    return sendSuccess(res, data, "Đã kích hoạt bảo mật 2 lớp (2FA)");
  });

  static disableTwoFactor = asyncHandler(async (req, res) => {
    const userId = req.user._id.toString();
    const { password, code } = req.body || {};
    const data = await UserService.disableTwoFactor(userId, { password, code });
    return sendSuccess(res, data, "Đã tắt bảo mật 2 lớp (2FA)");
  });

  // SECURITY: userId luôn lấy từ req.user._id (JWT) — KHÔNG tin body.userId.
  // /refresh là PUBLIC (no verifyToken), controller phải tự derive uid từ refreshToken.
  static refreshToken = asyncHandler(async (req, res) => {
    const { refreshToken } = req.body || {};
    const data = await UserService.refreshToken({ refreshToken });
    return sendSuccess(res, data, "Làm mới token thành công");
  });

  static logout = asyncHandler(async (req, res) => {
    const { refreshToken } = req.body || {};
    const userId = req.user._id.toString();
    const data = await UserService.logout({ userId, refreshToken });
    return sendSuccess(res, data, "Đăng xuất thành công");
  });

  static logoutAll = asyncHandler(async (req, res) => {
    const userId = req.user._id.toString();
    const data = await UserService.logoutAll({ userId });
    return sendSuccess(res, data, "Đăng xuất tất cả thiết bị thành công");
  });

  /* ─── QUERIES ─── */
  static getUsers = asyncHandler(async (req, res) => {
    const { q = "", page = 1, limit = 20, trang_thai, phong_ban, chuc_vu } = req.query;
    const result = await UserService.getUsers({
      q,
      page: Number(page),
      limit: Number(limit),
      trang_thai: trang_thai !== undefined ? Number(trang_thai) : undefined,
      phong_ban,
      chuc_vu,
    });
    const pagination = buildPagination(result.page ?? page, result.limit ?? limit, result.total ?? 0);
    return sendSuccess(res, result.users ?? result.items ?? result, "Lấy danh sách người dùng thành công", 200, pagination);
  });

  static getUserById = asyncHandler(async (req, res) => {
    const user = await UserService.getUserById(req.params.id);
    return sendSuccess(res, user, "Lấy thông tin người dùng thành công");
  });

  static getMyUser = asyncHandler(async (req, res) => {
    const user = await UserService.getMyUser(req.params.id);
    return sendSuccess(res, user, "Lấy thông tin tài khoản thành công");
  });

  /* ─── PROFILE / PASSWORD ─── */
  static updateProfile = asyncHandler(async (req, res) => {
    const { ho_ten, ngay_sinh } = req.body || {};
    const data = await UserService.updateProfile(req.params.id, { ho_ten, ngay_sinh });
    return sendSuccess(res, data, "Cập nhật hồ sơ thành công");
  });

  static updatePassword = asyncHandler(async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    const data = await UserService.updatePassword(req.params.id, { oldPassword, newPassword });
    return sendSuccess(res, data, "Cập nhật mật khẩu thành công");
  });

  /* ─── CHỨC VỤ ─── */
  static setChucVu = asyncHandler(async (req, res) => {
    const { ten = "", mo_ta = "", heSoluong = null, role_code, quyen_han } = req.body || {};
    const data = await UserService.setChucVu(req.params.id, {
      ten,
      mo_ta,
      heSoluong,
      role_code,
      quyen_han,
    });
    return sendSuccess(res, data, "Thiết lập chức vụ thành công");
  });

  /* ─── ROLE & QUYỀN HẠN ─── */
  static setUserRole = asyncHandler(async (req, res) => {
    const { role = "user", quyen_han } = req.body || {};
    const data = await UserService.setUserRole(req.params.id, { role, quyen_han });
    return sendSuccess(res, data, "Cập nhật phân quyền thành công");
  });

  static updateChucVu = asyncHandler(async (req, res) => {
    const data = await UserService.updateChucVu(req.params.id, req.body || {});
    return sendSuccess(res, data, "Cập nhật chức vụ thành công");
  });

  static clearChucVu = asyncHandler(async (req, res) => {
    const data = await UserService.clearChucVu(req.params.id);
    return sendSuccess(res, data, "Xóa chức vụ thành công");
  });

  /* ─── PHÒNG BAN ─── */
  static setPhongBan = asyncHandler(async (req, res) => {
    const { ten = "", mo_ta = "" } = req.body || {};
    const data = await UserService.setPhongBan(req.params.id, { ten, mo_ta });
    return sendSuccess(res, data, "Thiết lập phòng ban thành công");
  });

  static updatePhongBan = asyncHandler(async (req, res) => {
    const data = await UserService.updatePhongBan(req.params.id, req.body || {});
    return sendSuccess(res, data, "Cập nhật phòng ban thành công");
  });

  static clearPhongBan = asyncHandler(async (req, res) => {
    const data = await UserService.clearPhongBan(req.params.id);
    return sendSuccess(res, data, "Xóa phòng ban thành công");
  });

  /* ─── TRẠNG THÁI ─── */
  static softDelete = asyncHandler(async (req, res) => {
    const data = await UserService.softDelete(req.params.id);
    return sendSuccess(res, data, "Khóa người dùng thành công");
  });

  static restore = asyncHandler(async (req, res) => {
    const data = await UserService.restore(req.params.id);
    return sendSuccess(res, data, "Khôi phục người dùng thành công");
  });

  /* ─── DANH SÁCH NHÂN VIÊN ─── */
  static getDanhSachNhanVien = asyncHandler(async (req, res) => {
    const q = (req.query.q || "").trim();
    const phong_ban_query = (req.query.phong_ban || "").trim();
    const items = await UserService.getDanhSachNhanVien({ currentUser: req.user, q, phong_ban_query });
    return sendSuccess(res, { items }, "Lấy danh sách nhân viên thành công");
  });
}
