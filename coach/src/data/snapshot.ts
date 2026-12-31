import type { Db } from './db';

/**
 * Ostatnie dane z chmury na tym urządzeniu (IndexedDB) — aplikacja w trybie chmury startuje bez internetu
 * (siłownia bez zasięgu) i pokazuje to, co było przy ostatnim połączeniu. Czyszczone przy wylogowaniu.
 */
const DB_NAME = 'fitowa-snapshot';
const STORE = 'db';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('brak IndexedDB'));
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export async function saveSnapshot(scope: string, db: Db): Promise<void> {
  if (blocked) return;
  try {
    await tx('readwrite', (s) => s.put({ at: new Date().toISOString(), db }, scope));
  } catch {
    // bez pamięci urządzenia — po prostu bez startu offline
  }
}

export async function readSnapshot(scope: string): Promise<{ at: string; db: Db } | null> {
  try {
    return ((await tx<{ at: string; db: Db }>('readonly', (s) => s.get(scope))) as { at: string; db: Db } | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Po wylogowaniu kopia nie może wrócić (zapis w tle po wyczyszczeniu). */
let blocked = false;

export async function clearSnapshots(): Promise<void> {
  blocked = true;
  try {
    await tx('readwrite', (s) => s.clear());
  } catch {
    // nic do wyczyszczenia
  }
}
