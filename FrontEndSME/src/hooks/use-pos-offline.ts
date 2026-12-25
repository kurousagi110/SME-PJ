"use client";

import * as React from "react";
import type { PosProductItem } from "@/app/actions/pos";
import { createOrderId, sendCheckout, toTempCode } from "@/lib/pos-offline/checkout-client";
import { listQueuedOrders, loadSnapshot, removeQueuedOrder, saveQueuedOrder, saveSnapshot } from "@/lib/pos-offline/db";
import type { CheckoutOutcome, PosCashier, PosSnapshot, QueuedOrder } from "@/lib/pos-offline/types";

const SYNC_INTERVAL_MS = 15_000;
const SYNC_LOCK = "sme-pos-sync";

function subscribeNetwork(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Mỗi lúc chỉ một tab gửi hàng đợi. Trình duyệt không hỗ trợ khóa thì vẫn an toàn vì server chống trùng. */
async function withSyncLock(work: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return work();
  await navigator.locks.request(SYNC_LOCK, { ifAvailable: true }, async (lock) => {
    if (lock) await work();
  });
}

function registerServiceWorker(): void {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  void navigator.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      // Lần mở đầu tiên trang tải xong trước khi service worker chạy, nên gửi danh sách tệp để lưu bù.
      const urls = performance.getEntriesByType("resource").map((entry) => entry.name).filter((url) => url.includes("/_next/static/"));
      registration.active?.postMessage({ type: "cache-pos", urls });
    })
    .catch(() => undefined);
}

interface UsePosOfflineOptions {
  /** Người đang đăng nhập; null khi chưa tải được hồ sơ. */
  cashier: PosCashier | null;
  products: PosProductItem[];
  onSynced: (count: number) => void;
  onReconnect: () => void;
}

export function usePosOffline({ cashier, products, onSynced, onReconnect }: UsePosOfflineOptions) {
  const isOnline = React.useSyncExternalStore(subscribeNetwork, () => navigator.onLine, () => true);
  // Wi-Fi vẫn báo có mạng nhưng gọi server không được thì cũng coi như mất mạng.
  const [isServerDown, setIsServerDown] = React.useState(false);
  const [orders, setOrders] = React.useState<QueuedOrder[]>([]);
  const [snapshot, setSnapshot] = React.useState<PosSnapshot | null>(null);
  const [needsLogin, setNeedsLogin] = React.useState(false);

  const reload = React.useCallback(async () => {
    const queued = await listQueuedOrders();
    setOrders(queued);
    return queued;
  }, []);

  React.useEffect(() => {
    registerServiceWorker();
    void navigator.storage?.persist?.();
    void Promise.all([listQueuedOrders(), loadSnapshot()])
      .then(([queued, saved]) => {
        setOrders(queued);
        setSnapshot(saved);
      })
      .catch(() => undefined);
  }, []);

  const cashierId = cashier?.id ?? "";
  const cashierName = cashier?.name ?? "";
  React.useEffect(() => {
    if (!cashierId || products.length === 0) return;
    const next: PosSnapshot = {
      cashier: { id: cashierId, name: cashierName },
      savedAt: new Date().toISOString(),
      // Chọn từng trường để giá vốn không nằm lại trên máy bán hàng.
      products: products.map(({ _id, ma_sp, ten_sp, don_vi, don_gia, gia_ban, so_luong, danh_muc, loai }) => ({
        _id, ma_sp, ten_sp, don_vi, don_gia, gia_ban, so_luong, danh_muc, loai,
      })),
    };
    void saveSnapshot(next).then(() => setSnapshot(next)).catch(() => undefined);
  }, [cashierId, cashierName, products]);

  const onSyncedRef = React.useRef(onSynced);
  const onReconnectRef = React.useRef(onReconnect);
  React.useEffect(() => {
    onSyncedRef.current = onSynced;
    onReconnectRef.current = onReconnect;
  });

  const sync = React.useCallback(async (): Promise<void> => {
    let syncedCount = 0;
    await withSyncLock(async () => {
      for (const order of await listQueuedOrders()) {
        // Đơn của thu ngân khác phải chờ người đó đăng nhập, nếu không sẽ ghi sai người và sai ca.
        if (order.status !== "pending" || order.cashier.id !== cashierId) continue;
        const outcome = await sendCheckout(order.payload);
        if (outcome.kind === "unreachable" || outcome.kind === "unauthenticated") {
          setIsServerDown(outcome.kind === "unreachable");
          setNeedsLogin(outcome.kind === "unauthenticated");
          return;
        }
        setIsServerDown(false);
        setNeedsLogin(false);
        if (outcome.kind === "done") {
          await removeQueuedOrder(order.id);
          syncedCount += 1;
        } else {
          await saveQueuedOrder({ ...order, status: "rejected", error: outcome.message });
        }
      }
    });
    const remaining = await reload();
    // Hết đơn chờ thì không còn gì để thử, mở lại chế độ thường và để đơn kế tiếp kiểm tra kết nối.
    if (!remaining.some((order) => order.status === "pending")) setIsServerDown(false);
    if (syncedCount > 0) onSyncedRef.current(syncedCount);
  }, [cashierId, reload]);

  React.useEffect(() => {
    if (!isOnline) return;
    if (!cashierId) {
      // Mở quầy lúc mất mạng nên chưa có hồ sơ: tải lại cho tới khi biết ai đang đăng nhập.
      const timer = setInterval(() => onReconnectRef.current(), SYNC_INTERVAL_MS);
      return () => clearInterval(timer);
    }
    const attempt = () => void sync().catch(() => undefined);
    const first = setTimeout(attempt, 0);
    const timer = setInterval(attempt, SYNC_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [isOnline, cashierId, sync]);

  const isOffline = !isOnline || isServerDown;

  /** Gửi đơn ngay nếu có mạng. Không ghi vào hàng đợi; nơi gọi quyết định khi nhận "unreachable". */
  const checkout = React.useCallback(
    async (payload: QueuedOrder["payload"]): Promise<CheckoutOutcome> => {
      if (isOffline) return { kind: "unreachable" };
      const outcome = await sendCheckout(payload);
      if (outcome.kind !== "unreachable") setIsServerDown(false);
      return outcome;
    },
    [isOffline]
  );

  const enqueue = React.useCallback(
    async (order: Omit<QueuedOrder, "tempCode" | "status" | "error">): Promise<QueuedOrder> => {
      const queued: QueuedOrder = {
        ...order,
        payload: { ...order.payload, client_order_id: order.id, sold_at: order.soldAt },
        tempCode: toTempCode(order.id),
        status: "pending",
        error: null,
      };
      await saveQueuedOrder(queued);
      setIsServerDown(true);
      await reload();
      return queued;
    },
    [reload]
  );

  const retry = React.useCallback(
    async (id: string): Promise<void> => {
      const order = (await listQueuedOrders()).find((item) => item.id === id);
      if (!order) return;
      await saveQueuedOrder({ ...order, status: "pending", error: null });
      await sync();
    },
    [sync]
  );

  return { isOffline, needsLogin, orders, snapshot, checkout, enqueue, retry, sync, createOrderId };
}
