import type { EInvoicePreset, HttpStep, JsonValue } from "./types.js";

const COMMUNITY_NOTE =
  "Dựng theo mã nguồn tích hợp do cộng đồng công bố, chưa thử với tài khoản thật. Phải chạy thử trên môi trường test của hãng trước.";

const MISA_LINE: JsonValue = {
  ItemType: 1,
  LineNumber: "{{item.no}}",
  SortOrder: "{{item.no}}",
  ItemCode: "{{item.code}}",
  ItemName: "{{item.name}}",
  UnitName: "{{item.unit}}",
  Quantity: "{{item.quantity}}",
  UnitPrice: "{{item.unitPrice}}",
  DiscountAmountOC: "{{item.discount}}",
  DiscountAmount: "{{item.discount}}",
  AmountOC: "{{item.subtotal}}",
  Amount: "{{item.subtotal}}",
  AmountWithoutVATOC: "{{item.amount}}",
  AmountWithoutVAT: "{{item.amount}}",
  VATRateName: "{{item.taxRate|vatName}}",
  VATAmountOC: "{{item.taxAmount}}",
  VATAmount: "{{item.taxAmount}}",
  AmountAfterTax: "{{item.total}}",
};

const MISA_PUBLISH: HttpStep = {
  method: "POST",
  path: "{{misaPublishPath}}",
  headers: { Authorization: "Bearer {{auth.token}}", CompanyTaxCode: "{{credentials.taxCode}}" },
  bodyType: "json",
  body: [
    {
      RefID: "{{invoice.id}}",
      OriginalInvoiceData: {
        RefID: "{{invoice.id}}",
        IsInvoiceCalculatingMachine: "{{invoice.isCashRegister}}",
        InvSeries: "{{invoice.form}}{{invoice.serial}}",
        InvoiceName: "Hóa đơn giá trị gia tăng",
        InvDate: "{{invoice.date}}",
        CurrencyCode: "VND",
        ExchangeRate: 1,
        PaymentMethodName: "{{invoice.paymentMethod}}",
        BuyerLegalName: "{{invoice.buyer.name}}",
        BuyerFullName: "{{invoice.buyer.contactName}}",
        BuyerTaxCode: "{{invoice.buyer.taxCode|orNull}}",
        BuyerAddress: "{{invoice.buyer.address}}",
        BuyerEmail: "{{invoice.buyer.email|orNull}}",
        BuyerPhoneNumber: "{{invoice.buyer.phone|orNull}}",
        TotalSaleAmountOC: "{{invoice.subtotal}}",
        TotalSaleAmount: "{{invoice.subtotal}}",
        TotalDiscountAmountOC: "{{invoice.discount}}",
        TotalDiscountAmount: "{{invoice.discount}}",
        TotalAmountWithoutVATOC: "{{invoice.netAmount}}",
        TotalAmountWithoutVAT: "{{invoice.netAmount}}",
        TotalVATAmountOC: "{{invoice.taxAmount}}",
        TotalVATAmount: "{{invoice.taxAmount}}",
        TotalAmountOC: "{{invoice.total}}",
        TotalAmount: "{{invoice.total}}",
        TotalAmountInWords: "{{invoice.totalInWords}}",
        OriginalInvoiceDetail: { $each: "invoice.lines", $item: MISA_LINE },
        TaxRateInfo: [
          {
            VATRateName: "{{invoice.taxRate|vatName}}",
            AmountWithoutVATOC: "{{invoice.netAmount}}",
            VATAmountOC: "{{invoice.taxAmount}}",
          },
        ],
        OptionUserDefined: {
          MainCurrency: "VND",
          AmountDecimalDigits: "0",
          AmountOCDecimalDigits: "0",
          UnitPriceDecimalDigits: "2",
          UnitPriceOCDecimalDigits: "2",
          QuantityDecimalDigits: "2",
        },
      },
      IsSendEmail: false,
    },
  ],
};

const VNPT_INVOICE_XML = [
  "<DSHDon><HDon><key>{{invoice.id}}</key><DLHDon>",
  "<TTChung><{{vnpt.dateTag}}>{{invoice.date}}</{{vnpt.dateTag}}><DVTTe>VND</DVTTe><TGia>1</TGia><HTTToan>{{invoice.paymentMethod|xml}}</HTTToan></TTChung>",
  "<NDHDon><NMua><Ten>{{invoice.buyer.name|xml}}</Ten><MST>{{invoice.buyer.taxCode|xml}}</MST><DChi>{{invoice.buyer.address|xml}}</DChi>",
  "<SDThoai>{{invoice.buyer.phone|xml}}</SDThoai><DCTDTu>{{invoice.buyer.email|xml}}</DCTDTu><HVTNMHang>{{invoice.buyer.contactName|xml}}</HVTNMHang></NMua>",
  "<DSHHDVu>{{#invoice.lines}}<HHDVu><TChat>1</TChat><STT>{{item.no}}</STT><MHHDVu>{{item.code|xml}}</MHHDVu><THHDVu>{{item.name|xml}}</THHDVu>",
  "<DVTinh>{{item.unit|xml}}</DVTinh><SLuong>{{item.quantity}}</SLuong><DGia>{{item.unitPrice}}</DGia><STCKhau>{{item.discount}}</STCKhau>",
  "<ThTien>{{item.amount}}</ThTien><TSuat>{{item.taxRate}}</TSuat><TThue>{{item.taxAmount}}</TThue><TSThue>{{item.total}}</TSThue></HHDVu>{{/invoice.lines}}</DSHHDVu>",
  "<TToan><THTTLTSuat><LTSuat><TSuat>{{invoice.taxRate}}</TSuat><ThTien>{{invoice.netAmount}}</ThTien><TThue>{{invoice.taxAmount}}</TThue></LTSuat></THTTLTSuat>",
  "<TgTCThue>{{invoice.netAmount}}</TgTCThue><TgTThue>{{invoice.taxAmount}}</TgTThue><TgTTTBSo>{{invoice.total}}</TgTTTBSo><TgTTTBChu>{{invoice.totalInWords|xml}}</TgTTTBChu></TToan>",
  "</NDHDon></DLHDon></HDon></DSHDon>",
].join("");

const EASY_INVOICE_XML = [
  "<Invoices><Inv><Invoice><Ikey>{{invoice.id}}</Ikey><Buyer>{{invoice.buyer.contactName|xml}}</Buyer><CusName>{{invoice.buyer.name|xml}}</CusName>",
  "<CusTaxCode>{{invoice.buyer.taxCode|xml}}</CusTaxCode><CusAddress>{{invoice.buyer.address|xml}}</CusAddress><Email>{{invoice.buyer.email|xml}}</Email>",
  "<CusPhone>{{invoice.buyer.phone|xml}}</CusPhone><PaymentMethod>{{invoice.paymentMethod|xml}}</PaymentMethod><ArisingDate>{{invoice.dateVn}}</ArisingDate>",
  "<ExchangeRate>1</ExchangeRate><CurrencyUnit>VND</CurrencyUnit><Products>{{#invoice.lines}}<Product><Code>{{item.code|xml}}</Code><No>{{item.no}}</No>",
  "<ProdName>{{item.name|xml}}</ProdName><ProdUnit>{{item.unit|xml}}</ProdUnit><ProdQuantity>{{item.quantity}}</ProdQuantity><ProdPrice>{{item.unitPrice}}</ProdPrice>",
  "<DiscountAmount>{{item.discount}}</DiscountAmount><Total>{{item.amount}}</Total><VATRate>{{item.taxRate}}</VATRate><VATAmount>{{item.taxAmount}}</VATAmount>",
  "<Amount>{{item.total}}</Amount></Product>{{/invoice.lines}}</Products><Total>{{invoice.netAmount}}</Total><VATRate>{{invoice.taxRate}}</VATRate>",
  "<VATAmount>{{invoice.taxAmount}}</VATAmount><Amount>{{invoice.total}}</Amount><AmountInWords>{{invoice.totalInWords|xml}}</AmountInWords></Invoice></Inv></Invoices>",
].join("");

export const EINVOICE_PRESETS: EInvoicePreset[] = [
  {
    code: "viettel",
    label: "Viettel S-Invoice",
    confidence: "official_doc",
    note: "Đăng nhập theo tài liệu webservice V2.0 của Viettel; các trường hóa đơn đối chiếu thêm với mã nguồn cộng đồng. Chưa thử với tài khoản thật.",
    credentials: ["EINVOICE_USERNAME", "EINVOICE_PASSWORD"],
    template: {
      auth: {
        method: "POST",
        path: "/auth/login",
        bodyType: "json",
        body: { username: "{{credentials.username}}", password: "{{credentials.password}}" },
        token: "access_token",
      },
      publish: {
        method: "POST",
        path: "/services/einvoiceapplication/api/InvoiceAPI/InvoiceWS/createInvoice/{{credentials.taxCode}}",
        headers: { Cookie: "access_token={{auth.token}}" },
        bodyType: "json",
        body: {
          generalInvoiceInfo: {
            invoiceType: "{{invoice.form}}",
            templateCode: "{{invoice.templateCode}}",
            invoiceSeries: "{{invoice.serial}}",
            invoiceIssuedDate: "{{invoice.epochMs}}",
            transactionUuid: "{{invoice.id}}",
            currencyCode: "VND",
            exchangeRate: 1,
            adjustmentType: "1",
            paymentStatus: true,
            cusGetInvoiceRight: true,
          },
          buyerInfo: {
            buyerName: "{{invoice.buyer.contactName}}",
            buyerLegalName: "{{invoice.buyer.name}}",
            buyerTaxCode: "{{invoice.buyer.taxCode|orNull}}",
            buyerAddressLine: "{{invoice.buyer.address}}",
            buyerEmail: "{{invoice.buyer.email|orNull}}",
            buyerPhoneNumber: "{{invoice.buyer.phone|orNull}}",
          },
          payments: [{ paymentMethodName: "{{invoice.paymentMethod}}" }],
          itemInfo: {
            $each: "invoice.lines",
            $item: {
              lineNumber: "{{item.no}}",
              itemCode: "{{item.code}}",
              itemName: "{{item.name}}",
              unitName: "{{item.unit}}",
              quantity: "{{item.quantity}}",
              unitPrice: "{{item.unitPrice}}",
              itemDiscount: "{{item.discount}}",
              itemTotalAmountWithoutTax: "{{item.amount}}",
              taxPercentage: "{{item.viettelTaxRate}}",
              taxAmount: "{{item.taxAmount}}",
              itemTotalAmountWithTax: "{{item.total}}",
            },
          },
          taxBreakdowns: [
            {
              taxPercentage: "{{viettel.taxRate}}",
              taxableAmount: "{{invoice.netAmount}}",
              taxAmount: "{{invoice.taxAmount}}",
            },
          ],
          summarizeInfo: {
            sumOfTotalLineAmountWithoutTax: "{{invoice.netAmount}}",
            totalAmountWithoutTax: "{{invoice.netAmount}}",
            totalTaxAmount: "{{invoice.taxAmount}}",
            totalAmountWithTax: "{{invoice.total}}",
            totalAmountWithTaxInWords: "{{invoice.totalInWords}}",
            discountAmount: "{{invoice.discount}}",
          },
        },
      },
      response: {
        success: { path: "result.invoiceNo" },
        error: "description",
        invoiceNumber: "result.invoiceNo",
        lookupCode: "result.reservationCode",
        taxAuthorityCode: "result.codeOfTax",
      },
    },
  },
  {
    code: "misa",
    label: "MISA meInvoice",
    confidence: "community",
    note: `${COMMUNITY_NOTE} Địa chỉ API phải kết thúc bằng phần gốc đứng trước "auth/token".`,
    credentials: ["EINVOICE_USERNAME", "EINVOICE_PASSWORD", "EINVOICE_APP_ID"],
    template: {
      auth: {
        method: "POST",
        path: "/auth/token",
        headers: { CompanyTaxcode: "{{credentials.taxCode}}" },
        bodyType: "json",
        body: {
          appid: "{{credentials.appId}}",
          taxcode: "{{credentials.taxCode}}",
          username: "{{credentials.username}}",
          password: "{{credentials.password}}",
        },
        token: "Data",
      },
      publish: MISA_PUBLISH,
      response: {
        success: { path: "Data.$json.0.InvNo" },
        error: "Data.$json.0.DescriptionErrorCode",
        invoiceNumber: "Data.$json.0.InvNo",
        lookupCode: "Data.$json.0.TransactionID",
        taxAuthorityCode: "Data.$json.0.InvCode",
      },
    },
  },
  {
    code: "vnpt",
    label: "VNPT Invoice",
    confidence: "community",
    note: `${COMMUNITY_NOTE} Mẫu số thường có dạng 1/001. USERNAME/PASSWORD là tài khoản dịch vụ (username/password), USERNAME2/PASSWORD2 là tài khoản phát hành (Account/ACpass).`,
    credentials: ["EINVOICE_USERNAME", "EINVOICE_PASSWORD", "EINVOICE_USERNAME2", "EINVOICE_PASSWORD2"],
    template: {
      publish: {
        method: "POST",
        path: "/publishservice.asmx",
        headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '"http://tempuri.org/{{vnpt.operation}}"' },
        bodyType: "text",
        body: [
          '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>',
          '<{{vnpt.operation}} xmlns="http://tempuri.org/"><Account>{{credentials.username2|xml}}</Account><ACpass>{{credentials.password2|xml}}</ACpass>',
          "<xmlInvData>{{vnpt.invoiceXml|xml}}</xmlInvData><username>{{credentials.username|xml}}</username><password>{{credentials.password|xml}}</password>",
          "<pattern>{{invoice.templateCode|xml}}</pattern><serial>{{invoice.serial}}</serial><convert>0</convert></{{vnpt.operation}}></soap:Body></soap:Envelope>",
        ].join(""),
      },
      response: {
        success: { path: "regex:Result>(OK):" },
        error: "regex:Result>(ERR[^<]*)<",
        // OK:<mẫu>;<ký hiệu>-<fkey>_<số hóa đơn>
        invoiceNumber: "regex:Result>OK:[^<]*_(\\d+)<",
        lookupCode: "regex:-([0-9a-fA-F-]{36})_\\d+<",
      },
    },
  },
  {
    code: "easyinvoice",
    label: "EasyInvoice (SoftDreams)",
    confidence: "community",
    note: COMMUNITY_NOTE,
    credentials: ["EINVOICE_USERNAME", "EINVOICE_PASSWORD"],
    template: {
      publish: {
        method: "POST",
        path: "/api/publish/importAndPublishInvoice",
        headers: { Authentication: "{{easyInvoice.authentication}}" },
        bodyType: "json",
        body: { XmlData: "{{easyInvoice.invoiceXml}}", Pattern: "{{easyInvoice.pattern}}", Serial: "" },
      },
      response: {
        success: { path: "Status", equals: ["2"] },
        error: "Message",
        invoiceNumber: "Data.$json.Invoices.$json.0.No",
        lookupCode: "Data.$json.Invoices.$json.0.LookupCode",
        taxAuthorityCode: "Data.$json.Invoices.$json.0.TaxAuthorityCode",
      },
    },
  },
  {
    code: "minvoice",
    label: "M-Invoice",
    confidence: "community",
    note: COMMUNITY_NOTE,
    credentials: ["EINVOICE_USERNAME", "EINVOICE_PASSWORD"],
    template: {
      auth: {
        method: "POST",
        path: "/api/Account/Login",
        bodyType: "json",
        body: { username: "{{credentials.username}}", password: "{{credentials.password}}", ma_dvcs: "VP" },
        token: "token",
      },
      publish: {
        method: "POST",
        path: "/api/InvoiceApi78/SaveSign",
        headers: { Authorization: "Bear {{auth.token}}" },
        bodyType: "json",
        body: {
          editmode: "1",
          data: [
            {
              hoadon68_id: "{{invoice.id}}",
              inv_invoiceIssuedDate: "{{invoice.date}}",
              inv_invoiceSeries: "{{invoice.form}}{{invoice.serial}}",
              inv_currencyCode: "VND",
              inv_exchangeRate: 1,
              inv_paymentMethodName: "{{invoice.paymentMethod}}",
              inv_buyerDisplayName: "{{invoice.buyer.contactName}}",
              inv_buyerLegalName: "{{invoice.buyer.name}}",
              inv_buyerTaxCode: "{{invoice.buyer.taxCode|orNull}}",
              inv_buyerAddressLine: "{{invoice.buyer.address}}",
              inv_buyerEmail: "{{invoice.buyer.email|orNull}}",
              inv_discountAmount: "{{invoice.discount}}",
              inv_TotalAmountWithoutVat: "{{invoice.netAmount}}",
              inv_vatAmount: "{{invoice.taxAmount}}",
              inv_TotalAmount: "{{invoice.total}}",
              details: [
                {
                  data: {
                    $each: "invoice.lines",
                    $item: {
                      stt_rec0: "{{item.no}}",
                      tchat: 1,
                      inv_itemCode: "{{item.code}}",
                      inv_itemName: "{{item.name}}",
                      inv_unitCode: "{{item.unit}}",
                      inv_quantity: "{{item.quantity}}",
                      inv_unitPrice: "{{item.unitPrice}}",
                      inv_discountAmount: "{{item.discount}}",
                      inv_TotalAmountWithoutVat: "{{item.amount}}",
                      ma_thue: "{{item.taxRate}}",
                      inv_vatAmount: "{{item.taxAmount}}",
                      inv_TotalAmount: "{{item.total}}",
                    },
                  },
                },
              ],
            },
          ],
        },
      },
      response: {
        success: { path: "code", equals: ["00"] },
        error: "message",
        invoiceNumber: "data.inv_invoiceNumber",
        lookupCode: "data.sobaomat",
        taxAuthorityCode: "data.macqt",
      },
    },
  },
  {
    code: "custom",
    label: "Nhà cung cấp khác (FPT, BKAV, CyberBill, Fast...)",
    confidence: "custom",
    note: "Mẫu REST/JSON trống. Điền đường dẫn, tên trường và cách đọc kết quả theo tài liệu hãng cấp khi ký hợp đồng. Hãng bắt buộc mã hóa riêng nội dung gửi (như BKAV) cần viết thêm code.",
    credentials: ["EINVOICE_USERNAME", "EINVOICE_PASSWORD", "EINVOICE_API_TOKEN"],
    template: {
      publish: {
        method: "POST",
        path: "/invoices",
        headers: { Authorization: "Bearer {{credentials.apiToken}}" },
        bodyType: "json",
        body: {
          id: "{{invoice.id}}",
          form: "{{invoice.form}}",
          serial: "{{invoice.serial}}",
          date: "{{invoice.date}}",
          paymentMethod: "{{invoice.paymentMethod}}",
          buyer: {
            name: "{{invoice.buyer.name}}",
            taxCode: "{{invoice.buyer.taxCode}}",
            address: "{{invoice.buyer.address}}",
            email: "{{invoice.buyer.email}}",
          },
          items: {
            $each: "invoice.lines",
            $item: {
              name: "{{item.name}}",
              unit: "{{item.unit}}",
              quantity: "{{item.quantity}}",
              price: "{{item.unitPrice}}",
              amount: "{{item.amount}}",
              vatRate: "{{item.taxRate}}",
              vatAmount: "{{item.taxAmount}}",
            },
          },
          netAmount: "{{invoice.netAmount}}",
          vatAmount: "{{invoice.taxAmount}}",
          total: "{{invoice.total}}",
          totalInWords: "{{invoice.totalInWords}}",
        },
      },
      response: { success: { path: "invoiceNumber" }, error: "message", invoiceNumber: "invoiceNumber" },
    },
  },
];

/** Mẫu XML lồng bên trong request của VNPT và EasyInvoice. */
export const EMBEDDED_XML = { vnpt: VNPT_INVOICE_XML, easyInvoice: EASY_INVOICE_XML } as const;

export function findPreset(code: string): EInvoicePreset | undefined {
  return EINVOICE_PRESETS.find((preset) => preset.code === code);
}
