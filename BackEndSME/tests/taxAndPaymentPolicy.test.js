import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { PaymentService } from "../src/services/paymentService.js";
import { computeVatDeclaration } from "../src/utils/vatAssetBudgetEngine.js";
import { defaultVatRateAt, isReducedVatExpired } from "../src/utils/vatPolicy.js";
import { getRuntimeSettings, setRuntimeSettings } from "../src/utils/runtimeSettingsStore.js";
import { withoutSampleAccount } from "../src/utils/vietQr.js";

describe("VAT mặc định theo ngày bán", () => {
  const lastDay = new Date(2026, 11, 31, 23, 59);
  const newYear = new Date(2027, 0, 1, 0, 0);

  it("8% chỉ tới hết 31/12/2026, các mức khác không đổi", () => {
    assert.equal(defaultVatRateAt(8, lastDay), 8);
    assert.equal(defaultVatRateAt(8, newYear), 10);
    assert.equal(defaultVatRateAt(undefined, newYear), 10);
    assert.equal(defaultVatRateAt(5, newYear), 5);
    assert.equal(defaultVatRateAt(-1, newYear), -1);
    assert.equal(isReducedVatExpired(8, lastDay), false);
    assert.equal(isReducedVatExpired(8, newYear), true);
  });

  it("bảng kê thuế áp mức mặc định theo từng đơn, giữ thuế đã ghi trên đơn", () => {
    const { output_invoices: rows } = computeVatDeclaration({
      salesOrders: [
        { ma_dh: "A", tam_tinh: 1_000_000, ngay_dat: lastDay },
        { ma_dh: "B", tam_tinh: 1_000_000, ngay_dat: newYear },
        { ma_dh: "C", tam_tinh: 1_000_000, ngay_dat: newYear, thue_rate: 0.08 },
      ],
      defaultVatRate: 8,
    });
    assert.deepEqual(rows.map((r) => [r.thue_suat, r.tien_thue_gtgt]), [[8, 80_000], [10, 100_000], [8, 80_000]]);
  });
});

describe("VietQR", () => {
  const original = getRuntimeSettings().vietqr;
  const useAccount = (vietqr) => setRuntimeSettings({ vietqr });
  afterEach(() => useAccount(original));

  it("dùng tài khoản trong cấu hình", () => {
    useAccount({ bank_bin: "VCB", account_number: "0011 0022 33", account_name: "CTY A&B", template: "compact" });
    const qr = PaymentService.generateVietQR({ amount: 150_000.4, orderCode: "POS-AB12CD34" });
    assert.equal(
      qr.qrUrl,
      "https://img.vietqr.io/image/VCB-0011002233-compact.png?amount=150000&addInfo=POS-AB12CD34&accountName=CTY%20A%26B"
    );
  });

  it("không tạo mã khi chưa khai hoặc còn tài khoản mẫu", () => {
    for (const account_number of ["", undefined, "0987654321", "0987 654 321", "0901234567"]) {
      useAccount({ bank_bin: "MB", account_number });
      assert.equal(PaymentService.generateVietQR({ amount: 1000, orderCode: "X" }), null);
    }
  });

  it("bỏ tài khoản mẫu còn lưu trong database, giữ tài khoản thật", () => {
    assert.deepEqual(withoutSampleAccount({ bank_bin: "MB", account_number: "0987654321", account_name: "MAU" }), { bank_bin: "MB" });
    const real = { bank_bin: "MB", account_number: "123", account_name: "THAT" };
    assert.deepEqual(withoutSampleAccount(real), real);
  });
});
