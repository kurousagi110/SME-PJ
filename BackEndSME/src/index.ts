// Refactored: 2026-04-02 | Issues fixed: M4, M5, W5 | Original: index.js
// Phase 4 update: replaced all console.* calls with winston logger
// M4: Standardized env vars → SME_DB_URI / SME_DB_NAME (matching actual .env)
// M5: SanXuatService.injectDB now called (was dead code before)
// W5: verifyToken.js (now auth.js) uses injectAuthDB with correct DB key

import dotenv from "dotenv";
dotenv.config();

import http from "http";
import app from "./server.js";
import mongodb from "mongodb";
import logger from "./utils/logger.js";
import { injectSocketDB, initSocket } from "./utils/socketManager.js";
import { injectAuditDB } from "./utils/auditLogger.js";
import { injectAuditLogControllerDB } from "./controllers/auditLogController.js";
import { injectPortalDB } from "./controllers/portalController.js";
import { startCronScheduler } from "./utils/cronScheduler.js";

import UsersDAO              from "./models/usersDAO.js";
import MaterialDAO           from "./models/materialDAO.js";
import ProductDAO            from "./models/productDAO.js";
import OrderDAO              from "./models/orderDAO.js";
import DepartmentPositionDAO from "./models/departmentPositionDAO.js";
import PayrollDAO            from "./models/payrollDAO.js";
import DashboardDAO          from "./models/dashboardDAO.js";
import ProductionService     from "./services/productionService.js";
import StockAdjustmentDAO    from "./models/stockAdjustmentDAO.js";
import CashbookDAO           from "./models/cashbookDAO.js";
import PartnerDAO            from "./models/partnerDAO.js";
import { PlanningDAO }       from "./models/planningDAO.js";
import { EcommercePolicyDAO } from "./models/ecommercePolicyDAO.js";
import AiCopilotDAO          from "./models/aiCopilotDAO.js";
import AiConfigDAO           from "./models/aiConfigDAO.js";
import ShippingDAO           from "./models/shippingDAO.js";
import NotificationDAO       from "./models/notificationDAO.js";
import PeriodClosingDAO      from "./models/periodClosingDAO.js";
import ReturnOrderDAO        from "./models/returnOrderDAO.js";
import StockLedgerDAO        from "./models/stockLedgerDAO.js";
import QuotationDAO          from "./models/quotationDAO.js";
import BatchDAO              from "./models/batchDAO.js";
import FinancialReportDAO    from "./models/financialReportDAO.js";
import ContractDAO           from "./models/contractDAO.js";
import WarrantyDAO           from "./models/warrantyDAO.js";
import SystemSettingsDAO     from "./models/systemSettingsDAO.js";
import PromotionDAO          from "./models/promotionDAO.js";
import PosShiftDAO           from "./models/posShiftDAO.js";
import HrRequestDAO          from "./models/hrRequestDAO.js";
import WarehouseDAO          from "./models/warehouseDAO.js";
import CrmPipelineDAO        from "./models/crmPipelineDAO.js";
import ProcurementDAO        from "./models/procurementDAO.js";
import EInvoiceDAO           from "./models/eInvoiceDAO.js";
import LedgerDAO             from "./models/ledgerDAO.js";
import FixedAssetDAO         from "./models/fixedAssetDAO.js";
import EcommerceSyncDAO      from "./models/ecommerceSyncDAO.js";

import { injectAuthDB } from "./middleware/auth.js";
import { setDB } from "./config/database.js";
import { prepareInitialData } from "./bootstrap.js";

async function main() {
  // M4: use SME_DB_URI / SME_DB_NAME (matching .env)
  // Fallback to MOVIEREVIEWS_* keys for backward compatibility
  const uri    = process.env.MONGO_URI      || process.env.SME_DB_URI    || process.env.MOVIEREVIEWS_DB_URI;
  const dbName = process.env.SME_DB_NAME    || process.env.MOVIEREVIEWS_DB_NAME || process.env.DB_NAME;

  if (!uri)    { logger.error("Missing env: MONGO_URI or SME_DB_URI");  process.exit(1); }
  if (!dbName) { logger.error("Missing env: SME_DB_NAME");              process.exit(1); }

  const port     = Number(process.env.PORT)  || 5000;
  const hostName = process.env.HOST_NAME     || "http://localhost";

  const client = new mongodb.MongoClient(uri, {
    maxPoolSize:              Number(process.env.DB_POOL_MAX) || 10,
    minPoolSize:              Number(process.env.DB_POOL_MIN) || 2,
    maxIdleTimeMS:            Number(process.env.DB_IDLE_MS)  || 30_000,
    connectTimeoutMS:         10_000,
    serverSelectionTimeoutMS: 10_000,
  });
  const httpServer = http.createServer(app);
  let server;

  const shutdown = async (signal) => {
    logger.info(`Received ${signal} — initiating graceful shutdown`);
    try {
      if (server) {
        await new Promise((resolve) => server.close(resolve));
        logger.info("HTTP server closed");
      }
      await client.close();
      logger.info("MongoDB connection closed");
      process.exit(0);
    } catch (e) {
      logger.error("Shutdown error", { error: e.message });
      process.exit(1);
    }
  };

  try {
    await client.connect();
    await client.db(dbName).command({ ping: 1 });
    logger.info(`MongoDB connected & ping ok`, { db: dbName });

    setDB(client.db(dbName), client);
    app.locals.mongoClient = client;

    // W5 fix: injectAuthDB imported from middleware/auth.js (standardized)
    injectAuthDB(client);
    injectSocketDB(client);
    injectAuditDB(client);
    injectAuditLogControllerDB(client);
    injectPortalDB(client);

    await Promise.all([
      UsersDAO.injectDB(client),
      MaterialDAO.injectDB(client),
      ProductDAO.injectDB(client),
      OrderDAO.injectDB(client),
      DepartmentPositionDAO.injectDB(client),
      PayrollDAO.injectDB(client),
      DashboardDAO.injectDB(client),
      ProductionService.injectDB(client),
      StockAdjustmentDAO.injectDB(client),
      CashbookDAO.injectDB(client),
      PartnerDAO.injectDB(client),
      PlanningDAO.injectDB(client),
      EcommercePolicyDAO.injectDB(client),
      AiCopilotDAO.injectDB(client),
      AiConfigDAO.injectDB(client),
      ShippingDAO.injectDB(client),
      NotificationDAO.injectDB(client),
      PeriodClosingDAO.injectDB(client),
      ReturnOrderDAO.injectDB(client),
      StockLedgerDAO.injectDB(client),
      QuotationDAO.injectDB(client),
      BatchDAO.injectDB(client),
      FinancialReportDAO.injectDB(client),
      ContractDAO.injectDB(client),
      WarrantyDAO.injectDB(client),
      SystemSettingsDAO.injectDB(client),
      PromotionDAO.injectDB(client),
      PosShiftDAO.injectDB(client),
      HrRequestDAO.injectDB(client),
      WarehouseDAO.injectDB(client),
      CrmPipelineDAO.injectDB(client),
      ProcurementDAO.injectDB(client),
      FixedAssetDAO.injectDB(client),
      EInvoiceDAO.injectDB(client),
      LedgerDAO.injectDB(client),
      EcommerceSyncDAO.injectDB(client),
    ]);


    logger.info("All DAOs initialised");

    try {
      await prepareInitialData(client);
    } catch (seedErr) {
      logger.warn("Initial data warning (non-fatal)", { error: seedErr.message });
    }

    initSocket(httpServer);
    logger.info("Socket.io initialised");

    startCronScheduler();
    server = httpServer.listen(port, "0.0.0.0", () => {
      logger.info(`Server running`, { url: `${hostName}:${port}` });
      logger.info(`Swagger docs`, { url: `${hostName}:${port}/api-docs` });
      logger.info(`API v1 base`, { url: `${hostName}:${port}/api/v1` });
      logger.info(`Health check`, { url: `${hostName}:${port}/api/v1/health` });
    });

    process.on("SIGINT",  () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("unhandledRejection", (reason) => logger.error("unhandledRejection", { reason: String(reason) }));
    process.on("uncaughtException",  (err)    => logger.error("uncaughtException",  { error: err.message, stack: err.stack }));
  } catch (e) {
    logger.error("Startup failed", { error: e.message, stack: e.stack });
    try { await client.close(); } catch {}
    process.exit(1);
  }
}

main();
