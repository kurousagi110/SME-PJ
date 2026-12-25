import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { amountInWords } from "../src/utils/amountInWords.ts";
import { allocate, buildInvoice, splitSeries, stableInvoiceId } from "../src/services/einvoice/invoiceBuilder.ts";
import { EINVOICE_PRESETS, findPreset } from "../src/services/einvoice/presets.ts";
import {
  buildContext, InvoiceOutcomeUnknownError, InvoiceRejectedError, publishInvoice, readPublishResponse, renderRequest,
} from "../src/services/einvoice/providerClient.ts";
import { extract, renderJson, renderText } from "../src/services/einvoice/templateEngine.ts";
import { einvoiceConfigSchema, templateSchema } from "../src/validators/einvoice.schema.ts";

const party = { name: "Công ty A & B <x>", contactName: "", taxCode: "0101234567", address: "Hà Nội", email: "", phone: "" };
const options = {
  series: "1C26TAA", taxRate: 8, paymentMethod: "TM/CK", issueDate: new Date("2026-12-25T10:00:00+07:00"), seller: party, buyer: party,
};
const credentials = { taxCode: "0100109106", username: "user", password: "p<w", username2: "u2", password2: "p2", appId: "app", apiToken: "tok" };
const posOrder = {
  _id: "abc", ma_dh: "DH-1", tong_tien: 100_000, giam_gia: 9_999,
  san_pham: [
    { ma_sp: "A", ten_sp: "Hàng {{invoice.total}}", so_luong: 3, don_gia: 33_333, thanh_tien: 99_999 },
    { ma_sp: "B", ten_sp: "Hàng B", so_luong: 1, don_gia: 10_000, thanh_tien: 10_000 },
  ],
};
const sumOf = (lines, key) => lines.reduce((acc, line) => acc + line[key], 0);

describe("Dựng hóa đơn từ đơn hàng", () => {
  it("đơn POS chưa có thuế: tách thuế từ giá bán, tổng khớp tuyệt đối với tiền khách trả", () => {
    const invoice = buildInvoice(posOrder, options);
    assert.equal(invoice.total, 100_000);
    assert.equal(invoice.netAmount, 92_593);
    assert.equal(invoice.netAmount + invoice.taxAmount, invoice.total);
    assert.equal(sumOf(invoice.lines, "amount"), invoice.netAmount);
    assert.equal(sumOf(invoice.lines, "taxAmount"), invoice.taxAmount);
    assert.equal(sumOf(invoice.lines, "total"), invoice.total);
  });

  it("đơn đã tính thuế giữ nguyên thuế của đơn, kể cả khi cấu hình mặc định khác", () => {
    const invoice = buildInvoice(
      { _id: "x", ma_dh: "DH-2", tong_tien: 1_130_000, thue_rate: 0.1, thue_tien: 100_000, phi_vc: 30_000,
        san_pham: [{ ten_sp: "Bàn", so_luong: 1, don_gia: 1_000_000, thanh_tien: 1_000_000 }] },
      options
    );
    assert.equal(invoice.taxRate, 10);
    assert.equal(invoice.lines[0].taxAmount, 100_000);
    assert.equal(invoice.lines[1].name, "Phí vận chuyển");
    assert.equal(invoice.lines[1].total, 30_000);
    assert.equal(invoice.total, 1_130_000);
  });

  it("hàng không chịu thuế không phát sinh tiền thuế", () => {
    assert.equal(buildInvoice(posOrder, { ...options, taxRate: -1 }).taxAmount, 0);
  });

  it("từ chối thuế suất lạ, ký hiệu sai và đơn rỗng", () => {
    assert.throws(() => buildInvoice(posOrder, { ...options, taxRate: 7 }), /Thuế suất/);
    assert.throws(() => splitSeries("C26T"), /Ký hiệu/);
    assert.throws(() => buildInvoice({ ...posOrder, san_pham: [] }, options), /không có giá trị/);
  });

  it("nhận biết hóa đơn máy tính tiền và giữ mã cố định khi gửi lại", () => {
    assert.equal(buildInvoice(posOrder, options).isCashRegister, false);
    assert.equal(buildInvoice(posOrder, { ...options, series: "1C26MAA" }).isCashRegister, true);
    assert.equal(stableInvoiceId("abc"), stableInvoiceId("abc"));
    assert.match(stableInvoiceId("abc"), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("allocate không làm mất đồng lẻ", () => {
    assert.deepEqual(allocate(100, [1, 1, 1]).reduce((a, b) => a + b), 100);
  });

  it("đọc số tiền bằng chữ", () => {
    assert.equal(amountInWords(1_250_000), "Một triệu hai trăm năm mươi nghìn đồng");
    assert.equal(amountInWords(105), "Một trăm lẻ năm đồng");
    assert.equal(amountInWords(21_015), "Hai mươi mốt nghìn không trăm mười lăm đồng");
    assert.equal(amountInWords(2_000_000_000), "Hai tỷ đồng");
    assert.equal(amountInWords(1_000_000_000_000), "Một nghìn tỷ đồng");
    assert.equal(amountInWords(0), "Không đồng");
  });
});

describe("Mẫu kết nối nhà cung cấp", () => {
  const invoice = buildInvoice(posOrder, options);
  const context = buildContext(invoice, credentials, "TOKEN");

  for (const preset of EINVOICE_PRESETS) {
    it(`${preset.code}: mẫu hợp lệ, không còn biến chưa thay, chứa tổng tiền và mã hóa đơn`, () => {
      assert.ok(templateSchema.safeParse(preset.template).success);
      const request = renderRequest(preset.template.publish, "https://api.example.vn/", context);
      const text = request.body.replaceAll("Hàng {{invoice.total}}", "");
      assert.doesNotMatch(text + request.url + JSON.stringify(request.headers), /\{\{|undefined|NaN/);
      assert.ok(text.includes("100000"));
      assert.ok(text.includes(invoice.id));
      assert.ok(request.url.startsWith("https://api.example.vn/") && !request.url.slice(8).includes("//"));
    });
  }

  it("tên hàng chứa {{...}} được giữ nguyên, không bị hiểu thành biến", () => {
    const request = renderRequest(findPreset("viettel").template.publish, "https://a.vn", context);
    assert.equal(JSON.parse(request.body).itemInfo[0].itemName, "Hàng {{invoice.total}}");
    assert.ok(context.easyInvoice.invoiceXml.includes("Hàng {{invoice.total}}"));
  });

  it("JSON giữ kiểu số; XML thoát ký tự đặc biệt", () => {
    const viettel = JSON.parse(renderRequest(findPreset("viettel").template.publish, "https://a.vn", context).body);
    assert.equal(viettel.summarizeInfo.totalAmountWithTax, 100_000);
    assert.equal(viettel.generalInvoiceInfo.invoiceIssuedDate, Date.parse("2026-12-25T00:00:00+07:00"));
    const vnpt = renderRequest(findPreset("vnpt").template.publish, "https://a.vn", context).body;
    assert.ok(!vnpt.includes("<x>"));
    assert.ok(vnpt.includes("<password>p&#60;w</password>"));
  });

  it("hóa đơn máy tính tiền đổi sang đường dẫn riêng của MISA và VNPT", () => {
    const mtt = buildContext(buildInvoice(posOrder, { ...options, series: "1C26MAA" }), credentials, "T");
    assert.match(renderRequest(findPreset("misa").template.publish, "https://a.vn", mtt).url, /invoice-calculating/);
    assert.match(renderRequest(findPreset("vnpt").template.publish, "https://a.vn", mtt).body, /<ImportAndPublishInvMTT /);
  });

  it("báo rõ tên biến sai thay vì gửi giá trị rỗng", () => {
    assert.throws(() => renderText("{{invoice.khongCo}}", context), /invoice\.khongCo/);
    assert.throws(() => renderJson({ a: "{{invoice.total|la}}" }, context), /bộ lọc/);
    assert.throws(() => renderText("{{invoice.constructor}}", context), /không tồn tại/);
  });

  it("đọc JSON lồng trong chuỗi và regex", () => {
    const body = JSON.stringify({ Data: JSON.stringify([{ InvNo: "0000012" }]) });
    assert.equal(extract("Data.$json.0.InvNo", body), "0000012");
    assert.equal(extract("Data.0.InvNo", "<html>"), null);
    assert.equal(extract("regex:OK:(\\d+)", "x OK:77"), "77");
  });

  it("cấu hình từ chối nhà cung cấp lạ và regex hỏng", () => {
    const config = {
      mode: "mock", provider: "misa", baseUrl: "", series: "1c26taa", defaultTaxRate: 8, autoIssuePos: false, customTemplate: null,
    };
    assert.equal(einvoiceConfigSchema.parse(config).series, "1C26TAA");
    assert.equal(einvoiceConfigSchema.safeParse({ ...config, provider: "abc" }).success, false);
    const broken = structuredClone(findPreset("custom").template);
    broken.response.invoiceNumber = "regex:(";
    assert.equal(einvoiceConfigSchema.safeParse({ ...config, customTemplate: broken }).success, false);
  });
});

describe("Đọc kết quả phát hành", () => {
  const read = (code, status, body) => readPublishResponse(findPreset(code).template, status, typeof body === "string" ? body : JSON.stringify(body));

  it("đọc số hóa đơn đúng định dạng từng hãng", () => {
    assert.equal(read("viettel", 200, { errorCode: null, result: { invoiceNo: "C26TAA15", reservationCode: "XYZ" } }).lookupCode, "XYZ");
    assert.equal(read("misa", 200, { Success: true, Data: JSON.stringify([{ InvNo: "00000009", TransactionID: "T9" }]) }).invoiceNumber, "00000009");
    const soap = "<ImportAndPublishInvResult>OK:1/001;C26TAA-4c9f0362-5bcb-5e1a-9196-56271e9622e9_29</ImportAndPublishInvResult>";
    assert.equal(read("vnpt", 200, soap).invoiceNumber, "29");
    assert.equal(read("easyinvoice", 200, { Status: 2, Data: { Invoices: [{ No: "123", LookupCode: "L" }] } }).invoiceNumber, "123");
    assert.equal(read("minvoice", 200, { code: "00", data: { inv_invoiceNumber: "8", sobaomat: "S" } }).invoiceNumber, "8");
  });

  it("hãng từ chối rõ ràng → InvoiceRejectedError", () => {
    assert.throws(() => read("viettel", 200, { errorCode: "X", description: "Sai mẫu số", result: null }), InvoiceRejectedError);
    assert.throws(() => read("vnpt", 200, "<ImportAndPublishInvResult>ERR:5</ImportAndPublishInvResult>"), /ERR:5/);
    assert.throws(() => read("minvoice", 200, { code: "21", message: "Hết số" }), InvoiceRejectedError);
  });

  it("phản hồi mập mờ → InvoiceOutcomeUnknownError, kể cả báo thành công mà thiếu số", () => {
    assert.throws(() => read("viettel", 502, "<html>Bad gateway</html>"), InvoiceOutcomeUnknownError);
    assert.throws(() => read("viettel", 200, ""), InvoiceOutcomeUnknownError);
    assert.throws(() => read("minvoice", 200, { code: "00", data: {} }), InvoiceOutcomeUnknownError);
  });
});

describe("Gửi tới nhà cung cấp", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });
  const invoice = buildInvoice(posOrder, options);
  const publish = (baseUrl = "https://api.example.vn") => publishInvoice(findPreset("viettel").template, baseUrl, invoice, credentials);
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });

  it("đăng nhập rồi phát hành đúng một lần với token nhận được", async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init });
      return calls.length === 1 ? reply({ access_token: "T1" }) : reply({ errorCode: null, result: { invoiceNo: "C26TAA1" } });
    };
    assert.equal((await publish()).invoiceNumber, "C26TAA1");
    assert.equal(calls.length, 2);
    assert.equal(calls[1].init.headers.Cookie, "access_token=T1");
    assert.ok(calls[1].url.endsWith("/createInvoice/0100109106"));
  });

  it("sai mật khẩu: chưa gửi hóa đơn nên được phép thử lại", async () => {
    let count = 0;
    globalThis.fetch = async () => { count += 1; return reply({ error: "unauthorized" }, 401); };
    await assert.rejects(publish(), InvoiceRejectedError);
    assert.equal(count, 1);
  });

  it("mất mạng khi đang phát hành: chưa rõ kết quả; không kết nối được: cho thử lại", async () => {
    const failOnPublish = (error) => {
      let count = 0;
      globalThis.fetch = async () => { count += 1; if (count === 1) return reply({ access_token: "T" }); throw error; };
    };
    failOnPublish(new DOMException("timeout", "TimeoutError"));
    await assert.rejects(publish(), InvoiceOutcomeUnknownError);
    failOnPublish(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }));
    await assert.rejects(publish(), InvoiceRejectedError);
  });

  it("không gửi mật khẩu tới địa chỉ nội bộ", async () => {
    globalThis.fetch = async () => assert.fail("không được gọi mạng");
    await assert.rejects(publish("http://169.254.169.254"), /không hợp lệ/);
  });
});
