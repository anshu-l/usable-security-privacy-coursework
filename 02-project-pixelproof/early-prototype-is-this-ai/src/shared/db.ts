/**
 * The ONLY use of IndexedDB in the app (enforced by ESLint; SPEC P2, P6).
 *
 * Stores researcher data in this browser only: evaluation runs (scores and labels, NEVER
 * images) now, study responses in M6. The Check page never uses it. Everything can be
 * listed, exported and deleted from the lab.
 */

const DB_NAME = 'is-this-ai-lab';
const DB_VERSION = 1;
export const STORES = { evaluationRuns: 'evaluationRuns' } as const;
type StoreName = (typeof STORES)[keyof typeof STORES];

/** Minimal key-value store interface, so tests can use an in-memory version. */
export interface RecordStore<T extends { readonly id: string }> {
  put(record: T): Promise<void>;
  list(): Promise<T[]>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of Object.values(STORES)) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      opening = null;
      reject(request.error ?? new Error('IndexedDB unavailable'));
    };
  });
  return opening;
}

function run<R>(store: StoreName, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
  return open().then(
    (db) =>
      new Promise<R>((resolve, reject) => {
        const request = action(db.transaction(store, mode).objectStore(store));
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(request.error ?? new Error('IndexedDB request failed'));
        };
      }),
  );
}

export function indexedDbStore<T extends { readonly id: string }>(store: StoreName): RecordStore<T> {
  return {
    put: (record) => run(store, 'readwrite', (s) => s.put(record)).then(() => undefined),
    list: () => run(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>),
    remove: (id) => run(store, 'readwrite', (s) => s.delete(id)).then(() => undefined),
    clear: () => run(store, 'readwrite', (s) => s.clear()).then(() => undefined),
  };
}

/** In-memory store with the same interface (tests; or when IndexedDB is unavailable). */
export function memoryStore<T extends { readonly id: string }>(): RecordStore<T> {
  const records = new Map<string, T>();
  return {
    put: (record) => {
      records.set(record.id, structuredClone(record));
      return Promise.resolve();
    },
    list: () => Promise.resolve([...records.values()].map((r) => structuredClone(r))),
    remove: (id) => {
      records.delete(id);
      return Promise.resolve();
    },
    clear: () => {
      records.clear();
      return Promise.resolve();
    },
  };
}
