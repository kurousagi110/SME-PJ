// Service worker chỉ phục vụ quầy POS: cho phép mở lại /pos khi mất mạng.
// Không lưu phản hồi API. HTML của /pos là trang tĩnh, không chứa dữ liệu người dùng.
const CACHE = "sme-pos-v1";
const POS_URL = "/pos";
const STATIC_PREFIX = "/_next/static/";
const NAVIGATION_TIMEOUT_MS = 5000;
const MAX_ENTRIES = 500;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("sme-pos-") && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function store(request, response) {
  // Bỏ qua trang đăng nhập (do chuyển hướng) và phản hồi lỗi.
  if (!response.ok || response.redirected) return;
  const cache = await caches.open(CACHE);
  await cache.put(request, response);
}

async function trim() {
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  // Tệp cũ nhất nằm đầu danh sách; dọn bớt sau nhiều lần cập nhật phiên bản.
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES)).map((key) => cache.delete(key)));
}

async function openPos(request) {
  try {
    const response = await fetch(request, { signal: AbortSignal.timeout(NAVIGATION_TIMEOUT_MS) });
    if (response.status >= 500) throw new Error("server error");
    await store(POS_URL, response.clone());
    return response;
  } catch (err) {
    const cached = await caches.match(POS_URL);
    if (cached) return cached;
    throw err;
  }
}

async function openStatic(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  await store(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && url.pathname === POS_URL) event.respondWith(openPos(request));
  else if (url.pathname.startsWith(STATIC_PREFIX)) event.respondWith(openStatic(request));
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "cache-pos") return;
  const urls = event.data.urls.filter((url) => new URL(url).pathname.startsWith(STATIC_PREFIX));
  event.waitUntil(
    Promise.allSettled([
      fetch(POS_URL).then((response) => store(POS_URL, response)),
      ...urls.map((url) => openStatic(new Request(url))),
    ]).then(trim)
  );
});
