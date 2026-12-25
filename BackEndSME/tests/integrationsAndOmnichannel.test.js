import test from "node:test";
import assert from "node:assert/strict";
import { LogisticsService } from "../src/services/logisticsService.js";
import {
  computeSafeChannelStock,
  computeChannelSettlement,
  normalizeExternalChannelOrder,
} from "../src/utils/ecommerceSyncEngine.js";

test("LogisticsService Adapters - normalizes carrier webhook statuses and builds GHN payload", () => {
  assert.equal(LogisticsService.normalizeWebhookStatus("ready_to_pick"), "cho_lay_hang");
  assert.equal(LogisticsService.normalizeWebhookStatus("delivering"), "dang_giao");
  assert.equal(LogisticsService.normalizeWebhookStatus("delivered"), "da_giao");
  assert.equal(LogisticsService.normalizeWebhookStatus("returned"), "hoan_hang");

  const payload = LogisticsService.buildCarrierPayload("GHN", {
    orderCode: "DH-100",
    receiverName: "Nguyễn A",
    receiverPhone: "0901234567",
    receiverAddress: "Hà Nội",
    codAmount: 1_500_000,
    weightGram: 2500,
  });
  assert.equal(payload.client_order_code, "DH-100");
  assert.equal(payload.cod_amount, 1_500_000);
});

test("Omnichannel E-Commerce Sync - computes anti-oversell safe stock, settlement payout, and normalizes orders", () => {
  // Physical 20 - reserved 3 - buffer 5 = 12
  assert.equal(computeSafeChannelStock({ physicalStock: 20, reservedStock: 3, bufferStock: 5 }), 12);
  // Capped at maxPublishQty = 10
  assert.equal(computeSafeChannelStock({ physicalStock: 20, reservedStock: 0, bufferStock: 2, maxPublishQty: 10 }), 10);
  // Never negative
  assert.equal(computeSafeChannelStock({ physicalStock: 3, reservedStock: 2, bufferStock: 5 }), 0);

  // Settlement: Gross 100M, returns 10M => net 90M; 10% platform (9M) + 2% payment (1.8M) + 1.2M voucher = 12M deductions => 78M payout
  const settle = computeChannelSettlement({
    grossSales: 100_000_000,
    returnAmount: 10_000_000,
    platformFeePct: 10,
    paymentFeePct: 2,
    shopVoucherCost: 1_200_000,
  });
  assert.equal(settle.net_sales, 90_000_000);
  assert.equal(settle.total_deductions, 12_000_000);
  assert.equal(settle.net_payout, 78_000_000);

  const ord = normalizeExternalChannelOrder("shopee", {
    order_sn: "SHP20261127001",
    buyer_username: "khach_shopee",
    items: [{ model_sku: "sp-ban-01", item_name: "Bàn gỗ", quantity: 2, price: 2_500_000 }],
  });
  assert.equal(ord.platform, "shopee");
  assert.equal(ord.external_order_id, "SHP20261127001");
  assert.equal(ord.items[0].channel_sku, "SP-BAN-01");
  assert.equal(ord.total_amount, 5_000_000);
});
