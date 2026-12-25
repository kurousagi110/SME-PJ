// In-memory TTL cache với in-flight promise deduplication (chống thundering herd)
// + scoped report invalidation + giới hạn tối đa số key + unref() sweep timer.

interface CacheEntry<T = unknown> {
  value: T;
  expiresAt: number;
}

const DEFAULT_TTL_SEC = 60;
const MAX_ENTRIES = 1000;

const store = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();

const sweepTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, entry] of store.entries()) {
    if (entry.expiresAt <= now) {
      store.delete(k);
    }
  }
}, 120_000);

if (typeof sweepTimer.unref === "function") {
  sweepTimer.unref();
}

export const REPORT_CACHE_PREFIXES = {
  DASHBOARD: "dashboard:",
  FINANCIAL: "financial:",
  PLANNING: "planning:",
  AI: "ai:",
  CRM: "crm:",
  RECOMMENDATIONS: "rec:",
} as const;

export function cacheGet<T = unknown>(key: string): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    store.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function cacheSet<T = unknown>(
  key: string,
  value: T,
  ttl: number = DEFAULT_TTL_SEC
): void {
  const ttlSec =
    Number.isFinite(Number(ttl)) && Number(ttl) > 0 ? Number(ttl) : DEFAULT_TTL_SEC;
  if (!store.has(key) && store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }
  store.set(key, {
    value,
    expiresAt: Date.now() + ttlSec * 1000,
  });
}

export function cacheInvalidate(prefix: string): number {
  let removed = 0;
  for (const k of store.keys()) {
    if (k.startsWith(prefix)) {
      store.delete(k);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Xóa đồng loạt cache của các nhóm báo cáo bị ảnh hưởng sau thao tác ghi dữ liệu.
 */
export function invalidateReportCaches(
  prefixes: readonly string[] = [
    REPORT_CACHE_PREFIXES.DASHBOARD,
    REPORT_CACHE_PREFIXES.FINANCIAL,
    REPORT_CACHE_PREFIXES.PLANNING,
    REPORT_CACHE_PREFIXES.AI,
    REPORT_CACHE_PREFIXES.CRM,
    REPORT_CACHE_PREFIXES.RECOMMENDATIONS,
  ]
): number {
  let removed = 0;
  for (const prefix of prefixes) {
    removed += cacheInvalidate(prefix);
  }
  return removed;
}

/**
 * Cache-aside kết hợp in-flight deduplication: nhiều request đồng thời cùng key
 * chỉ thực thi fetcher 1 lần duy nhất; lỗi không bao giờ bị cache.
 */
export async function withCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttl?: number
): Promise<T> {
  const hit = cacheGet<T>(key);
  if (hit !== undefined) return hit;

  if (inFlight.has(key)) {
    return inFlight.get(key) as Promise<T>;
  }

  const promise = Promise.resolve()
    .then(() => fetcher())
    .then((value) => {
      const hasErrorField =
        value !== null &&
        typeof value === "object" &&
        "error" in (value as Record<string, unknown>) &&
        Boolean((value as Record<string, unknown>).error);

      if (value !== undefined && !hasErrorField) {
        cacheSet(key, value, ttl);
      }
      return value;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

const cacheAdapter = {
  get: cacheGet,
  set: cacheSet,
  del: (keys: string | string[]): void => {
    const arr = Array.isArray(keys) ? keys : [keys];
    for (const k of arr) store.delete(k);
  },
  keys: (): string[] => Array.from(store.keys()),
  flushAll: (): void => store.clear(),
};

export default cacheAdapter;
