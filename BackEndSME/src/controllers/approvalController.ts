// @ts-nocheck — Pending incremental strict-type hardening
import asyncHandler from "../middleware/asyncHandler.js";
import { ObjectId } from "mongodb";
import { getDB } from "../config/database.js";
import DonHangService from "../services/donHangService.js";
import DieuChinhKhoDAO from "../models/dieuChinhKhoDAO.js";
import LuongDAO from "../models/luongDAO.js";
import HrRequestDAO from "../models/hrRequestDAO.js";
import ProcurementDAO from "../models/procurementDAO.js";
import { notifyDepartment, notifyUser } from "../utils/socketManager.js";
import ApiError from "../utils/ApiError.js";
import { isAdminUser, isDirectorUser } from "../middleware/auth.js";
import { inferRoleCode, hasPermission } from "../utils/permissions.js";

export default class ApprovalController {
  /* GET /api/v1/approvals/pending — Tổng hợp tất cả chứng từ đang chờ phê duyệt */
  static getPendingApprovals = asyncHandler(async (req, res) => {
    const db = getDB();

    // 1. Đơn mua vật tư chờ duyệt (loai_don = 'purchase_receipt', trang_thai = 'draft')
    const purchases = await db
      .collection("don_hang")
      .find({
        loai_don: "purchase_receipt",
        trang_thai: "draft",
      })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();

    // 2. Phiếu điều chỉnh kho chờ duyệt (trang_thai = 'cho_duyet')
    const stockAdjustments = await db
      .collection("dieu_chinh_kho")
      .find({
        trang_thai: { $in: ["cho_duyet", "pending"] },
      })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();

    // 3. Đơn bán hàng nháp chờ xác nhận (loai_don = 'sale', trang_thai = 'draft')
    const sales = await db
      .collection("don_hang")
      .find({
        loai_don: "sale",
        trang_thai: "draft",
      })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();

    // 4. Phiếu đổi trả hàng chờ QC kiểm tra & phê duyệt (trang_thai = 'cho_xu_ly' hoặc 'kiem_tra_qc')
    const returnOrders = await db
      .collection("doi_tra_hang")
      .find({
        trang_thai: { $in: ["cho_xu_ly", "kiem_tra_qc"] },
      })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();

    // 5. Đơn từ nhân sự ESS chờ duyệt (nghỉ phép, tăng ca OT, đi muộn/về sớm, công tác)
    const hrRequests = await db
      .collection("hr_requests")
      .find({ trang_thai: "pending" })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();

    // 6. Đề xuất mua hàng PR chờ duyệt
    const purchaseRequests = await db
      .collection("purchase_requests")
      .find({ trang_thai: "pending" })
      .sort({ created_at: -1 })
      .limit(50)
      .toArray();

    // 7. Bảng lương tháng hiện tại
    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();
    const payrollStatus = await LuongDAO.kiemTraTrangThaiChiLuong(currentMonth, currentYear);

    const totalPending =
      purchases.length +
      stockAdjustments.length +
      sales.length +
      returnOrders.length +
      hrRequests.length +
      purchaseRequests.length +
      (payrollStatus.da_chi ? 0 : 1);

    return res.status(200).json({
      success: true,
      data: {
        totalPending,
        purchases,
        stockAdjustments,
        sales,
        returnOrders,
        hrRequests,
        purchaseRequests,
        payroll: {
          thang: currentMonth,
          nam: currentYear,
          da_chi: !!payrollStatus.da_chi,
          ma_phieu: payrollStatus.ma_phieu,
          ngay_chi_tra: payrollStatus.ngay_chi_tra,
        },
      },
    });
  });

  /* POST /api/v1/approvals/action — Xử lý phê duyệt hoặc từ chối chứng từ */
  static processApproval = asyncHandler(async (req, res) => {
    const db = getDB();
    const user = req.user;
    const { loai, id, hanh_dong, ghi_chu = "" } = req.body;

    if (!loai || !id || !hanh_dong) {
      throw ApiError.badRequest("Thiếu thông tin loai, id hoặc hanh_dong");
    }

    const isApprove = hanh_dong === "approve";
    const isDirectorOrAdmin = isAdminUser(user) || isDirectorUser(user);

    const assertNotSelfApproval = (doc, label) => {
      if (!isApprove || isDirectorOrAdmin || !doc) return;
      const creatorId = doc.nguoi_lap_id || doc.created_by?.user_id || doc.created_by?._id;
      const creatorUsername = doc.nguoi_lap_tai_khoan || doc.created_by?.tai_khoan;
      const sameId = creatorId && String(creatorId) === String(user._id);
      const sameUser = creatorUsername && user?.tai_khoan && creatorUsername === user.tai_khoan;
      if (sameId || sameUser) {
        throw ApiError.forbidden(`Không thể tự duyệt ${label} của chính mình (trừ quản trị viên)`, "SELF_APPROVE_FORBIDDEN");
      }
    };
    const roleCode = inferRoleCode(user);
    const isChiefAccountant =
      isDirectorOrAdmin ||
      roleCode === "chief_accountant" ||
      hasPermission(user, ["payroll.manage", "finance.manage"]) ||
      user?.chuc_vu?.ten === "Kế toán trưởng";
    const isSalesManager =
      isDirectorOrAdmin ||
      roleCode === "sales_manager" ||
      hasPermission(user, "sales.approve") ||
      (user?.phong_ban?.ten === "Phòng kinh doanh" &&
        (user?.chuc_vu?.ten || "").toLowerCase().includes("trưởng"));
    const isWarehouseApprover =
      isDirectorOrAdmin ||
      roleCode === "warehouse_manager" ||
      hasPermission(user, ["warehouse.approve", "purchase.manage"]) ||
      user?.chuc_vu?.ten === "Thủ kho";

    if (loai === "purchase") {
      if (!isWarehouseApprover) {
        throw ApiError.forbidden("Bạn không có quyền phê duyệt đơn mua hàng");
      }
      if (ObjectId.isValid(id)) {
        const po = await db.collection("don_hang").findOne({ _id: new ObjectId(id) });
        assertNotSelfApproval(po, "đơn mua hàng");
      }
      const nextStatus = isApprove ? "confirmed" : "cancelled";
      await DonHangService.updateStatus(id, nextStatus, {
        mongoClient: req.app?.locals?.mongoClient,
        nguoi_thao_tac_id: user._id,
      });

      notifyDepartment("kho", {
        type: isApprove ? "PURCHASE_RECEIPT_STATUS_UPDATED" : "PURCHASE_RECEIPT_STATUS_UPDATED",
        title: isApprove ? "Đơn mua hàng đã được duyệt" : "Đơn mua hàng bị từ chối",
        message: `Đơn mua ${id} đã được ${isApprove ? "duyệt" : "từ chối"} bởi ${user.ho_ten || user.tai_khoan}${ghi_chu ? `: "${ghi_chu}"` : ""}`,
        created_by: user,
      });

      return res.status(200).json({
        success: true,
        message: isApprove ? "Đã duyệt đơn mua hàng thành công" : "Đã từ chối đơn mua hàng",
      });
    }

    if (loai === "stock_adjustment") {
      if (!isWarehouseApprover) {
        throw ApiError.forbidden("Bạn không có quyền phê duyệt phiếu điều chỉnh kho");
      }
      const phieu = await DieuChinhKhoDAO.getById(id);
      assertNotSelfApproval(phieu, "phiếu điều chỉnh kho");
      if (isApprove) {
        await DieuChinhKhoDAO.duyetPhieu(id, user);
      } else {
        await DieuChinhKhoDAO.tuChoiPhieu(id, ghi_chu || "Từ chối duyệt điều chỉnh kho", user);
      }

      notifyDepartment("kho", {
        type: isApprove ? "DCK_APPROVED" : "DCK_REJECTED",
        title: isApprove ? "Phiếu điều chỉnh kho đã duyệt" : "Phiếu điều chỉnh kho bị từ chối",
        message: `Phiếu kiểm kê ${id} đã ${isApprove ? "được duyệt" : "bị từ chối"} bởi ${user.ho_ten || user.tai_khoan}`,
        created_by: user,
      });

      return res.status(200).json({
        success: true,
        message: isApprove ? "Đã duyệt phiếu điều chỉnh kho" : "Đã từ chối phiếu điều chỉnh kho",
      });
    }

    if (loai === "sale") {
      if (!isSalesManager) {
        throw ApiError.forbidden("Bạn không có quyền phê duyệt đơn bán hàng");
      }
      if (ObjectId.isValid(id)) {
        const saleOrder = await db.collection("don_hang").findOne({ _id: new ObjectId(id) });
        assertNotSelfApproval(saleOrder, "đơn bán hàng");
      }
      const nextStatus = isApprove ? "confirmed" : "cancelled";
      await DonHangService.updateStatus(id, nextStatus, {
        mongoClient: req.app?.locals?.mongoClient,
        nguoi_thao_tac_id: user._id,
      });

      notifyDepartment("kinh_doanh", {
        type: "SALE_STATUS_UPDATED",
        title: isApprove ? "Đơn bán hàng đã được duyệt" : "Đơn bán hàng bị từ chối",
        message: `Đơn bán hàng ${id} đã được ${isApprove ? "duyệt" : "từ chối"} bởi ${user.ho_ten || user.tai_khoan}`,
        created_by: user,
      });

      return res.status(200).json({
        success: true,
        message: isApprove ? "Đã duyệt đơn bán hàng" : "Đã từ chối đơn bán hàng",
      });
    }

    if (loai === "payroll") {
      if (!isDirectorOrAdmin && !isChiefAccountant) {
        throw ApiError.forbidden("Chỉ Ban Giám Đốc hoặc Kế toán trưởng mới có quyền duyệt chi lương");
      }
      if (!isApprove) {
        return res.status(200).json({ success: true, message: "Đã tạm hoãn duyệt chi lương" });
      }

      const now = new Date();
      const thang = Number(req.body.thang) || now.getMonth() + 1;
      const nam = Number(req.body.nam) || now.getFullYear();

      const payResult = await LuongDAO.chiTraLuongThang({
        thang,
        nam,
        phuong_thuc: req.body.phuong_thuc || "tien_mat",
        ghi_chu: ghi_chu || `Duyệt chi trả lương từ Hộp Thư Trình Ký (${user.ho_ten})`,
        user,
      });

      if (payResult.error) {
        throw ApiError.badRequest(payResult.error.message || "Chi trả lương thất bại");
      }

      notifyDepartment("nhan_su", {
        type: "SYSTEM_NOTIFICATION",
        title: "Kỳ lương đã được phê duyệt chi",
        message: `Kỳ lương Tháng ${thang}/${nam} đã được duyệt chi bởi ${user.ho_ten || user.tai_khoan}`,
        created_by: user,
      });

      return res.status(200).json({
        success: true,
        message: `Đã duyệt chi trả lương Tháng ${thang}/${nam} thành công`,
        data: payResult,
      });
    }

    if (loai === "return_order" || loai === "rma") {
      if (!isWarehouseApprover && !isSalesManager) {
        throw ApiError.forbidden("Bạn không có quyền phê duyệt phiếu đổi trả hàng");
      }

      if (isApprove) {
        const rmaDoc = await db.collection("doi_tra_hang").findOne({ ma_rma: String(id) });
        assertNotSelfApproval(rmaDoc, "phiếu đổi trả hàng");
      }

      if (!isApprove) {
        await db.collection("doi_tra_hang").updateOne(
          { ma_rma: String(id) },
          {
            $set: {
              trang_thai: "tu_choi",
              ly_do_tu_choi: ghi_chu || "Từ chối tiếp nhận đổi trả",
              rejected_by: user,
              updated_at: new Date(),
            },
          }
        );
        return res.status(200).json({ success: true, message: "Đã từ chối yêu cầu đổi trả hàng" });
      }

      // Khi approve → chuyển sang bước kiểm định kho (kiem_tra_qc)
      await db.collection("doi_tra_hang").updateOne(
        { ma_rma: String(id) },
        {
          $set: {
            trang_thai: "kiem_tra_qc",
            approved_by: user,
            updated_at: new Date(),
          },
        }
      );

      notifyDepartment("kho", {
        type: "RMA_APPROVED",
        title: "Yêu cầu đổi trả đã được duyệt, chờ kiểm định QC",
        message: `Phiếu đổi trả ${id} đã được duyệt bởi ${user.ho_ten || user.tai_khoan}. Vui lòng kiểm định QC khi nhận hàng.`,
        created_by: user,
      });

      return res.status(200).json({
        success: true,
        message: "Đã phê duyệt yêu cầu đổi trả, chuyển kho kiểm tra QC",
      });
    }

    if (loai === "hr_request") {
      const isHrApprover =
        isDirectorOrAdmin ||
        roleCode === "hr_manager" ||
        hasPermission(user, "hr.manage");
      if (!isHrApprover) {
        throw ApiError.forbidden("Bạn không có quyền phê duyệt đơn từ nhân sự");
      }
      const hrDoc = await HrRequestDAO.getById(id);
      assertNotSelfApproval(hrDoc, "đơn từ nhân sự");

      const decideRes = await HrRequestDAO.decide(id, {
        approve: isApprove,
        note: ghi_chu,
        approver: user,
      });
      if (decideRes?.error) {
        throw ApiError.badRequest(decideRes.error.message || "Không thể xử lý đơn từ nhân sự");
      }

      if (hrDoc?.user_id) {
        notifyUser(hrDoc.user_id, {
          type: isApprove ? "HR_REQUEST_APPROVED" : "HR_REQUEST_REJECTED",
          title: isApprove ? "Đơn nhân sự đã được duyệt" : "Đơn nhân sự bị từ chối",
          message: `Đơn ${hrDoc.ma_don} đã ${isApprove ? "được duyệt" : "bị từ chối"} bởi ${user.ho_ten || user.tai_khoan}${ghi_chu ? `: "${ghi_chu}"` : ""}`,
          created_by: user,
        });
      }

      return res.status(200).json({
        success: true,
        message: isApprove ? "Đã duyệt đơn từ nhân sự" : "Đã từ chối đơn từ nhân sự",
      });
    }

    if (loai === "purchase_request") {
      if (!isWarehouseApprover) {
        throw ApiError.forbidden("Bạn không có quyền phê duyệt đề xuất mua hàng (PR)");
      }
      const prDoc = await ProcurementDAO.getPRById(id);
      assertNotSelfApproval(prDoc, "đề xuất mua hàng");

      const decideRes = await ProcurementDAO.decidePR(id, {
        approve: isApprove,
        note: ghi_chu,
        approver: user,
      });
      if (decideRes?.error) {
        throw ApiError.badRequest(decideRes.error.message || "Không thể xử lý đề xuất mua hàng");
      }

      return res.status(200).json({
        success: true,
        message: isApprove ? "Đã duyệt đề xuất mua hàng (PR)" : "Đã từ chối đề xuất mua hàng (PR)",
      });
    }

    throw ApiError.badRequest(`Loại chứng từ '${loai}' không hợp lệ`);
  });
}
