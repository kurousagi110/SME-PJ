import type { Extractor, JsonValue } from "./types.js";

export type TemplateContext = Record<string, unknown>;

const PLACEHOLDER = /\{\{\s*([\w.]+)((?:\s*\|\s*\w+)*)\s*\}\}/g;
const SINGLE_PLACEHOLDER = /^\{\{\s*([\w.]+)((?:\s*\|\s*\w+)*)\s*\}\}$/;
const BLOCK = /\{\{#(\w+(?:\.\w+)*)\}\}([\s\S]*?)\{\{\/\1\}\}/g;
const MAX_REGEX_INPUT = 200_000;

const escapeXml = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const FILTERS: Record<string, (value: unknown) => unknown> = {
  xml: escapeXml,
  string: (value) => String(value ?? ""),
  orNull: (value) => (value === "" || value === undefined ? null : value),
  /** 8 → "8%", -1 → "KCT" (cách ghi thuế suất của MISA). */
  vatName: (value) => (Number(value) === -1 ? "KCT" : `${Number(value)}%`),
};

function readPath(source: unknown, path: string): unknown {
  let current = source;
  for (const key of path.split(".")) {
    if (key === "$json") {
      if (typeof current === "string") {
        try {
          current = JSON.parse(current);
        } catch {
          return undefined;
        }
      }
      continue;
    }
    if (current === null || typeof current !== "object" || !Object.hasOwn(current, key)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function resolve(context: TemplateContext, path: string, filters: string): unknown {
  const value = readPath(context, path);
  if (value === undefined) throw new Error(`Mẫu dùng biến không tồn tại: {{${path}}}`);
  return filters.split("|").map((f) => f.trim()).filter(Boolean).reduce((acc, name) => {
    const filter = FILTERS[name];
    if (!filter) throw new Error(`Mẫu dùng bộ lọc không tồn tại: ${name}`);
    return filter(acc);
  }, value);
}

const renderPlaceholders = (text: string, context: TemplateContext): string =>
  text.replace(PLACEHOLDER, (_match, path: string, filters: string) => String(resolve(context, path, filters) ?? ""));

/**
 * Thay {{biến}} trong chuỗi; hỗ trợ khối lặp {{#invoice.lines}}...{{/invoice.lines}} cho mẫu XML.
 * Từng đoạn chỉ được thay một lần, nên tên hàng có chứa "{{...}}" không bị hiểu thành biến.
 */
export function renderText(template: string, context: TemplateContext): string {
  let result = "";
  let cursor = 0;
  for (const match of template.matchAll(BLOCK)) {
    const list = resolve(context, match[1], "");
    if (!Array.isArray(list)) throw new Error(`Khối lặp {{#${match[1]}}} không phải danh sách`);
    result += renderPlaceholders(template.slice(cursor, match.index), context);
    result += list.map((item) => renderPlaceholders(match[2], { ...context, item })).join("");
    cursor = match.index + match[0].length;
  }
  return result + renderPlaceholders(template.slice(cursor), context);
}

/**
 * Dựng body JSON: chuỗi chỉ gồm một {{biến}} giữ nguyên kiểu số/boolean,
 * `{ "$each": "invoice.lines", "$item": {...} }` lặp theo danh sách với biến `item`.
 */
export function renderJson(node: JsonValue, context: TemplateContext): unknown {
  if (typeof node === "string") {
    const single = SINGLE_PLACEHOLDER.exec(node);
    return single ? resolve(context, single[1], single[2]) : renderText(node, context);
  }
  if (Array.isArray(node)) return node.map((child) => renderJson(child, context));
  if (node === null || typeof node !== "object") return node;
  if (typeof node.$each === "string") {
    const list = resolve(context, node.$each, "");
    if (!Array.isArray(list)) throw new Error(`$each "${node.$each}" không phải danh sách`);
    return list.map((item) => renderJson(node.$item ?? null, { ...context, item }));
  }
  return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, renderJson(child, context)]));
}

/** Lấy một giá trị từ response; trả null khi không có. */
export function extract(extractor: Extractor | undefined, body: string): string | null {
  if (!extractor) return null;
  if (extractor.startsWith("regex:")) {
    return new RegExp(extractor.slice(6)).exec(body.slice(0, MAX_REGEX_INPUT))?.[1] ?? null;
  }
  const value = readPath(body, `$json.${extractor}`);
  if (value === null || value === undefined) return null;
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
