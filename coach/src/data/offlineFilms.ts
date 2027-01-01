import { useEffect, useState } from 'react';
import { fits, isUploadedFilm, type Pack } from '../lib/offlineFilms';
import { isPreviewing } from '../lib/previewStorage';
import { videoUrl } from './videos';

/** Filmy trenera zapisane w telefonie na najbliższy trening (IndexedDB). Zasady: lib/offlineFilms.ts. */
const DB_NAME = 'fitowa-offline';
const FILMS = 'films';
const META = 'meta';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('brak IndexedDB'));
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(FILMS);
      r.result.createObjectStore(META);
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = run(t.objectStore(store));
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export const readPack = () => tx<Pack | undefined>(META, 'readonly', (s) => s.get('pack')).catch(() => undefined);
export const filmBlob = (ref: string) => tx<Blob | undefined>(FILMS, 'readonly', (s) => s.get(ref)).catch(() => undefined);

/** Numer pracy: sprzątanie albo nowa paczka przerywa trwające pobieranie. */
let job = 0;
let abort: AbortController | null = null;

export async function clearOfflineFilms(): Promise<void> {
  job++;
  abort?.abort();
  try {
    await tx(FILMS, 'readwrite', (s) => s.clear());
    await tx(META, 'readwrite', (s) => s.clear());
  } catch {
    // nic do sprzątnięcia
  }
}

export type FilmState = { done: number; total?: number; state: 'load' | 'ok' | 'fail' | 'full' };

async function fetchFilm(ref: string, used: number, signal: AbortSignal, onStep: (done: number, total?: number) => void): Promise<Blob | 'full'> {
  const url = await videoUrl(ref);
  try {
    const res = await fetch(url, { signal, credentials: 'omit' });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') ?? 'video/mp4';
    // strona logowania albo błędu zamiast pliku
    if (/text\/|json/.test(type)) throw new Error('To nie jest film');
    const total = Number(res.headers.get('content-length')) || undefined;
    const est = await navigator.storage?.estimate?.().catch(() => null);
    if (!fits(total ?? 0, used, est)) return 'full';
    const reader = res.body.getReader();
    const parts: BlobPart[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value as BlobPart);
      got += value.byteLength;
      if (!fits(got, used, est)) {
        void reader.cancel();
        return 'full';
      }
      onStep(got, total);
    }
    return new Blob(parts, { type });
  } finally {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
}

/** Pobiera filmy po kolei. Poprzednia paczka ustępuje (zostają tylko filmy wspólne). */
export async function downloadPack(pack: Omit<Pack, 'at' | 'refs'>, refs: string[], onFilm: (ref: string, s: FilmState) => void): Promise<boolean> {
  if (isPreviewing()) return false;
  const my = ++job;
  abort?.abort();
  const ac = (abort = new AbortController());
  // prośba, żeby przeglądarka nie usuwała plików przy braku miejsca (bez zgody: działa dalej)
  void navigator.storage?.persist?.().catch(() => false);
  const have = (await tx<IDBValidKey[]>(FILMS, 'readonly', (s) => s.getAllKeys()).catch(() => [])) as string[];
  for (const k of have) if (!refs.includes(k)) await tx(FILMS, 'readwrite', (s) => s.delete(k)).catch(() => undefined);
  await tx(META, 'readwrite', (s) => s.put({ ...pack, at: new Date().toISOString(), refs }, 'pack'));
  let used = 0;
  let ok = true;
  for (const ref of refs) {
    if (my !== job) return false;
    const old = await filmBlob(ref);
    if (old) {
      used += old.size;
      onFilm(ref, { done: old.size, total: old.size, state: 'ok' });
      continue;
    }
    onFilm(ref, { done: 0, state: 'load' });
    try {
      const b = await fetchFilm(ref, used, ac.signal, (done, total) => my === job && onFilm(ref, { done, total, state: 'load' }));
      if (my !== job) return false;
      if (b === 'full') {
        ok = false;
        onFilm(ref, { done: 0, state: 'full' });
        continue;
      }
      await tx(FILMS, 'readwrite', (s) => s.put(b, ref));
      // wylogowanie albo sprzątanie w trakcie zapisu: plik nie może zostać
      if (my !== job) {
        await tx(FILMS, 'readwrite', (s) => s.delete(ref)).catch(() => undefined);
        return false;
      }
      used += b.size;
      onFilm(ref, { done: b.size, total: b.size, state: 'ok' });
    } catch {
      if (my !== job) return false;
      ok = false;
      onFilm(ref, { done: 0, state: 'fail' });
    }
  }
  return ok;
}

/** Które filmy są już w telefonie (po przeładowaniu). */
export async function storedFilms(refs: readonly string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const r of refs) {
    const b = await filmBlob(r);
    if (b) out[r] = b.size;
  }
  return out;
}

/** Adres filmu trenera do odtworzenia: najpierw plik z telefonu, potem sieć. */
export function useFilmUrl(ref: string | undefined): { url?: string; offline?: boolean; error?: boolean } {
  const [st, setSt] = useState<{ url?: string; offline?: boolean; error?: boolean }>({});
  useEffect(() => {
    setSt({});
    if (!ref) return;
    let live = true;
    let made: string | undefined;
    void (async () => {
      const b = await filmBlob(ref);
      try {
        const url = b ? URL.createObjectURL(b) : isUploadedFilm(ref) ? await videoUrl(ref) : ref;
        if (url.startsWith('blob:')) made = url;
        if (live) setSt({ url, offline: !!b });
        else if (made) URL.revokeObjectURL(made);
      } catch {
        if (live) setSt({ error: true });
      }
    })();
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [ref]);
  return st;
}
