import { Router } from "express";
import { verifyToken, verifyAuditViewer } from "../../middleware/auth.js";
import AuditLogController from "../../controllers/auditLogController.js";

const router = Router();

/* GET /api/v1/audit-log — chỉ Admin (toàn quyền) & Giám đốc (giám sát) */
router.get("/", verifyToken, verifyAuditViewer, AuditLogController.list);

export default router;
