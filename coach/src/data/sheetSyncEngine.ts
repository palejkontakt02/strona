import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Client, Plan } from '../domain';
import { put } from './db';
import { useStore } from './store';
import { fitowaWorkbook, isRunPlan } from '../lib/planTemplate';
import { GoogleNotConnected, googleConfig, pushClientSheet, readPlanTabs, sheetHash, sheetModified, sheetPlans, SheetGone, type ClientSheet } from '../lib/gsheets';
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
}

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
      let link: ClientSheet | undefined = c.sheet;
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
            if (r.pending.length) waiting = [...waiting, { clientId: c.id, planId: p.id, lines: r.pending, at: new Date().toISOString() }];
          }
          setPending(waiting);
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
      // 2) dane w aplikacji inne niż w arkuszu → wysyłka (po zmianach z arkusza też, żeby arkusz miał czysty układ)
      const now = dbRef.current;
      const fresh = now.clients.find((x) => x.id === c.id) ?? c;
      const nowPlans = sheetPlans(now.plans, c.id);
      const hash = sheetHash(nowPlans, now.sessions, fresh);
      if (!link || force || changedFromSheet || hash !== readLocal(c.id).hash) {
        const wb = fitowaWorkbook(nowPlans, fresh, now.sessions.filter((s) => s.clientId === c.id), { monitoring: fresh, today: todayISO() });
        const next = await pushClientSheet(fresh, link, wb);
        const seen = await sheetModified(next.id);
        writeLocal(c.id, { hash, seen });
        if (!link || link.id !== next.id || JSON.stringify(link.tabs) !== JSON.stringify(next.tabs)) await apply([put('clients', { ...fresh, sheet: next })]);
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
        if (!status.connected) {
          const cfg = await googleConfig();
          setStatus({ connected: cfg.connected, email: cfg.email });
          if (!cfg.connected) return setStatus({ state: 'off', message: undefined });
        }
        setStatus({ state: 'checking' });
        const clients = dbRef.current.clients.filter((c) => c.status === 'aktywny' || c.sheet);
        for (const c of clients) {
          if (!alive) return;
          await syncClient(c, force);
        }
        setStatus({ state: 'ok', message: undefined, last: new Date().toISOString() });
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
    const onVis = () => document.visibilityState === 'visible' && void run();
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
