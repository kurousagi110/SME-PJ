/** Model mặc định và bảng thay thế cho model đã ngừng hoặc sắp ngừng (đối chiếu trang deprecations 12/2026). */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";

const RETIRED_MODELS: Readonly<Record<string, string>> = {
  "gemini-1.5-flash": DEFAULT_GEMINI_MODEL,
  "gemini-1.5-pro": DEFAULT_GEMINI_MODEL,
  "gemini-2.0-flash": DEFAULT_GEMINI_MODEL,
  "gemini-2.5-flash": DEFAULT_GEMINI_MODEL,
  "gpt-4o-mini": DEFAULT_OPENAI_MODEL,
  "gpt-3.5-turbo": DEFAULT_OPENAI_MODEL,
};

/** Trả về model dùng được, tự đổi model cũ đã lưu trong ai_settings. */
export function resolveAiModel(provider: string | undefined, model?: string | null): string {
  const requested = model?.trim();
  if (requested) return RETIRED_MODELS[requested] ?? requested;
  return provider === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL;
}
