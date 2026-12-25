import type { PosSnapshot, QueuedOrder } from "./types";

const DB_NAME = "sme-pos";
const DB_VERSION = 1;
const ORDERS = "orders";
const SNAPSHOT = "snapshot";
const SNAPSHOT_KEY = "current";

let connection: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(ORDERS, { keyPath: "id" });
      request.result.createObjectStore(SNAPSHOT);
    };
    request.onsuccess = () => {
      request.result.onclose = () => { connection = null; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((err: unknown) => {
    connection = null;
    throw err;
  });
  return connection;
}

/** Chỉ báo xong khi transaction đã commit, để đơn chắc chắn nằm trên đĩa trước khi in hóa đơn. */
async function run<TResult>(
  store: string,
  mode: IDBTransactionMode,
  work: (target: IDBObjectStore) => IDBRequest<TResult>
): Promise<TResult> {
  const db = await open();
  return new Promise<TResult>((resolve, reject) => {
    const tx = db.transaction(store, mode, { durability: mode === "readwrite" ? "strict" : "default" });
    const request = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listQueuedOrders(): Promise<QueuedOrder[]> {
  const orders = await run<QueuedOrder[]>(ORDERS, "readonly", (store) => store.getAll());
  return orders.sort((a, b) => a.soldAt.localeCompare(b.soldAt));
}

export async function saveQueuedOrder(order: QueuedOrder): Promise<void> {
  await run(ORDERS, "readwrite", (store) => store.put(order));
}

export async function removeQueuedOrder(id: string): Promise<void> {
  await run(ORDERS, "readwrite", (store) => store.delete(id));
}

export async function loadSnapshot(): Promise<PosSnapshot | null> {
  return (await run<PosSnapshot | undefined>(SNAPSHOT, "readonly", (store) => store.get(SNAPSHOT_KEY))) ?? null;
}

export async function saveSnapshot(snapshot: PosSnapshot): Promise<void> {
  await run(SNAPSHOT, "readwrite", (store) => store.put(snapshot, SNAPSHOT_KEY));
}
