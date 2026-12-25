import express from "express";
import EInvoiceController from "../../controllers/eInvoiceController.js";
import { verifyAdmin, verifyFinanceManager, verifyPermission, verifyToken } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { einvoiceConfigSchema, issueInvoiceSchema, resolveInvoiceSchema } from "../../validators/einvoice.schema.js";

const router = express.Router();
router.use(verifyToken);

router.get("/", verifyPermission("finance.view"), EInvoiceController.list);
router.get("/config", verifyPermission("finance.view"), EInvoiceController.getConfig);
// Địa chỉ API quyết định nơi nhận mật khẩu của hãng, nên chỉ admin được đổi.
router.put("/config", verifyAdmin, validateBody(einvoiceConfigSchema), EInvoiceController.saveConfig);
router.post("/preview", verifyFinanceManager, validateBody(einvoiceConfigSchema), EInvoiceController.preview);
router.post("/orders/:id/issue", verifyPermission("cashbook.create"), validateBody(issueInvoiceSchema), EInvoiceController.issue);
router.post("/orders/:id/resolve", verifyFinanceManager, validateBody(resolveInvoiceSchema), EInvoiceController.resolve);

export default router;
