import express from "express";
import LedgerController from "../../controllers/ledgerController.js";
import { verifyFinanceManager, verifyPermission, verifyToken } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { manualEntrySchema, periodSchema } from "../../validators/ledger.schema.js";

const router = express.Router();
const canView = verifyPermission("finance.view");
router.use(verifyToken);

router.get("/accounts", canView, LedgerController.accounts);
router.get("/journal", canView, LedgerController.journal);
router.get("/trial-balance", canView, LedgerController.trialBalance);
router.post("/sync", verifyFinanceManager, validateBody(periodSchema), LedgerController.sync);
router.post("/close-month", verifyFinanceManager, validateBody(periodSchema), LedgerController.closeMonth);
router.post("/entries", verifyFinanceManager, validateBody(manualEntrySchema), LedgerController.addManual);
router.delete("/entries/:id", verifyFinanceManager, LedgerController.removeManual);

export default router;
