import type {
  Collection,
  CreateIndexesOptions,
  Document,
  IndexDescriptionInfo,
  IndexSpecification,
} from "mongodb";
import logger from "../utils/logger.js";

const NAMESPACE_NOT_FOUND = 26;

/** Liệt kê index; collection chưa tồn tại (database mới) được coi là chưa có index nào. */
export async function listIndexes(col: Collection<Document>): Promise<IndexDescriptionInfo[]> {
  try {
    return await col.indexes();
  } catch (err: unknown) {
    if ((err as { code?: number }).code === NAMESPACE_NOT_FOUND) return [];
    throw err;
  }
}

/**
 * Tạo index thường nếu chưa tồn tại (idempotent khi khởi động).
 */
export async function ensureNormalIndex(
  col: Collection<Document>,
  keySpec: Record<string, 1 | -1 | "text" | "2dsphere">,
  options: CreateIndexesOptions = {}
): Promise<void> {
  const tag = options.name || col.collectionName;
  const indexes = await listIndexes(col);
  const existed = indexes.find((i) => _sameKey(i.key, keySpec));
  if (existed) {
    const wantUnique = Boolean(options.unique);
    const haveUnique = Boolean(existed.unique);
    if (wantUnique !== haveUnique) {
      logger.warn(
        `[indexes] [${tag}] Index key exists but unique mismatch — skip. Set REBUILD_INDEXES=true to drop & recreate.`
      );
    }
    return;
  }
  await col.createIndex(keySpec as IndexSpecification, options);
}

/**
 * Tạo text index tuân thủ giới hạn 1 text index / collection của MongoDB.
 */
export async function ensureTextIndex(
  col: Collection<Document>,
  keySpec: Record<string, "text" | 1 | -1>,
  options: CreateIndexesOptions = {}
): Promise<void> {
  const tag = options.name || col.collectionName;
  const rebuild = String(process.env.REBUILD_TEXT_INDEX || "").toLowerCase() === "true";
  const indexes = await listIndexes(col);

  const desiredWeights = options.weights || _weightsFromKeySpec(keySpec);
  const desiredLang = options.default_language || "none";

  const existing = indexes.find(_isTextIndex);

  if (!existing) {
    await col.createIndex(keySpec as IndexSpecification, {
      ...options,
      name: options.name || "search_text",
      default_language: desiredLang,
    });
    return;
  }

  const weightsMatch =
    JSON.stringify(existing.weights || {}) === JSON.stringify(desiredWeights);
  const langMatch = (existing.default_language || "english") === desiredLang;
  if (weightsMatch && langMatch) return;

  if (!rebuild) {
    logger.warn(
      `[indexes] [${tag}] Text index '${existing.name}' already exists with different config — skip. ` +
        `Set REBUILD_TEXT_INDEX=true to drop & recreate.`
    );
    return;
  }

  try {
    if (existing.name) {
      await col.dropIndex(existing.name);
      logger.info(`[indexes] [${tag}] Dropped old text index: ${existing.name}`);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.warn(`[indexes] [${tag}] dropIndex failed: ${msg}`);
  }

  await col.createIndex(keySpec as IndexSpecification, {
    ...options,
    name: options.name || "search_text",
    default_language: desiredLang,
  });
  logger.info(`[indexes] [${tag}] Created text index: ${options.name || "search_text"}`);
}

function _sameKey(
  a: Record<string, unknown> = {},
  b: Record<string, unknown> = {}
): boolean {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

function _isTextIndex(idx: IndexDescriptionInfo): boolean {
  const key = (idx?.key || {}) as Record<string, unknown>;
  return Boolean(key._fts) || Object.values(key).includes("text");
}

function _weightsFromKeySpec(keySpec: Record<string, unknown> = {}): Record<string, number> {
  const w: Record<string, number> = {};
  for (const k of Object.keys(keySpec)) {
    if (keySpec[k] === "text") w[k] = 1;
  }
  return w;
}
