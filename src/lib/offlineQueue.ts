export interface OfflineSaleRecord {
  clientTxId: string;
  createdAt: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'syncing' | 'failed';
  retryCount: number;
  lastError?: string;
}

const DB_NAME = 'alkhwarizmi_pos_offline_v1';
const DB_VERSION = 1;
const STORE_QUEUE = 'pending_sales';
const STORE_CATALOG = 'catalog_cache';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'clientTxId' });
      }
      if (!db.objectStoreNames.contains(STORE_CATALOG)) {
        db.createObjectStore(STORE_CATALOG, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function enqueueOfflineSale(record: OfflineSaleRecord): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function getPendingOfflineSales(): Promise<OfflineSaleRecord[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => {
        db.close();
        resolve((req.result as OfflineSaleRecord[]) ?? []);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function removeOfflineSale(clientTxId: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(clientTxId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function saveCatalogSnapshot(key: string, data: unknown): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CATALOG, 'readwrite');
      tx.objectStore(STORE_CATALOG).put({ key, data, updatedAt: new Date().toISOString() });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Graceful degradation when IndexedDB is unavailable
  }
}

export async function loadCatalogSnapshot<T>(key: string): Promise<{ data: T; updatedAt: string } | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CATALOG, 'readonly');
      const req = tx.objectStore(STORE_CATALOG).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as { data: T; updatedAt: string }) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export function reconcileSyncBatch(
  queue: OfflineSaleRecord[],
  results: Array<{ clientTxId: string; ok: boolean; error?: string }>,
): { remaining: OfflineSaleRecord[]; syncedCount: number; failedCount: number } {
  const resultMap = new Map(results.map((r) => [r.clientTxId, r]));
  const remaining: OfflineSaleRecord[] = [];
  let syncedCount = 0;
  let failedCount = 0;

  for (const item of queue) {
    const res = resultMap.get(item.clientTxId);
    if (!res) {
      remaining.push(item);
      continue;
    }
    if (res.ok) {
      syncedCount += 1;
    } else {
      failedCount += 1;
      remaining.push({
        ...item,
        status: 'failed',
        retryCount: item.retryCount + 1,
        lastError: res.error ?? 'Sync failed',
      });
    }
  }
  return { remaining, syncedCount, failedCount };
}
