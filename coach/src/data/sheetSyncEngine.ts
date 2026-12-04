import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Client, Plan } from '../domain';
import { put } from './db';
import { useStore, whenLoaded } from './store';
import { fitowaWorkbook, isRunPlan } from '../lib/planTemplate';
import { GoogleNotConnected, googleConfig, pushClientSheet, readPlanTabs, serverSheetLink, sheetHash, sheetModified, sheetPlans, SheetGone, type ClientSheet } from '../lib/gsheets';
import { planFromRows, safeMerge } from '../lib/sheetSync';
import { todayISO } from '../lib/dates';

/**
 * Automatyczna synchronizacja arkuszy Google (tylko panel trenera, tylko po połączeniu konta Google):
 * - każdy aktywny podopieczny z planem dostaje swój arkusz Fitowa (zakładka na plan + Monitoring);
 * - zmiana planu albo nowy trening → arkusz odświeża się po kilku sekundach;
 * - co minutę i po powrocie do aplikacji: zmieniony arkusz → zmiany wchodzą do planu (bezpieczne same,
 *   usunięcia i treningi, które już się odbyły — „do zatwierdzenia” na pulpicie).
 * Stan wysyłki (skrót danych, czas ostatniej zmiany pliku) trzyma to urządzenie w localStorage.
 */

export interface SyncStatus {
  state: 'off' | 'checking' | 'ok' | 'error';
  connected: boolean;
  email?: string | null;
  message?: string;
  last?: string;
}
export interface PendingSheet {
  clientId: string;
  planId: string;
  lines: string[];
  at: string;
  /** Wiersze zakładki z chwili wykrycia — do przeglądu, gdy arkusz zdąży się już odświeżyć z aplikacji. */
  rows?: string[][];
}

/** Stan synchronizacji każdego podopiecznego (ustawienia: „ostatnio wysłano”, błąd). */
export interface ClientSyncState {
  at?: string;
  pushed?: string;
  error?: string;
}
let perClient: Record<string, ClientSyncState> = {};
const setClient = (cid: string, v: ClientSyncState) => {
  perClient = { ...perClient, [cid]: { ...perClient[cid], ...v } };
  emit();
};
export const useSheetClients = () => useSyncExternalStore(subscribe, () => perClient);

let status: SyncStatus = { state: 'off', connected: false };
let pending: PendingSheet[] = readPending();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const setStatus = (s: Partial<SyncStatus>) => {
  status = { ...status, ...s };
  emit();
};
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const useSheetStatus = () => useSyncExternalStore(subscribe, () => status);
export const useSheetPending = () => useSyncExternalStore(subscribe, () => pending);

function readPending(): PendingSheet[] {
  try {
    return JSON.parse(localStorage.getItem('fitowa-gs-pending') ?? '[]') as PendingSheet[];
  } catch {
    return [];
  }
}
function setPending(list: PendingSheet[]) {
  pending = list;
  try {
    localStorage.setItem('fitowa-gs-pending', JSON.stringify(list));
  } catch {
    // bez pamięci — lista zostaje w tej karcie
  }
  emit();
}
export const dropPending = (clientId: string, planId: string) => setPending(pending.filter((p) => !(p.clientId === clientId && p.planId === planId)));

interface Local {
  hash?: string;
  seen?: string;
}
const lsKey = (cid: string) => `fitowa-gs:${cid}`;
const readLocal = (cid: string): Local => {
  try {
    return JSON.parse(localStorage.getItem(lsKey(cid)) ?? '{}') as Local;
  } catch {
    return {};
  }
};
const writeLocal = (cid: string, v: Local) => {
  try {
    localStorage.setItem(lsKey(cid), JSON.stringify(v));
  } catch {
    // bez pamięci — przy następnym uruchomieniu arkusz odświeży się jeszcze raz
  }
};

/** Ręczne „Synchronizuj teraz” i sprawdzenie połączenia po zmianie w ustawieniach. */
let kick: (() => void) | null = null;
export const syncNow = () => kick?.();

export function useSheetSync(enabled: boolean) {
  const { db, apply, toast } = useStore();
  const dbRef = useRef(db);
  dbRef.current = db;
  const running = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;

    const syncClient = async (c: Client, force: boolean) => {
      const cur = dbRef.current;
      const plans = sheetPlans(cur.plans, c.id);
      if (!plans.length) return;
      const local = readLocal(c.id);
      // brak arkusza w tej kopii danych: sprawdź w chmurze (drugie urządzenie — telefon i komputer — mogło go już utworzyć)
      let link: ClientSheet | undefined = c.sheet ?? (await serverSheetLink(c.id));
      let changedFromSheet = false;
      if (link) {
        // 1) arkusz zmieniony od ostatniej wysyłki → zmiany do planu
        let mod: string;
        try {
          mod = await sheetModified(link.id);
        } catch (e) {
          if (!(e instanceof SheetGone)) throw e;
          link = undefined; // plik usunięty — utworzymy nowy
          mod = '';
        }
        // (pierwszy raz na tym urządzeniu: najpierw odczyt, żeby nie nadpisać zmian zrobionych w arkuszu)
        if (link && (!local.seen || mod > local.seen)) {
          const tabs = await readPlanTabs(link);
          const today = todayISO();
          const sessions = cur.sessions.filter((s) => s.clientId === c.id);
          const changes: Plan[] = [];
          const before: Plan[] = [];
          const autoLines: string[] = [];
          let waiting = pending.filter((p) => p.clientId !== c.id);
          for (const p of plans) {
            // zakładka biegowa ma własny układ (odcinki, tempo) — tylko do podglądu, zmiany biegania w aplikacji
            if (isRunPlan(p)) continue;
            const rows = tabs[p.id];
            if (!rows?.length) continue;
            const imp = planFromRows(rows, p, today);
            if (!imp) continue;
            const r = safeMerge(p, imp, sessions, today);
            if (r.auto.length) {
              changes.push(r.plan);
              before.push(p);
              autoLines.push(...r.auto);
            }
            if (r.pending.length) waiting = [...waiting, { clientId: c.id, planId: p.id, lines: r.pending, at: new Date().toISOString(), rows }];
          }
          setPending(waiting);
          // plan zmieniony w aplikacji w czasie odczytu arkusza — zmiany z arkusza wejdą przy następnym sprawdzeniu
          const latest = dbRef.current.plans;
          const stale = before.some((p) => latest.find((x) => x.id === p.id)?.updatedAt !== p.updatedAt);
          if (stale) return;
          if (changes.length && (await apply(changes.map((p) => put('plans', p))))) {
            changedFromSheet = true;
            toast(`${c.name}: plan zaktualizowany z arkusza (${autoLines.slice(0, 2).join('; ')}${autoLines.length > 2 ? '…' : ''}).`, {
              label: 'Cofnij',
              run: () => void apply(before.map((p) => put('plans', { ...p, updatedAt: new Date().toISOString() })), 'Cofnięto zmiany z arkusza.'),
            });
          }
          writeLocal(c.id, { ...local, seen: mod });
        }
      }
      // 2) dane w aplikacji inne niż w arkuszu → wysyłka (po zmianach z arkusza też, żeby arkusz miał czysty układ).
      //    Zmiany czekające na zatwierdzenie mają zapamiętane wiersze arkusza, więc wysyłka ich nie gubi
      //    (wcześniej blokowała arkusz na stałe — nowe treningi i zmiany planu przestawały do niego trafiać).
      const now = dbRef.current;
      const fresh = now.clients.find((x) => x.id === c.id) ?? c;
      const nowPlans = sheetPlans(now.plans, c.id);
      const hash = sheetHash(nowPlans, now.sessions, fresh);
      if (!link || force || changedFromSheet || hash !== readLocal(c.id).hash) {
        const wb = fitowaWorkbook(nowPlans, fresh, now.sessions.filter((s) => s.clientId === c.id), { monitoring: fresh, today: todayISO() });
        const saveLink = async (l: ClientSheet) => {
          const latest = dbRef.current.clients.find((x) => x.id === c.id) ?? fresh;
          await apply([put('clients', { ...latest, sheet: l })]);
        };
        const next = await pushClientSheet(fresh, link, wb, saveLink);
        const seen = await sheetModified(next.id);
        writeLocal(c.id, { hash, seen });
        setClient(c.id, { pushed: new Date().toISOString() });
        if (!link || link.id !== next.id || JSON.stringify(link.tabs) !== JSON.stringify(next.tabs) || JSON.stringify(link.ids ?? {}) !== JSON.stringify(next.ids)) {
          // klient z najświeższych danych (w czasie wysyłki mogło przyjść coś nowego) — zmieniamy tylko pole arkusza
          await saveLink(next);
        }
      }
    };

    const run = async (force = false) => {
      if (running.current) {
        again.current = true;
        return;
      }
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
      running.current = true;
      try {
        // najpierw świeże dane z chmury (np. po powrocie do aplikacji), żeby nie zapisać planu z nieaktualnej kopii
        await whenLoaded();
        if (!status.connected) {
          const cfg = await googleConfig();
          setStatus({ connected: cfg.connected, email: cfg.email });
          if (!cfg.connected) return setStatus({ state: 'off', message: undefined });
        }
        setStatus({ state: 'checking' });
        const clients = dbRef.current.clients.filter((c) => c.status === 'aktywny' || c.sheet);
        const failed: string[] = [];
        for (const c of clients) {
          if (!alive) return;
          try {
            await syncClient(c, force);
            setClient(c.id, { at: new Date().toISOString(), error: undefined });
          } catch (e) {
            // błąd jednego arkusza nie zatrzymuje pozostałych podopiecznych
            if (e instanceof GoogleNotConnected) throw e;
            const msg = e instanceof Error ? e.message : 'błąd';
            setClient(c.id, { at: new Date().toISOString(), error: msg });
            failed.push(`${c.name}: ${msg}`);
          }
        }
        if (failed.length) setStatus({ state: 'error', message: `Nie udało się zsynchronizować: ${failed.join('; ')}`, last: new Date().toISOString() });
        else setStatus({ state: 'ok', message: undefined, last: new Date().toISOString() });
      } catch (e) {
        if (e instanceof GoogleNotConnected) setStatus({ state: 'off', connected: false, message: e.message });
        else setStatus({ state: 'error', message: e instanceof Error ? e.message : 'Błąd synchronizacji z Arkuszami Google.' });
      } finally {
        running.current = false;
        if (again.current && alive) {
          again.current = false;
          void run();
        }
      }
    };

    kick = () => {
      setStatus({ connected: false });
      void run(true);
    };
    softRun = () => void run();
    const first = setTimeout(() => void run(), 4000);
    const t = setInterval(() => void run(), 60_000);
    // po powrocie do aplikacji najpierw rusza odświeżenie danych (store), dopiero potem arkusze
    const onVis = () => document.visibilityState === 'visible' && setTimeout(() => void run(), 500);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      kick = null;
      softRun = null;
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, apply, toast]);

  // zmiana w aplikacji (plan, trening) → wysyłka po chwili (kilka szybkich zmian = jedna wysyłka)
  useEffect(() => {
    if (!enabled || !status.connected) return;
    const t = setTimeout(() => softRun?.(), 8000);
    return () => clearTimeout(t);
  }, [enabled, db.plans, db.sessions]);
}

/** Wysyłka bez wymuszania (tylko podopieczni ze zmienionymi danymi). */
let softRun: (() => void) | null = null;
