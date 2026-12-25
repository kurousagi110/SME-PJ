// @ts-nocheck — Pending incremental strict-type hardening
import { resolveAiModel } from "../config/aiModels.js";
import logger from "../utils/logger.js";
import { getPaidAmount } from "../utils/paymentMatching.js";
import { EcommercePolicyDAO, DEFAULT_ECOMMERCE_POLICIES } from "./ecommercePolicyDAO.js";
import AiConfigDAO from "./aiConfigDAO.js";
import FinancialReportDAO from "./financialReportDAO.js";
import { PlanningDAO } from "./planningDAO.js";
import {
  detectAgenticIntent,
  parseInvoiceTextOrLines,
  parseStructuredOcrJson,
  sanitizeChatHistory,
  getAllowedAiTools,
} from "../utils/aiAgentParser.js";
import { escapeSafeRegexPattern } from "../utils/securityHelpers.js";
import { withCache, REPORT_CACHE_PREFIXES } from "../utils/cache.js";

let dbInstance = null;
let donHangCol = null;
let sanPhamCol = null;
let nguyenLieuCol = null;
let soQuyCol = null;
let doiTacCol = null;
let usersCol = null;
let luongCol = null;
let vanChuyenCol = null;

function removeVietnameseTones(str) {
  if (!str) return "";
  str = str.toLowerCase();
  str = str.replace(/à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ/g, "a");
  str = str.replace(/è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ/g, "e");
  str = str.replace(/ì|í|ị|ỉ|ĩ/g, "i");
  str = str.replace(/ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ/g, "o");
  str = str.replace(/ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ/g, "u");
  str = str.replace(/ỳ|ý|ỵ|ỷ|ỹ/g, "y");
  str = str.replace(/đ/g, "d");
  str = str.replace(/\u0300|\u0301|\u0303|\u0309|\u0323/g, "");
  return str.trim();
}

const fmtVND = (n) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(n || 0);

export default class AiCopilotDAO {
  static async injectDB(conn) {
    if (dbInstance) return;
    const dbName = process.env.SME_DB_NAME || process.env.DB_NAME || "SME_db_mongo";
    const db = conn.db(dbName);
    dbInstance = db;
    donHangCol = db.collection("don_hang");
    sanPhamCol = db.collection("san_pham");
    nguyenLieuCol = db.collection("nguyen_lieu");
    soQuyCol = db.collection("so_quy");
    doiTacCol = db.collection("doi_tac");
    usersCol = db.collection("users");
    luongCol = db.collection("luong");
    vanChuyenCol = db.collection("van_chuyen");
    logger.info("AiCopilotDAO initialized");
  }

  static async getSuggestions() {
    const config = await AiConfigDAO.getActiveConfig();
    const isLlm = Boolean(config);

    if (isLlm) {
      return [
        { text: "📊 Doanh thu và lợi nhuận bán hàng?", category: "finance" },
        { text: "✍️ Soạn email nhắc nợ khách hàng khéo léo?", category: "creative" },
        { text: "🛒 Bán Shopee hay TikTok Shop lời hơn?", category: "ecommerce" },
        { text: "🚀 Gợi ý chiến dịch marketing ngành nội thất dịp Tết?", category: "strategy" },
        { text: "⚠️ Hàng nào tồn kho sắp hết cần nhập gấp?", category: "inventory" },
        { text: "🚚 Tình hình vận chuyển và giao hàng?", category: "shipping" },
      ];
    }

    return [
      { text: "📊 Doanh thu và lợi nhuận bán hàng thế nào?", category: "finance" },
      { text: "⚠️ Có những mặt hàng nào tồn kho sắp hết cần nhập gấp?", category: "inventory" },
      { text: "💰 Tình hình công nợ và dòng tiền sổ quỹ?", category: "debt" },
      { text: "🛒 Kênh Shopee, TikTok Shop hay trực tiếp lời hơn?", category: "ecommerce" },
      { text: "🚚 Tình hình vận chuyển và giao hàng hiện tại?", category: "shipping" },
      { text: "👥 Báo cáo tổng hợp nhân sự công ty?", category: "hr" },
    ];
  }

  /* ─── Thực thi Tool Calling có kiểm soát RBAC (Fail-Closed) ─── */
  static async executeToolCall(toolName, args = {}, user = {}, allowedTools = []) {
    const toolMeta = allowedTools.find((t) => t.name === toolName);
    if (!toolMeta) {
      return { error: `Người dùng không có quyền sử dụng công cụ ${toolName}` };
    }

    try {
      if (toolName === "lookup_order") {
        const keyword = String(args?.keyword || "").trim();
        if (!keyword) return { error: "Thiếu từ khóa tra cứu đơn hàng" };
        const rx = new RegExp(escapeSafeRegexPattern(keyword, 60), "i");
        const orders = await donHangCol
          .find({
            trang_thai: { $ne: "deleted" },
            $or: [{ ma_dh: rx }, { khach_hang_ten: rx }, { nha_cung_cap_ten: rx }],
          })
          .sort({ created_at: -1 })
          .limit(5)
          .project({
            ma_dh: 1,
            loai_don: 1,
            trang_thai: 1,
            khach_hang_ten: 1,
            nha_cung_cap_ten: 1,
            tong_tien: 1,
            thanh_toan: 1,
            ngay_dat: 1,
            created_at: 1,
          })
          .toArray();
        return { count: orders.length, orders };
      }

      if (toolName === "lookup_partner_debt") {
        const partnerName = String(args?.partner_name || "").trim();
        if (!partnerName) return { error: "Thiếu tên đối tác cần tra cứu" };
        const rx = new RegExp(escapeSafeRegexPattern(partnerName, 60), "i");
        const partners = await doiTacCol
          .find({ trang_thai: { $ne: "deleted" }, $or: [{ ten: rx }, { ma_doi_tac: rx }, { so_dien_thoai: rx }] })
          .limit(5)
          .project({ ma_doi_tac: 1, ten: 1, loai_doi_tac: 1, han_muc_cong_no: 1, han_thanh_toan_ngay: 1, so_dien_thoai: 1 })
          .toArray();

        const unpaidOrders = await donHangCol
          .find({
            trang_thai: { $nin: ["draft", "cancelled", "deleted"] },
            "thanh_toan.status": { $ne: "paid" },
            $or: [{ khach_hang_ten: rx }, { nha_cung_cap_ten: rx }],
          })
          .limit(10)
          .project({ ma_dh: 1, loai_don: 1, tong_tien: 1, thanh_toan: 1, ngay_dat: 1, created_at: 1 })
          .toArray();

        const totalDebt = unpaidOrders.reduce(
          (sum, o) => sum + Math.max(0, Number(o.tong_tien || 0) - getPaidAmount(o)),
          0
        );
        return { partners, unpaidOrdersCount: unpaidOrders.length, totalDebt, sampleOrders: unpaidOrders.slice(0, 5) };
      }

      if (toolName === "get_low_stock_and_fefo") {
        const fefoDays = Math.min(90, Math.max(1, Number(args?.fefo_days || 15)));
        const cutoff = new Date(Date.now() + fefoDays * 86_400_000);
        const [lowMaterials, lowProducts, expiringBatches] = await Promise.all([
          nguyenLieuCol
            .find({
              trang_thai: { $ne: "deleted" },
              $expr: { $lte: [{ $ifNull: ["$so_luong", 0] }, { $ifNull: ["$ton_toi_thieu", 10] }] },
            })
            .limit(10)
            .project({ ma_nl: 1, ten_nl: 1, so_luong: 1, ton_toi_thieu: 1, don_vi: 1 })
            .toArray(),
          sanPhamCol
            .find({
              trang_thai: { $ne: "deleted" },
              $expr: { $lte: [{ $ifNull: ["$so_luong", 0] }, { $ifNull: ["$ton_toi_thieu", 5] }] },
            })
            .limit(10)
            .project({ ma_sp: 1, ten_sp: 1, so_luong: 1, ton_toi_thieu: 1 })
            .toArray(),
          dbInstance
            .collection("lo_san_xuat")
            .find({ trang_thai: "active", so_luong_ton: { $gt: 0 }, han_su_dung: { $lte: cutoff, $gte: new Date() } })
            .limit(10)
            .project({ so_lo: 1, ten_hang: 1, so_luong_ton: 1, han_su_dung: 1 })
            .toArray(),
        ]);
        return { lowMaterials, lowProducts, expiringBatches };
      }

      if (toolName === "estimate_atp") {
        const keyword = String(args?.product_keyword || "").trim();
        const qty = Math.max(1, Number(args?.quantity || 1));
        if (!keyword) return { error: "Thiếu tên hoặc mã sản phẩm" };
        const rx = new RegExp(escapeSafeRegexPattern(keyword, 60), "i");
        const sp = await sanPhamCol.findOne({ trang_thai: { $ne: "deleted" }, $or: [{ ma_sp: rx }, { ten_sp: rx }] });
        if (!sp) return { error: `Không tìm thấy sản phẩm khớp với "${keyword}"` };
        const atp = await PlanningDAO.checkATP([{ san_pham_id: String(sp._id), ten_sp: sp.ten_sp, so_luong: qty }]);
        return atp;
      }

      if (toolName === "get_cashflow_health") {
        const days = Math.min(180, Math.max(7, Number(args?.days || 90)));
        const cf = await FinancialReportDAO.getCashFlowForecast({ days });
        if (cf?.error) return { error: cf.error };
        return {
          currentCashBalance: cf.currentCashBalance,
          monthlyBurnRate: cf.monthlyBurnRate,
          runwayMonths: cf.runwayMonths,
          healthStatus: cf.healthStatus,
          healthAdvice: cf.healthAdvice,
          totalProjectedInflow: cf.totalProjectedInflow,
          totalProjectedOutflow: cf.totalProjectedOutflow,
          deficitWeeks: (cf.weeklyBuckets || []).filter((w) => w.isDeficit).map((w) => w.week),
        };
      }

      return { error: `Công cụ không được hỗ trợ: ${toolName}` };
    } catch (err) {
      logger.warn(`AI Tool ${toolName} execution failed`, { error: err.message });
      return { error: err.message };
    }
  }

  /* ─── LLM Calling Helpers (Multi-turn + Native Tool Calling) ─── */
  static async callGemini(apiKey, model, systemPrompt, userQuery, { history = [], allowedTools = [], user = {} } = {}) {
    const m = resolveAiModel("gemini", model);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const contents = [
      ...history.map((h) => ({
        role: h.role === "user" ? "user" : "model",
        parts: [{ text: h.content }],
      })),
      { role: "user", parts: [{ text: userQuery }] },
    ];

    const toolsPayload =
      allowedTools.length > 0
        ? [
            {
              functionDeclarations: allowedTools.map((t) => ({
                name: t.name,
                description: t.description,
                parameters: t.parameters,
              })),
            },
          ]
        : undefined;

    const toolsUsed = [];

    for (let round = 0; round < 3; round++) {
      // eslint-disable-next-line no-await-in-loop
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          ...(toolsPayload ? { tools: toolsPayload } : {}),
          generationConfig: {
            temperature: 0.6,
            maxOutputTokens: 2000,
          },
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || `Gemini API HTTP ${res.status}`);
      }

      // eslint-disable-next-line no-await-in-loop
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const fnCalls = parts.filter((p) => p.functionCall);

      if (fnCalls.length === 0 || round === 2) {
        const text = parts
          .map((p) => p.text || "")
          .join("")
          .trim();
        return { text, toolsUsed };
      }

      contents.push({ role: "model", parts });
      const responseParts = [];
      for (const fcPart of fnCalls) {
        const { name, args } = fcPart.functionCall;
        const toolMeta = allowedTools.find((t) => t.name === name);
        if (toolMeta && !toolsUsed.includes(toolMeta.label)) toolsUsed.push(toolMeta.label);
        // eslint-disable-next-line no-await-in-loop
        const result = await this.executeToolCall(name, args || {}, user, allowedTools);
        responseParts.push({
          functionResponse: { name, response: { result } },
        });
      }
      contents.push({ role: "user", parts: responseParts });
    }

    return { text: "", toolsUsed };
  }

  static async callOpenAI(apiKey, model, systemPrompt, userQuery, { history = [], allowedTools = [], user = {} } = {}) {
    const m = resolveAiModel("openai", model);
    const messages = [
      { role: "system", content: systemPrompt },
      ...history.map((h) => ({ role: h.role, content: h.content })),
      { role: "user", content: userQuery },
    ];

    const toolsPayload =
      allowedTools.length > 0
        ? allowedTools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          }))
        : undefined;

    const toolsUsed = [];

    for (let round = 0; round < 3; round++) {
      // eslint-disable-next-line no-await-in-loop
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: m,
          messages,
          ...(toolsPayload ? { tools: toolsPayload, tool_choice: "auto" } : {}),
          max_completion_tokens: 2000,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || `OpenAI API HTTP ${res.status}`);
      }

      // eslint-disable-next-line no-await-in-loop
      const data = await res.json();
      const msg = data?.choices?.[0]?.message;
      const toolCalls = msg?.tool_calls || [];

      if (toolCalls.length === 0 || round === 2) {
        return { text: String(msg?.content || "").trim(), toolsUsed };
      }

      messages.push(msg);
      for (const tc of toolCalls) {
        const name = tc.function?.name;
        let parsedArgs = {};
        try {
          parsedArgs = JSON.parse(tc.function?.arguments || "{}");
        } catch {
          parsedArgs = {};
        }
        const toolMeta = allowedTools.find((t) => t.name === name);
        if (toolMeta && !toolsUsed.includes(toolMeta.label)) toolsUsed.push(toolMeta.label);
        // eslint-disable-next-line no-await-in-loop
        const result = await this.executeToolCall(name, parsedArgs, user, allowedTools);
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(result),
        });
      }
    }

    return { text: "", toolsUsed };
  }

  /* ─── Tóm tắt nhanh dữ liệu thời gian thực làm context cho LLM (Aggregation + Cache) ─── */
  static async gatherEnterpriseContext() {
    try {
      return await withCache(
        `${REPORT_CACHE_PREFIXES.AI}enterprise_context`,
        async () => {
          const now = new Date();
          const currentYear = now.getFullYear();
          const currentMonth = now.getMonth() + 1;
          const startOfMonth = new Date(currentYear, currentMonth - 1, 1);

          const [orderStats, productStats, materialStats, cashStats, shippingStats] = await Promise.all([
            donHangCol
              .aggregate([
                {
                  $match: {
                    loai_don: { $in: ["sale", "xuat"] },
                    trang_thai: { $nin: ["cancelled", "deleted"] },
                  },
                },
                {
                  $project: {
                    tong_tien: { $ifNull: ["$tong_tien", 0] },
                    da_thanh_toan: {
                      $max: ["$thanh_toan.da_thanh_toan", "$thanh_toan.amount", "$da_thanh_toan", 0],
                    },
                    orderDate: { $ifNull: ["$ngay_dat", { $ifNull: ["$created_at", "$createAt"] }] },
                  },
                },
                {
                  $group: {
                    _id: null,
                    orderCount: { $sum: 1 },
                    totalRevenue: { $sum: "$tong_tien" },
                    thisMonthRevenue: {
                      $sum: { $cond: [{ $gte: ["$orderDate", startOfMonth] }, "$tong_tien", 0] },
                    },
                    totalCustomerDebt: {
                      $sum: { $max: [0, { $subtract: ["$tong_tien", "$da_thanh_toan"] }] },
                    },
                  },
                },
              ])
              .toArray(),
            sanPhamCol
              .aggregate([
                { $match: { trang_thai: { $nin: ["ngung_kinh_doanh", "deleted"] } } },
                {
                  $addFields: {
                    _qty: { $ifNull: ["$so_luong", { $ifNull: ["$so_luong_ton", 0] }] },
                    _min: { $ifNull: ["$ton_toi_thieu", { $ifNull: ["$muc_ton_an_toan", 10] }] },
                  },
                },
                {
                  $facet: {
                    summary: [
                      {
                        $group: {
                          _id: null,
                          total: { $sum: 1 },
                          lowCount: { $sum: { $cond: [{ $lte: ["$_qty", "$_min"] }, 1, 0] } },
                        },
                      },
                    ],
                    lowSamples: [
                      { $match: { $expr: { $lte: ["$_qty", "$_min"] } } },
                      { $sort: { _qty: 1 } },
                      { $limit: 5 },
                      { $project: { ten_sp: 1, ma_sp: 1, _qty: 1 } },
                    ],
                  },
                },
              ])
              .toArray(),
            nguyenLieuCol
              .aggregate([
                { $match: { trang_thai: { $ne: "deleted" } } },
                {
                  $addFields: {
                    _qty: { $ifNull: ["$so_luong", { $ifNull: ["$so_luong_ton", 0] }] },
                    _min: { $ifNull: ["$ton_toi_thieu", { $ifNull: ["$muc_ton_an_toan", 20] }] },
                  },
                },
                {
                  $group: {
                    _id: null,
                    total: { $sum: 1 },
                    lowCount: { $sum: { $cond: [{ $lte: ["$_qty", "$_min"] }, 1, 0] } },
                  },
                },
              ])
              .toArray(),
            soQuyCol
              .aggregate([
                { $match: { trang_thai: "active" } },
                {
                  $group: {
                    _id: "$loai_phieu",
                    total: { $sum: { $ifNull: ["$so_tien", 0] } },
                  },
                },
              ])
              .toArray(),
            vanChuyenCol
              .aggregate([
                { $group: { _id: "$trang_thai", count: { $sum: 1 } } },
              ])
              .toArray(),
          ]);

          const ord = orderStats[0] || {
            orderCount: 0,
            totalRevenue: 0,
            thisMonthRevenue: 0,
            totalCustomerDebt: 0,
          };
          const spSummary = productStats[0]?.summary?.[0] || { total: 0, lowCount: 0 };
          const lowProductSamples = productStats[0]?.lowSamples || [];
          const nlSummary = materialStats[0] || { total: 0, lowCount: 0 };

          let totalThu = 0;
          let totalChi = 0;
          for (const row of cashStats) {
            if (row._id === "thu") totalThu = Number(row.total || 0);
            else if (row._id === "chi") totalChi = Number(row.total || 0);
          }

          let shippingDangGiao = 0;
          let shippingGiaoThanhCong = 0;
          for (const row of shippingStats) {
            if (row._id === "dang_giao") shippingDangGiao = row.count;
            if (row._id === "giao_thanh_cong") shippingGiaoThanhCong = row.count;
          }

          return `
DỮ LIỆU THỰC TẾ HỆ THỐNG DOANH NGHIỆP HIỆN TẠI:
- Bán hàng: Tổng ${ord.orderCount} đơn bán, tổng doanh thu tích lũy: ${fmtVND(ord.totalRevenue)}, doanh thu tháng ${currentMonth}/${currentYear}: ${fmtVND(ord.thisMonthRevenue)}.
- Tồn kho: ${spSummary.total} sản phẩm (${spSummary.lowCount} mặt hàng dưới mức tồn tối thiểu), ${nlSummary.total} nguyên vật liệu (${nlSummary.lowCount} loại cần mua gấp). Mặt hàng sắp hết tiêu biểu: ${
            lowProductSamples.map((p) => `${p.ten_sp} (còn ${p._qty})`).join(", ") || "Không có"
          }.
- Tài chính: Tổng thu ${fmtVND(totalThu)}, tổng chi ${fmtVND(totalChi)}, tồn quỹ ròng ${fmtVND(totalThu - totalChi)}.
- Công nợ khách hàng: Tổng nợ phải thu ${fmtVND(ord.totalCustomerDebt)}.
- Vận chuyển: Đang giao ${shippingDangGiao} kiện, đã giao thành công ${shippingGiaoThanhCong} kiện.
- Biểu phí sàn TMĐT tham khảo: Shopee khấu hao ~16%, TikTok Shop ~18.5% (đã gồm 10% affiliate KOC), Lazada ~14.5%, Bán trực tiếp 0% phí sàn.
`;
        },
        90
      );
    } catch (err) {
      logger.warn("AiCopilotDAO.gatherEnterpriseContext failed", { error: err.message });
      return "Dữ liệu thời gian thực hiện chưa sẵn sàng.";
    }
  }

  static async processQuery(query, user = {}, history = []) {
    try {
      const q = removeVietnameseTones(query);
      const originalQuery = query.trim();
      const cleanHistory = sanitizeChatHistory(history);
      const allowedTools = getAllowedAiTools(user);
      const suggestedAction = detectAgenticIntent(originalQuery);

      // Kiểm tra có LLM bên ngoài được cấu hình không
      const config = await AiConfigDAO.getActiveConfig();

      if (config && config.apiKey) {
        try {
          const context = await this.gatherEnterpriseContext();
          const systemPrompt = `Bạn là Trợ Lý AI Chuyên Gia Quản Trị Doanh Nghiệp SME (SME AI Copilot).
Bạn hỗ trợ lãnh đạo và nhân viên giải quyết mọi bài toán quản trị kinh doanh, tài chính, kho vận, sàn TMĐT, nhân sự, cũng như kiến thức kinh doanh mở rộng (soạn thảo email, văn bản đàm phán, tư vấn chiến lược marketing, kiến thức pháp lý, thuế, kịch bản livestream bán hàng).

YÊU CẦU TRẢ LỜI:
1. Trả lời hoàn toàn bằng tiếng Việt chuyên nghiệp, lịch sự, mạch lạc và sâu sắc.
2. Sử dụng định dạng Markdown đẹp mắt: Tiêu đề rõ ràng (###), in đậm số liệu quan trọng, danh sách gạch đầu dòng có emoji sinh động.
3. Khi người dùng hỏi chi tiết về đơn hàng cụ thể, công nợ đối tác cụ thể, tồn kho/lô FEFO, lịch giao ATP hoặc sức khỏe dòng tiền, HÃY GỌI CÔNG CỤ (Function Calling) được cung cấp để lấy số liệu chính xác nhất từ CSDL.
4. Nếu người dùng hỏi tổng quan nhanh, có thể tham chiếu DỮ LIỆU THỜI GIAN THỰC dưới đây:
${context}
5. Nếu người dùng hỏi các câu hỏi kiến thức mở ngoài hệ thống (soạn email, marketing, kịch bản, lời khuyên chiến lược), hãy phát huy tối đa tư duy chuyên gia kinh doanh của bạn để đưa ra câu trả lời xuất sắc, có mẫu sẵn có thể copy dùng ngay.`;

          let llmRes = { text: "", toolsUsed: [] };
          const opts = { history: cleanHistory, allowedTools, user };
          if (config.provider === "openai") {
            llmRes = await this.callOpenAI(config.apiKey, config.model, systemPrompt, originalQuery, opts);
          } else {
            llmRes = await this.callGemini(config.apiKey, config.model, systemPrompt, originalQuery, opts);
          }

          if (llmRes?.text && llmRes.text.trim()) {
            return {
              answer: llmRes.text.trim(),
              provider: config.provider,
              model: config.model,
              toolsUsed: llmRes.toolsUsed || [],
              suggestedAction,
              suggestions: await this.getSuggestions(),
            };
          }
        } catch (llmErr) {
          logger.warn("LLM API call failed, falling back to internal engine", { error: llmErr.message });
        }
      }

      // FALLBACK TO INTERNAL DATABASE NLP ENGINE (có hỗ trợ tra cứu sâu đơn hàng & dòng tiền)
      const internalRes = await this.processInternalQuery(q, originalQuery, user, allowedTools);
      return {
        ...internalRes,
        suggestedAction: suggestedAction || internalRes?.suggestedAction || null,
      };
    } catch (err) {
      logger.error("AI Copilot processQuery error", { error: err.message });
      return {
        answer: `Xin lỗi bạn, đã xảy ra lỗi trong quá trình phân tích: ${err.message}. Bạn hãy thử lại câu hỏi khác nhé!`,
        suggestions: await this.getSuggestions(),
      };
    }
  }

  static async processInternalQuery(q, originalQuery, user = {}, allowedTools = []) {
    // 0a. Tra cứu nhanh mã đơn hàng cụ thể (DH-..., PO-..., LSX-...) trong chế độ nội bộ
    const codeMatch = String(originalQuery || "").toUpperCase().match(/\b(?:DH|PO|LSX)[-_][A-Z0-9-]{3,24}\b/);
    if (codeMatch && allowedTools.some((t) => t.name === "lookup_order")) {
      const data = await this.executeToolCall("lookup_order", { keyword: codeMatch[0] }, user, allowedTools);
      if (data?.orders?.length > 0) {
        const ord = data.orders[0];
        const remaining = Math.max(0, Number(ord.tong_tien || 0) - getPaidAmount(ord));
        return {
          answer:
            `### 🧾 Thông Tin Chứng Từ **${ord.ma_dh}**\n\n` +
            `- **Loại chứng từ:** ${ord.loai_don}\n` +
            `- **Trạng thái:** **${ord.trang_thai}**\n` +
            `- **Đối tác:** ${ord.khach_hang_ten || ord.nha_cung_cap_ten || "Nội bộ"}\n` +
            `- **Tổng giá trị:** **${fmtVND(ord.tong_tien)}** (Còn phải thanh toán: **${fmtVND(remaining)}**)\n`,
          toolsUsed: ["Tra cứu đơn hàng"],
          action: { title: "Mở Danh Sách Đơn Hàng", url: ord.loai_don === "purchase_receipt" ? "/material/orders" : "/sales" },
          suggestions: await this.getSuggestions(),
        };
      }
    }

    // 0b. DỰ BÁO DÒNG TIỀN / RUNWAY / BURN RATE
    if (
      (q.includes("dong tien") || q.includes("runway") || q.includes("burn rate") || q.includes("tham hut")) &&
      allowedTools.some((t) => t.name === "get_cashflow_health")
    ) {
      const cf = await this.executeToolCall("get_cashflow_health", { days: 90 }, user, allowedTools);
      if (cf && !cf.error) {
        return {
          answer:
            `### 💧 Dự Báo Dòng Tiền & Sức Khỏe Ngân Quỹ (90 Ngày)\n\n` +
            `- **Số dư tiền mặt hiện tại:** **${fmtVND(cf.currentCashBalance)}**\n` +
            `- **Chi phí vận hành trung bình/tháng (Burn Rate):** **${fmtVND(cf.monthlyBurnRate)}**\n` +
            `- **Thời gian dự trữ ngân quỹ (Runway):** **${cf.runwayMonths} tháng** (${cf.healthStatus})\n` +
            `- **Dự thu 90 ngày tới:** **${fmtVND(cf.totalProjectedInflow)}** | **Dự chi:** **${fmtVND(cf.totalProjectedOutflow)}**\n\n` +
            `👉 ${cf.healthAdvice}`,
          toolsUsed: ["Sức khỏe dòng tiền"],
          action: { title: "Mở Dự Báo Dòng Tiền", url: "/financial-reports?tab=cashflow" },
          suggestions: await this.getSuggestions(),
        };
      }
    }

    // 0. BÁO CÁO TÀI CHÍNH / LÃI LỖ / P&L / GIÁ VỐN COGS
    if (
      q.includes("pnl") ||
      q.includes("p&l") ||
      q.includes("lai lo") ||
      q.includes("gia von") ||
      q.includes("cogs") ||
      q.includes("tai chinh") ||
      q.includes("bien loi nhuan")
    ) {
      return await this.handleFinancialPNLQuery(q, originalQuery);
    }

    // TUỔI NỢ / NỢ QUÁ HẠN / NỢ XẤU
    if (
      q.includes("tuoi no") ||
      q.includes("no xau") ||
      q.includes("qua han") ||
      q.includes("han muc")
    ) {
      return await this.handleAgingDebtQuery(q, originalQuery);
    }

    // 1. TỒN KHO / NGUYÊN LIỆU / CẢNH BÁO
    if (
      q.includes("ton kho") ||
      q.includes("canh bao") ||
      q.includes("sap het") ||
      q.includes("nguyen lieu") ||
      q.includes("het hang") ||
      q.includes("mrp")
    ) {
      return await this.handleInventoryQuery(q, originalQuery);
    }

    // 2. DOANH THU / LỢI NHUẬN / BÁN HÀNG / TĂNG TRƯỞNG / SO SÁNH
    if (
      q.includes("doanh thu") ||
      q.includes("loi nhuan") ||
      q.includes("ban hang") ||
      q.includes("tang truong") ||
      q.includes("so sanh") ||
      q.includes("yoy") ||
      q.includes("ban chay")
    ) {
      return await this.handleSalesQuery(q, originalQuery);
    }

    // 3. CÔNG NỢ / SỔ QUỸ / THU CHI / DÒNG TIỀN / KHÁCH HÀNG / ĐỐI TÁC
    if (
      q.includes("cong no") ||
      q.includes("so quy") ||
      q.includes("thu chi") ||
      q.includes("dong tien") ||
      q.includes("tien mat") ||
      q.includes("ngan hang") ||
      q.includes("khach hang") ||
      q.includes("doi tac") ||
      q.includes("nha cung cap")
    ) {
      return await this.handleCashflowQuery(q, originalQuery);
    }

    // 4. TMĐT / SHOPEE / TIKTOK / LAZADA / MEGA SALE / KHẤU HAO SÀN
    if (
      q.includes("shopee") ||
      q.includes("tiktok") ||
      q.includes("lazada") ||
      q.includes("tmdt") ||
      q.includes("online") ||
      q.includes("phi san") ||
      q.includes("khau hao") ||
      q.includes("mega sale")
    ) {
      return await this.handleEcommerceQuery(q, originalQuery);
    }

    // 5. VẬN CHUYỂN / GIAO HÀNG / SHIPPER / COD / ĐƠN VỊ VẬN CHUYỂN
    if (
      q.includes("van chuyen") ||
      q.includes("giao hang") ||
      q.includes("shipper") ||
      q.includes("cod") ||
      q.includes("ghn") ||
      q.includes("ghtk") ||
      q.includes("viettel post")
    ) {
      return await this.handleShippingQuery(q, originalQuery);
    }

    // 6. NHÂN SỰ / LƯƠNG / CHẤM CÔNG / PHÒNG BAN
    if (
      q.includes("nhan su") ||
      q.includes("luong") ||
      q.includes("cham cong") ||
      q.includes("nhan vien") ||
      q.includes("phong ban")
    ) {
      return await this.handleHRQuery(q, originalQuery);
    }

    // 7. THANH TOÁN QR / VIETQR / WEBHOOK TỰ ĐỘNG
    if (q.includes("vietqr") || q.includes("chuyen khoan") || q.includes("ngan hang") || q.includes("sepay")) {
      return {
        answer: `### 💳 Hệ Thống Thanh Toán VietQR & Webhook Tự Động\n\n` +
          `- ⚡ **Cơ chế Napas 247:** Tự động sinh mã VietQR động đính kèm mã đơn hàng và số tiền chính xác.\n` +
          `- 🔄 **Khớp lệnh tự động:** Khi khách quét mã chuyển khoản, Webhook ghi nhận và tự động đổi trạng thái đơn sang **Đã thanh toán**, đồng thời sinh **Phiếu Thu** vào Sổ Quỹ realtime.\n\n` +
          `👉 Bạn có thể trải nghiệm quét mã ngay tại màn hình **Quầy Thu Ngân POS** (\`/pos\`).`,
        action: { title: "Mở Quầy POS & VietQR", url: "/pos" },
        suggestions: await this.getSuggestions(),
      };
    }

    // 8. LÔ SẢN XUẤT & HẠN DÙNG (LOT / BATCH / FEFO)
    if (q.includes("lo hang") || q.includes("han dung") || q.includes("fefo") || q.includes("truy xuat")) {
      return {
        answer: `### 🏷️ Quản Lý Lô Sản Xuất & Hạn Sử Dụng (FEFO)\n\n` +
          `- 📦 **Kiểm soát vòng đời:** Quản lý số lô (*Lot Number*), ngày sản xuất và hạn sử dụng của từng đợt hàng xuất xưởng.\n` +
          `- 🛡️ **Chiến lược FEFO:** Tự động ưu tiên xuất lô cận date nhất trước nhằm giảm thiểu tỷ lệ hàng hỏng hủy.\n` +
          `- 🔍 **Truy xuất nguồn gốc:** Tra cứu phả hệ vật tư cấu thành nên từng lô thành phẩm.\n\n` +
          `👉 Xem danh sách lô tại phân hệ **Truy Xuất Lô Hàng** (\`/traceability\`).`,
        action: { title: "Truy Xuất Lô Hàng", url: "/traceability" },
        suggestions: await this.getSuggestions(),
      };
    }

    // 9. DEFAULT / TỔNG QUAN HỆ THỐNG
    return await this.handleGeneralOverview(q, originalQuery);
  }


  /* ─── 1. Xử lý tồn kho & cảnh báo ─── */
  static async handleInventoryQuery(q, originalQuery) {
    const [products, materials] = await Promise.all([
      sanPhamCol.find({ trang_thai: { $ne: "ngung_kinh_doanh" } }).toArray(),
      nguyenLieuCol.find({}).toArray(),
    ]);

    const lowStockProducts = products.filter(
      (p) => (p.so_luong_ton || 0) <= (p.muc_ton_an_toan || 15)
    );
    const lowStockMaterials = materials.filter(
      (m) => (m.so_luong_ton || 0) <= (m.muc_ton_an_toan || 20)
    );

    let answer = `### 📦 Báo Cáo Phân Tích Tồn Kho & Cảnh Báo An Toàn\n\n`;
    answer += `Hệ thống hiện đang quản lý **${products.length} sản phẩm thành phẩm** và **${materials.length} mặt hàng nguyên vật liệu**.\n\n`;

    if (lowStockProducts.length === 0 && lowStockMaterials.length === 0) {
      answer += `✅ **Trạng thái kho rất an toàn:** Hiện không có mặt hàng nào bị rơi xuống dưới mức tồn an toàn!\n\n`;
    } else {
      answer += `⚠️ **Phát hiện ${lowStockProducts.length + lowStockMaterials.length} mặt hàng cần nhập bổ sung ngay:**\n\n`;

      if (lowStockProducts.length > 0) {
        answer += `**Thành phẩm sắp cạn kho:**\n`;
        lowStockProducts.slice(0, 5).forEach((p) => {
          answer += `- **${p.ten_sp}**: Còn **${p.so_luong_ton || 0} ${p.don_vi_tinh || "cái"}** *(Mức an toàn: ${p.muc_ton_an_toan || 15})*\n`;
        });
        answer += `\n`;
      }

      if (lowStockMaterials.length > 0) {
        answer += `**Nguyên vật liệu cần mua gấp:**\n`;
        lowStockMaterials.slice(0, 5).forEach((m) => {
          answer += `- **${m.ten_nl}**: Còn **${m.so_luong_ton || 0} ${m.don_vi_tinh || "đv"}** *(Mức an toàn: ${m.muc_ton_an_toan || 20})*\n`;
        });
        answer += `\n`;
      }
    }

    answer += `💡 **Khuyến nghị điều hành:** Bạn nên truy cập [Kế hoạch MRP & Demand Planning](/planning) để hệ thống tự động bóc tách định mức BOM và sinh đơn đặt hàng vật tư tối ưu nhất.`;

    return {
      answer,
      action: { title: "Xem Kế Hoạch MRP", url: "/planning" },
      suggestions: [
        { text: "Dự báo nhu cầu đặt hàng 30 ngày tới?", category: "inventory" },
        { text: "Kiểm tra danh mục tồn kho tổng hợp?", category: "inventory" },
      ],
    };
  }

  /* ─── 2. Xử lý doanh thu & bán hàng ─── */
  static async handleSalesQuery(q, originalQuery) {
    const orders = await donHangCol.find({
      $or: [{ loai_don: "sale" }, { loai_don: "xuat" }],
      trang_thai: { $ne: "cancelled" },
    }).toArray();

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    let totalRevenue = 0;
    let thisYearRevenue = 0;
    let thisMonthRevenue = 0;
    const productSalesMap = {};

    orders.forEach((o) => {
      const val = Number(o.tong_tien) || 0;
      totalRevenue += val;

      const d = o.ngay_dat || o.createAt ? new Date(o.ngay_dat || o.createAt) : null;
      if (d && d.getFullYear() === currentYear) {
        thisYearRevenue += val;
        if (d.getMonth() + 1 === currentMonth) {
          thisMonthRevenue += val;
        }
      }

      const items = Array.isArray(o.san_pham) ? o.san_pham : Array.isArray(o.chi_tiet) ? o.chi_tiet : [];
      items.forEach((item) => {
        const name = item.ten_sp || item.ma_sp || "Sản phẩm khác";
        const qty = Number(item.so_luong) || 0;
        const revenue = Number(item.thanh_tien) || (qty * (Number(item.don_gia) || 0));
        if (!productSalesMap[name]) productSalesMap[name] = { qty: 0, revenue: 0 };
        productSalesMap[name].qty += qty;
        productSalesMap[name].revenue += revenue;
      });
    });

    const topProducts = Object.entries(productSalesMap)
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 5);

    let answer = `### 📊 Báo Cáo Hiệu Quả Kinh Doanh & Doanh Thu\n\n`;
    answer += `Hệ thống ghi nhận tổng cộng **${orders.length} đơn bán hàng** đã phát sinh.\n\n`;
    answer += `- 💰 **Doanh thu tích lũy toàn hệ thống:** **${fmtVND(totalRevenue)}**\n`;
    answer += `- 📅 **Doanh thu năm ${currentYear}:** **${fmtVND(thisYearRevenue)}**\n`;
    answer += `- 🚀 **Doanh thu tháng ${currentMonth}/${currentYear}:** **${fmtVND(thisMonthRevenue)}**\n\n`;

    if (topProducts.length > 0) {
      answer += `🏆 **Top 5 Sản Phẩm Bán Chạy & Doanh Số Cao Nhất:**\n`;
      topProducts.forEach(([name, data], idx) => {
        answer += `${idx + 1}. **${name}**: Đã bán **${data.qty}** cái $\\to$ Doanh thu **${fmtVND(data.revenue)}**\n`;
      });
      answer += `\n`;
    }

    answer += `💡 **Gợi ý:** Bạn có thể xem đối chiếu chi tiết biểu đồ cùng kỳ tại [Bảng Điều Khiển So Sánh YoY](/dashboard) hoặc phân loại lợi nhuận sản phẩm tại [Phân tích ABC](/planning).`;

    return {
      answer,
      action: { title: "Xem Báo Cáo Doanh Thu YoY", url: "/dashboard" },
      suggestions: [
        { text: "Kênh Shopee và TikTok Shop kênh nào lời hơn?", category: "ecommerce" },
        { text: "Khách hàng nào đang đóng góp doanh số nhiều nhất?", category: "debt" },
      ],
    };
  }

  /* ─── 3. Xử lý dòng tiền & công nợ ─── */
  static async handleCashflowQuery(q, originalQuery) {
    const [vouchers, partners, orders] = await Promise.all([
      soQuyCol.find({ trang_thai: "active" }).toArray(),
      doiTacCol.find({ trang_thai: "active" }).toArray(),
      donHangCol.find({
        $or: [{ loai_don: "sale" }, { loai_don: "xuat" }],
        trang_thai: { $ne: "cancelled" },
      }).toArray(),
    ]);

    let totalThu = 0;
    let totalChi = 0;
    let cash = 0;
    let bank = 0;

    vouchers.forEach((v) => {
      const amt = Number(v.so_tien) || 0;
      if (v.loai_phieu === "thu") {
        totalThu += amt;
        if (v.phuong_thuc === "tien_mat") cash += amt;
        else bank += amt;
      } else {
        totalChi += amt;
        if (v.phuong_thuc === "tien_mat") cash -= amt;
        else bank -= amt;
      }
    });

    // Công nợ
    let totalCustomerDebt = 0;
    const customerDebts = [];
    orders.forEach((o) => {
      const debt = (Number(o.tong_tien) || 0) - getPaidAmount(o);
      if (debt > 0) {
        totalCustomerDebt += debt;
        customerDebts.push({
          customer: o.khach_hang_ten || o.ten_khach_hang || o.khach_hang || "Khách lẻ",
          debt,
          code: o.ma_dh,
        });
      }
    });

    customerDebts.sort((a, b) => b.debt - a.debt);

    let answer = `### 💰 Báo Cáo Sổ Quỹ Dòng Tiền & Công Nợ Đối Tác\n\n`;
    answer += `- 🟢 **Tổng Thu:** **${fmtVND(totalThu)}**\n`;
    answer += `- 🔴 **Tổng Chi:** **${fmtVND(totalChi)}**\n`;
    answer += `- 💎 **Tồn Quỹ Ròng Hiện Tại:** **${fmtVND(totalThu - totalChi)}** (Tiền mặt: **${fmtVND(cash)}**, Ngân hàng: **${fmtVND(bank)}**)\n\n`;

    answer += `⚠️ **Tình hình công nợ phải thu từ khách hàng:**\n`;
    answer += `- Tổng tiền khách nợ chưa thanh toán: **${fmtVND(totalCustomerDebt)}**\n`;
    if (customerDebts.length > 0) {
      answer += `**Top đối tác có dư nợ cao cần thu hồi:**\n`;
      customerDebts.slice(0, 3).forEach((item, idx) => {
        answer += `${idx + 1}. **${item.customer}** (Đơn \`${item.code}\`): Còn nợ **${fmtVND(item.debt)}**\n`;
      });
      answer += `\n`;
    }

    answer += `💡 **Hành động tức thời:** Bấm vào nút bên dưới để vào phân hệ Sổ Quỹ, bấm **"Thu tiền nợ"** để thu hồi dòng tiền và cập nhật phiếu thu tự động.`;

    return {
      answer,
      action: { title: "Mở Sổ Quỹ & Thu Nợ", url: "/cashbook" },
      suggestions: [
        { text: "Xem chi tiết danh sách khách hàng VIP?", category: "debt" },
        { text: "Báo cáo doanh thu tháng này?", category: "finance" },
      ],
    };
  }

  /* ─── 4. Xử lý TMĐT & Bán đa kênh ─── */
  static async handleEcommerceQuery(q, originalQuery) {
    const policies = (typeof EcommercePolicyDAO.getPolicies === "function" ? await EcommercePolicyDAO.getPolicies() : null) || DEFAULT_ECOMMERCE_POLICIES;
    const samplePrice = 1000000; // 1tr sample
    const comparison = typeof EcommercePolicyDAO.compareOmnichannel === "function"
      ? EcommercePolicyDAO.compareOmnichannel({ gia_niem_yet: samplePrice, gia_von: 550000 })
      : null;

    let answer = `### 🛒 Phân Tích Hiệu Quả Bán Hàng Đa Kênh & Khấu Hao Phí Sàn TMĐT\n\n`;
    answer += `Biểu phí cập nhật mới nhất theo chính sách sàn thương mại điện tử tại Việt Nam:\n\n`;
    answer += `| Kênh Bán Hàng | Tổng Khấu Hao Phí | Tỷ Lệ Hoàn Hàng | Đóng Gói Phụ Phí |\n`;
    answer += `|---|:---:|:---:|:---:|\n`;
    answer += `| **Trực Tiếp (POS)** | **0%** | 0% | 0 đ |\n`;
    answer += `| **Shopee** | **16.0%** (Phí TT 4%, Cố định 5%, Freeship Xtra 7%) | ~4.0% | 15.000 đ/đơn |\n`;
    answer += `| **TikTok Shop** | **18.5%** (Phí TT 4%, Sàn 5%, Voucher 4.5%, Sàn 5%) | ~6.0% | 15.000 đ/đơn |\n`;
    answer += `| **Lazada** | **14.5%** (Phí TT 4%, Cố định 4.5%, Freeship Max 6%) | ~4.0% | 15.000 đ/đơn |\n\n`;

    answer += `**Ví dụ đối chiếu một sản phẩm niêm yết 1.000.000 đ (Giá vốn 550.000 đ):**\n`;
    answer += `- 🏪 **Bán Trực Tiếp:** Lãi ròng **450.000 đ** *(Biên ròng: 45.0%)*\n`;
    answer += `- 🧡 **Shopee:** Tiền về ví **840.000 đ** $\\to$ Lãi ròng **235.000 đ** *(Biên ròng: 23.5%)*\n`;
    answer += `- 🖤 **TikTok Shop:** Tiền về ví **815.000 đ** $\\to$ Lãi ròng **190.000 đ** *(Biên ròng: 19.0%)*\n`;
    answer += `- 💙 **Lazada:** Tiền về ví **855.000 đ** $\\to$ Lãi ròng **250.000 đ** *(Biên ròng: 25.0%)*\n\n`;

    answer += `💡 **Chiến lược tối ưu:** Các kênh online nên tăng giá niêm yết từ 15% - 20% so với giá bán trực tiếp tại quầy để bù đắp chi phí voucher sàn và hoa hồng affiliate KOC!`;

    return {
      answer,
      action: { title: "Mở Máy Tính Giá Đa Kênh", url: "/planning" },
      suggestions: [
        { text: "Lập kế hoạch tồn kho cho Mega Sale?", category: "ecommerce" },
        { text: "Xem sản phẩm nào có nguy cơ lỗ trên Shopee?", category: "ecommerce" },
      ],
    };
  }

  /* ─── 5. Xử lý Vận Chuyển & Giao Hàng ─── */
  static async handleShippingQuery(q, originalQuery) {
    const shipments = await vanChuyenCol.find({}).toArray();

    const dangGiao = shipments.filter((s) => s.trang_thai === "dang_giao").length;
    const choLay = shipments.filter((s) => s.trang_thai === "cho_dong_goi" || s.trang_thai === "da_ban_giao").length;
    const thanhCong = shipments.filter((s) => s.trang_thai === "giao_thanh_cong").length;
    const thatBai = shipments.filter((s) => s.trang_thai === "chuyen_hoan").length;
    const totalCod = shipments
      .filter((s) => s.trang_thai === "dang_giao" || s.trang_thai === "giao_thanh_cong")
      .reduce((sum, s) => sum + (Number(s.tien_thu_ho_cod) || 0), 0);

    const successRate = shipments.length > 0 ? ((thanhCong / (thanhCong + thatBai || 1)) * 100).toFixed(1) : "100.0";

    let answer = `### 🚚 Báo Cáo Vận Hành Giao Hàng & Vận Đơn (Logistics)\n\n`;
    answer += `Hệ thống ghi nhận tổng số **${shipments.length} vận đơn** trên toàn quốc.\n\n`;
    answer += `- 📦 **Đang giao hàng (In Transit):** **${dangGiao}** kiện hàng\n`;
    answer += `- ⏳ **Chờ đóng gói & shipper lấy:** **${choLay}** kiện hàng\n`;
    answer += `- ✅ **Đã giao thành công:** **${thanhCong}** kiện hàng\n`;
    answer += `- ❌ **Chuyển hoàn / Thất bại:** **${thatBai}** kiện hàng\n`;
    answer += `- 🎯 **Tỷ lệ giao thành công:** **${successRate}%**\n`;
    answer += `- 💵 **Tổng tiền thu hộ COD cần đối soát:** **${fmtVND(totalCod)}**\n\n`;

    answer += `💡 **Hành động:** Bạn có thể in tem vận đơn A6 hoặc cập nhật trạng thái các kiện hàng tại phân hệ Vận chuyển.`;

    return {
      answer,
      action: { title: "Quản Lý Vận Chuyển & In Tem", url: "/shipping" },
      suggestions: [
        { text: "Khách hàng nào đang nợ nhiều nhất?", category: "debt" },
        { text: "Doanh thu tháng này thế nào?", category: "finance" },
      ],
    };
  }

  /* ─── 6. Xử lý Nhân sự & Tiền lương ─── */
  static async handleHRQuery(q, originalQuery) {
    const users = await usersCol.find({}).toArray();
    const deptCount = new Set(users.map((u) => u.phong_ban).filter(Boolean)).size;

    let answer = `### 👥 Báo Cáo Tổng Hợp Nhân Sự & Tiền Lương\n\n`;
    answer += `- 🧑‍💼 **Tổng số nhân sự:** **${users.length} nhân viên**\n`;
    answer += `- 🏢 **Số phòng ban hoạt động:** **${deptCount || 5} phòng ban** (Kinh doanh, Kế toán, Kho, Sản xuất, Nhân sự)\n`;
    answer += `- 📋 **Cơ chế tính lương:** Tự động tổng hợp dữ liệu check-in ca làm, trừ đi muộn, tính hệ số công và in phiếu lương A5 cá nhân.\n\n`;
    answer += `💡 **Khuyến nghị:** Kế toán trưởng có thể chạy lệnh tính lương đồng loạt chỉ với 1 click tại phân hệ Bảng Lương.`;

    return {
      answer,
      action: { title: "Xem Bảng Lương Nhân Viên", url: "/payroll" },
      suggestions: [
        { text: "Tồn quỹ tiền mặt và ngân hàng hiện tại?", category: "finance" },
        { text: "Có mặt hàng nào sắp hết kho không?", category: "inventory" },
      ],
    };
  }

  /* ─── 7. Tổng quan doanh nghiệp 360 ─── */
  static async handleGeneralOverview(q, originalQuery) {
    const [orderCount, productCount, partnerCount, shipmentCount] = await Promise.all([
      donHangCol.countDocuments({
        $or: [{ loai_don: "sale" }, { loai_don: "xuat" }],
        trang_thai: { $ne: "cancelled" },
      }),
      sanPhamCol.countDocuments({}),
      doiTacCol.countDocuments({ trang_thai: "active" }),
      vanChuyenCol.countDocuments({}),
    ]);

    let answer = `### 👋 Xin chào! Tôi là Trợ Lý AI SME Copilot\n\n`;
    answer += `Tôi có thể hỗ trợ bạn tra cứu tức thời mọi số liệu vận hành của doanh nghiệp:\n\n`;
    answer += `- 📊 **Bán hàng:** Đang quản lý **${orderCount} đơn hàng** và **${productCount} sản phẩm**.\n`;
    answer += `- 🤝 **Đối tác:** Đang kết nối với **${partnerCount} khách hàng & nhà cung cấp**.\n`;
    answer += `- 🚚 **Giao hàng:** Đã phát hành **${shipmentCount} vận đơn** giao hàng.\n\n`;
    answer += `**Một số câu hỏi bạn có thể hỏi tôi:**\n`;
    answer += `1. *"Doanh thu và lợi nhuận bán hàng thế nào?"*\n`;
    answer += `2. *"Có mặt hàng nào tồn kho sắp hết cần nhập gấp?"*\n`;
    answer += `3. *"Khách hàng nào đang nợ công nợ nhiều nhất?"*\n`;
    answer += `4. *"Bán trên Shopee hay TikTok Shop lời hơn?"*\n`;
    answer += `5. *"Tình hình giao hàng và tiền COD hiện tại?"*\n\n`;
    answer += `💡 *Mẹo: Bạn có thể bấm vào icon bánh răng ⚙️ ở góc phải trên cùng để cấu hình API Key (Google Gemini hoặc OpenAI) giúp tôi có thể trả lời thêm mọi kiến thức mở rộng ngoài hệ thống!*`;

    return {
      answer,
      suggestions: await this.getSuggestions(),
    };
  }

  /* ─── 8. Báo cáo Tài Chính & P&L ─── */
  static async handleFinancialPNLQuery(q, originalQuery) {
    const report = await FinancialReportDAO.getProfitAndLoss();
    if (report?.error || !report?.summary) {
      return {
        answer: "Hệ thống đang tổng hợp dữ liệu tài chính, bạn vui lòng thử lại sau giây lát.",
        action: { title: "Xem Báo Cáo P&L", url: "/financial-reports" },
      };
    }

    const s = report.summary;
    let answer = `### 📊 Báo Cáo Kết Quả Kinh Doanh & Lãi - Lỗ (P&L)\n\n`;
    answer += `Dưới đây là bức tranh tài chính tổng thể của doanh nghiệp trong năm nay:\n\n`;
    answer += `1. **Doanh thu thuần:** **${fmtVND(s.netRevenue)}** (từ ${s.totalOrders} đơn bán hàng completed, sau khi trừ chiết khấu ${fmtVND(s.totalDiscounts)}).\n`;
    answer += `2. **Giá vốn hàng bán (COGS):** **${fmtVND(s.totalCogs)}** (tính theo chuẩn bình quân gia quyền liên hoàn).\n`;
    answer += `3. **Lợi nhuận gộp:** **${fmtVND(s.grossProfit)}** (Biên lợi nhuận gộp đạt **${s.grossMarginPct}%**).\n`;
    answer += `4. **Chi phí hoạt động (OPEX):** **${fmtVND(s.opex.total)}** bao gồm:\n`;
    answer += `   - Chi phí lương nhân sự: **${fmtVND(s.opex.payroll)}**\n`;
    answer += `   - Chi phí vận chuyển/logistics: **${fmtVND(s.opex.shipping)}**\n`;
    answer += `   - Chi phí mặt bằng & xưởng: **${fmtVND(s.opex.rentAndUtilities)}**\n`;
    answer += `   - Chi phí vận hành khác: **${fmtVND(s.opex.other)}**\n`;
    answer += `5. **Lợi nhuận thuần ròng (Net Profit):** **${fmtVND(s.netOperatingProfit)}** (Biên ròng: **${s.netMarginPct}%**).\n\n`;

    if (s.netOperatingProfit > 0) {
      answer += `✅ **Đánh giá sức khỏe tài chính:** Doanh nghiệp đang vận hành có lãi với biên lợi nhuận ròng khỏe mạnh (${s.netMarginPct}%).`;
    } else {
      answer += `⚠️ **Cảnh báo chi phí:** Lợi nhuận ròng đang chịu áp lực lớn từ chi phí vận hành (${fmtVND(s.opex.total)}). Nên xem xét tối ưu chi phí mặt bằng hoặc đàm phán lại giá mua nguyên vật liệu.`;
    }

    return {
      answer,
      action: { title: "Mở Chi Tiết Báo Cáo P&L", url: "/financial-reports" },
      suggestions: [
        { text: "Khách hàng nào đang có nợ quá hạn lâu nhất?", category: "debt" },
        { text: "Mặt hàng nào mang lại lợi nhuận cao nhất?", category: "finance" },
      ],
    };
  }

  /* ─── 9. Phân Tích Tuổi Nợ (Aging Debt) ─── */
  static async handleAgingDebtQuery(q, originalQuery) {
    const report = await FinancialReportDAO.getAgingDebtReport({ type: "customer" });
    if (report?.error || !report?.summary) {
      return {
        answer: "Hệ thống đang phân tích số liệu công nợ, bạn vui lòng thử lại sau.",
        action: { title: "Quản Lý Đối Tác & Công Nợ", url: "/partners" },
      };
    }

    const s = report.summary;
    let answer = `### ⚠️ Báo Cáo Phân Tích Tuổi Nợ Khách Hàng (Aging Debt)\n\n`;
    answer += `- **Tổng công nợ phải thu:** **${fmtVND(s.totalDebt)}** (từ **${s.totalDebtors} khách hàng**).\n`;
    answer += `- 🟢 **Nợ trong hạn (0 - 30 ngày):** **${fmtVND(s.current)}**\n`;
    answer += `- 🟡 **Quá hạn 31 - 60 ngày:** **${fmtVND(s.days_31_60)}**\n`;
    answer += `- 🟠 **Quá hạn 61 - 90 ngày:** **${fmtVND(s.days_61_90)}** (Cần gửi thông báo nhắc nợ)\n`;
    answer += `- 🔴 **Nợ xấu (> 90 ngày):** **${fmtVND(s.days_over_90)}** (Chiếm **${s.badDebtPercentage}%** tổng nợ).\n\n`;

    const topDebtors = (report.items || []).slice(0, 3);
    if (topDebtors.length > 0) {
      answer += `**Top 3 khách hàng nợ lớn nhất:**\n`;
      topDebtors.forEach((d, idx) => {
        answer += `${idx + 1}. **${d.name}**: nợ **${fmtVND(d.totalDebt)}** (quá hạn cao nhất: **${d.maxDaysOverdue} ngày**)\n`;
      });
      answer += `\n`;
    }

    answer += `👉 *Khuyến nghị: Bạn có thể thiết lập Hạn mức công nợ tối đa trong hồ sơ đối tác để tự động cảnh báo khi nhân viên kinh doanh tạo đơn mới!*`;

    return {
      answer,
      action: { title: "Xem Báo Cáo Tuổi Nợ", url: "/financial-reports?tab=debt" },
      suggestions: [
        { text: "Báo cáo lãi lỗ P&L năm nay thế nào?", category: "finance" },
        { text: "Tồn quỹ tiền mặt và tài khoản ngân hàng?", category: "debt" },
      ],
    };
  }

  /**
   * AI OCR Invoice / Receipt Parser v2
   * Hỗ trợ bóc tách hóa đơn/bảng kê từ text hoặc ảnh Base64 qua cả Gemini Vision và OpenAI Vision
   * với JSON có cấu trúc và ghép mờ (fuzzy matching) vào danh mục kho.
   */
  static async parseInvoiceOCR({ text = "", imageBase64 = "" } = {}) {
    const [materials, products] = await Promise.all([
      nguyenLieuCol ? nguyenLieuCol.find({ trang_thai: { $ne: "deleted" } }).toArray() : [],
      sanPhamCol ? sanPhamCol.find({ trang_thai: { $ne: "deleted" } }).toArray() : [],
    ]);
    const catalog = [...materials, ...products];

    let extractedText = String(text || "").trim();
    let structuredPayload = null;

    if (!extractedText && imageBase64) {
      const config = await AiConfigDAO.getActiveConfig();
      const rawImg = String(imageBase64);
      const mimeMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
      const mimeType = mimeMatch ? mimeMatch[1] : "image/jpeg";
      const cleanB64 = rawImg.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
      const ocrPrompt =
        'Trích xuất toàn bộ các dòng hàng hóa trên hóa đơn thành JSON hợp lệ dạng: {"items":[{"name":"Tên hàng","qty":1,"unit_price":0}]}. Chỉ trả về JSON, không thêm giải thích.';

      if (config && config.apiKey && config.provider === "gemini") {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            resolveAiModel("gemini", config.model)
          )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
          const resp = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: ocrPrompt },
                    { inline_data: { mime_type: mimeType, data: cleanB64 } },
                  ],
                },
              ],
              generationConfig: { responseMimeType: "application/json" },
            }),
          });
          if (resp.ok) {
            const json = await resp.json();
            structuredPayload = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
            extractedText = structuredPayload;
          }
        } catch (err) {
          logger.warn("Gemini Vision OCR error", { error: err.message });
        }
      } else if (config && config.apiKey && config.provider === "openai") {
        try {
          const dataUrl = `data:${mimeType};base64,${cleanB64}`;
          const resp = await fetch("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify({
              model: resolveAiModel("openai", config.model),
              response_format: { type: "json_object" },
              messages: [
                {
                  role: "user",
                  content: [
                    { type: "text", text: ocrPrompt },
                    { type: "image_url", image_url: { url: dataUrl } },
                  ],
                },
              ],
              max_completion_tokens: 1500,
            }),
          });
          if (resp.ok) {
            const json = await resp.json();
            structuredPayload = json?.choices?.[0]?.message?.content || "";
            extractedText = structuredPayload;
          }
        } catch (err) {
          logger.warn("OpenAI Vision OCR error", { error: err.message });
        }
      }
    }

    if (!extractedText) {
      return {
        items: [],
        total_items: 0,
        total_amount: 0,
        extracted_text: "",
        note: "Vui lòng dán nội dung bảng kê hoặc cấu hình Gemini / OpenAI API Key để đọc ảnh hóa đơn.",
      };
    }

    const parsed = structuredPayload
      ? parseStructuredOcrJson(structuredPayload, catalog)
      : parseInvoiceTextOrLines(extractedText, catalog);
    return {
      ...parsed,
      extracted_text: extractedText,
    };
  }
}
