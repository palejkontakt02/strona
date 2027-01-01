import { setNewStarts } from '../lib/recordStart';
import { moveWorkoutInPlan, skipWorkoutInPlan, unskipWorkoutInPlan } from '../lib/plan';
import { BootSkeleton } from '../components/BootSkeleton';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Checkin, ClientNote, DayLog, Measurement, ProgressPhoto, WeeklyReport } from '../domain';
import type { Intake } from '../lib/intake';
import { uid } from '../format';
import { withDay } from '../lib/habits';
import { emailTrainer } from './mail';
import { useDialog } from '../components/useDialog';
import { applyChanges, revertChanges, withEntry, type Change, type ClientEntryKind, type Db, type Repository } from './db';
import { createEmpty } from './seed';
import { sampleDb } from './showcaseDb';
import { APPLY_TIMEOUT_MS, Outbox, changeKey, isNetworkError, withTimeout } from './outbox';
import { callItem, changeItem, stampTimes, type SentItem, type WaitItem } from '../lib/queueView';
import { changeLabel, enqueueCall, errorText, journal, readCalls, readRejected, writeCalls, writeRejected, type QueuedCall, type Rejected } from './callQueue';
import { applyChatOp } from '../lib/chatOps';
import { vacationAutoReply } from '../lib/trainerProfile';
import { getTrainerProfileCache } from './trainerProfile';
import { setMuscleLibrary } from '../lib/progressMuscles';
import type { Lead } from '../lib/leads';
import { withAnnSeen } from '../lib/groups';

interface AskState {
  message: string;
  confirm: string;
  danger: boolean;
  cancel?: string;
  /** Druga, łagodniejsza akcja obok głównej (np. „Tylko tę wizytę”). */
  alt?: string;
  resolve: (ok: boolean | 'alt') => void;
}

/** Ostatnie wczytanie danych z chmury (start, powrót do aplikacji) — synchronizacja arkuszy czeka na nie, żeby nie zapisać nieaktualnej kopii. */
let lastLoad: Promise<unknown> = Promise.resolve();
export const whenLoaded = () => lastLoad.catch(() => undefined);

interface StoreValue {
  db: Db;
  apply: (changes: Change[], message?: string) => Promise<boolean>;
  /** Dane z tej chwili. Do „Cofnij” w powiadomieniu i do pracy po `await`: ekran, który to zaczął, mógł już zniknąć, a z nim jego `db`. */
  latestDb: () => Db;
  /** Powiadomienie; z `action` — przycisk w powiadomieniu (np. „Cofnij”), dłużej widoczne. */
  toast: (message: string, action?: { label: string; run: () => void }) => void;
  /** Własny dialog potwierdzenia (window.confirm bywa blokowany). */
  ask: (message: string, opts?: { confirm?: string; danger?: boolean; cancel?: string }) => Promise<boolean>;
  /** Pytanie z dwiema akcjami i „Anuluj”: 'confirm', 'alt' albo null (anulowane). */
  choose: (message: string, opts: { confirm: string; alt: string; danger?: boolean; cancel?: string }) => Promise<'confirm' | 'alt' | null>;
  reset: (mode: 'seed' | 'empty') => Promise<void>;
  importDb: (db: Db) => Promise<void>;
  saveCheckin: (clientId: string, checkin: Checkin) => Promise<void>;
  addMeasurement: (clientId: string, m: Measurement) => Promise<boolean>;
  saveIntake: (clientId: string, intake: Intake) => Promise<boolean>;
  /** Wpis podopiecznego: raport tygodniowy, zdjęcie sylwetki albo dzień makro / kroków. */
  saveClientEntry: (clientId: string, kind: ClientEntryKind, entry: WeeklyReport | ProgressPhoto | DayLog | import('../domain').ConsentEntry | import('../domain').Absence | import('../domain').ExNote | import('../lib/dayExtra').DayExtra | import('../lib/uiPrefs').UiPref | import('../lib/athletePrefs').AthletePref, okMessage?: string) => Promise<boolean>;
  /** „Co było inaczej” (data/dayTags.ts): osobny zapis, nie trafia do `db`. 'sent' | 'queued' albo wyjątek. */
  saveDayTags: (clientId: string, entry: import('../lib/dayTags').DayTags) => Promise<'sent' | 'queued'>;
  saveHabitDay: (clientId: string, date: string, done: string[]) => Promise<void>;
  /** Poprawka wiadomości, temat na trening, plan na gorszy dzień (lib/chatOps.ts). false: nie zapisało się (komunikat już pokazany). */
  chatOp: (op: import('../lib/chatOps').ChatOp, label: string) => Promise<boolean>;
  sendClientNote: (clientId: string, text: string, sessionId?: string) => Promise<boolean>;
  /** Wiadomość z kontekstem treningu / ćwiczenia i załącznikami (zdjęcie, wideo, głos). */
  sendClientMessage: (clientId: string, text: string, extra: Pick<ClientNote, 'ref' | 'media' | 'textAuto' | 'sessionId' | 'urgent'>) => Promise<boolean>;
  /** Podopieczny potwierdza / odwołuje wizytę (funkcja w bazie, sekcja 23). */
  respondAppointment: (id: string, kind: 'confirm' | 'cancel', reason?: string) => Promise<boolean>;
  /** Podopieczny: znacznik treningu w toku (cicho — przy starej bazie nic się nie dzieje). */
  setAthleteLive: (clientId: string, mark: { name: string; workoutId?: string } | null) => Promise<void>;
  /** Przeniesienie treningu z planu na inny dzień; false — nie udało się (komunikat już pokazany). */
  movePlanWorkout: (planId: string, workoutId: string, date: string, from?: string) => Promise<boolean>;
  /** „Nie dam rady”: podopieczny odpuszcza trening z planu (albo cofa). */
  skipPlanWorkout: (planId: string, workoutId: string, reason?: string, undo?: boolean) => Promise<boolean>;
  /** Zainteresowani (zgłoszenia ze strony, polecenia, wpisy trenera); null — lista niedostępna albo jeszcze nie wczytana. */
  /** Zajęcia grupowe: podopieczny zapisuje (`on`) albo wypisuje siebie; false, gdy się nie udało (lib/groups.ts). */
  classSignup: (clientId: string, ref: import('../lib/groups').ClassRef, on: boolean) => Promise<import('../domain').GroupClass | null>;
  /** Podopieczny otworzył ogłoszenie grupy (i ewentualnie odpisał). Cicho: bez komunikatów. */
  markAnn: (clientId: string, groupId: string, annId: string, reply?: string) => Promise<void>;
  /** „Twoje polecenia” podopiecznego: imię i stan; null, gdy lista niedostępna (starsza baza, brak sieci, podgląd trenera). */
  myReferrals: (clientId: string) => Promise<import('../lib/referral').ReferredPerson[] | null>;
  leads: Lead[] | null;
  /** Zapis zgłoszenia (nowe albo zmiana statusu / notatki); false — nie udało się (komunikat już pokazany). */
  saveLead: (lead: Lead, okMessage?: string) => Promise<boolean>;
  deleteLead: (id: string) => Promise<boolean>;
  /** true — dane w chmurze (Supabase), false — tylko w tej przeglądarce. */
  cloud: boolean;
  /** Dane na ekranie pochodzą ze świeżego pobrania z chmury (nie z kopii na urządzeniu) — dopiero wtedy wolno zapisywać automatycznie. */
  fresh: boolean;
  /** Kiedy ostatnio pobrano świeże dane z serwera (ISO; tryb lokalny: dane są zawsze tutaj). */
  freshAt: string | null;
  /** Pobiera wszystko od nowa i czeka na zapis w telefonie; false = brak sieci, zostaje poprzedni stan. */
  refresh: () => Promise<boolean>;
  /** Id osób, których dane naprawdę leżą w kopii na tym urządzeniu. */
  pocketed: () => Promise<string[]>;
  /** Zapisy zrobione bez internetu, które czekają na wysłanie (kolejka offline). */
  pending: number;
  /** Ponów wysyłkę czekających zapisów teraz. */
  sendPending: () => Promise<void>;
  /** Co dokładnie czeka w telefonie i od kiedy (widok „Co czeka w telefonie”). */
  waiting: WaitItem[];
  /** Co z kolejki doszło, odkąd aplikacja jest otwarta (najnowsze pierwsze). */
  sentLog: SentItem[];
  /** Klucze zapisów, których serwer jeszcze nie potwierdził: kolejka i to, co właśnie leci (mały znak przy seriach). */
  unsent: ReadonlySet<string>;
  /** Zmiany, których baza nie przyjęła — nie znikają po cichu (ponów / pobierz / odrzuć). */
  rejected: Rejected[];
  retryRejected: (id: string) => Promise<void>;
  /** Bez id — odrzuca wszystkie. */
  dropRejected: (id?: string) => void;
  signOut?: () => void;
}

const Ctx = createContext<StoreValue | null>(null);

export function StoreProvider({
  children,
  repo,
  cloud = false,
  signOut,
  onEmpty,
  skeleton,
}: {
  /** Kształt szkieletu ładowania: panel trenera (domyślnie) albo ekran „Dziś” podopiecznego. */
  skeleton?: 'pulpit' | 'dzis';
  children: ReactNode;
  repo: Repository;
  cloud?: boolean;
  signOut?: () => void;
  /** Wywoływane, gdy baza trenera jest pusta (pierwsze uruchomienie w chmurze). */
  onEmpty?: (db: Db) => Db | null;
}) {
  const [db, setDb] = useState<Db | null>(null);
  // partie z biblioteki ćwiczeń dla liczników serii na partię (sylwetka, Monitoring)
  if (db) setMuscleLibrary(db.library);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string; action?: { label: string; run: () => void } }[]>([]);
  const [askState, setAsk] = useState<AskState | null>(null);
  const toastId = useRef(0);
  const hasDb = useRef(false);
  /** Kiedy ostatnio pobierano dane z chmury (ms) — powrót do aplikacji nie odświeża częściej niż co 90 s. */
  const lastFresh = useRef(0);
  const [fresh, setFresh] = useState(!cloud);
  /** Zmiany zrobione przed chwilą na tym urządzeniu — pobranie, które ruszyło przed ich zapisem, nie może ich zdjąć z ekranu. */
  const recent = useRef<{ at: number; changes?: Change[]; fx?: (db: Db) => Db }[]>([]);
  /** Zmiana zapisana w bazie inną drogą niż apply() (funkcja bazy, kolejka offline) — też zostaje na ekranie po trwającym pobraniu. */
  const keep = useCallback((fx: (db: Db) => Db) => {
    // lista nie rośnie bez końca, gdy aplikacja jest długo otwarta (sprzątało ją dotąd tylko pobranie)
    recent.current = recent.current.filter((r) => r.at > Date.now() - 600_000);
    recent.current.push({ at: Date.now(), fx });
  }, []);
  /** Numer pobrania — wynik starszego pobrania, które skończyło się po nowszym, jest pomijany. */
  const loadSeq = useRef(0);
  const shownSeq = useRef(0);
  hasDb.current = db != null;
  /** Dane z ostatniego rysowania — do sprawdzenia po await, co jest teraz na ekranie. */
  const dbRef = useRef<Db | null>(null);
  dbRef.current = db;
  const latestDb = useCallback(() => dbRef.current as Db, []);
  // kolejka zapisów offline tego konta (tworzona przy pierwszym wczytaniu, gdy znamy konto)
  const outbox = useRef<Outbox | null>(null);
  const [pending, setPending] = useState(0);
  // wpisy podopiecznego bez zasięgu (funkcje bazy) i lista odrzuconych przez bazę
  const scopeRef = useRef('local');
  const callsRef = useRef<QueuedCall[]>([]);
  /** Wpisy wysyłane właśnie wprost do bazy (też zapisane na urządzeniu, zob. journal). */
  const inflightRef = useRef<QueuedCall[]>([]);
  const directChain = useRef<Promise<unknown>>(Promise.resolve());
  const [callCount, setCallCount] = useState(0);
  const [rejected, setRejectedState] = useState<Rejected[]>([]);
  const rejectedRef = useRef<Rejected[]>([]);
  const setRejected = useCallback((list: Rejected[]) => {
    rejectedRef.current = list;
    writeRejected(scopeRef.current, list);
    setRejectedState(list);
  }, []);
  const addRejected = useCallback((r: Omit<Rejected, 'id' | 'at'>) => setRejected([...rejectedRef.current, { ...r, id: uid(), at: new Date().toISOString() }]), [setRejected]);
  const setCalls = useCallback((list: QueuedCall[]) => {
    callsRef.current = list;
    writeCalls(scopeRef.current, journal(list, inflightRef.current));
    setCallCount(list.length);
  }, []);

  // opis kolejki dla człowieka; samej kolejki i jej gwarancji to nie dotyka
  const timesRef = useRef<Record<string, string>>({});
  const flyingRef = useRef<Change[][]>([]);
  const [queueTick, setQueueTick] = useState(0);
  const [sentLog, setSentLog] = useState<SentItem[]>([]);
  const nameOf = useCallback((id: string) => (scopeRef.current.startsWith('client') ? undefined : dbRef.current?.clients.find((c) => c.id === id)?.name.split(' ')[0]), []);
  const stampQueue = useCallback(() => {
    timesRef.current = stampTimes(timesRef.current, (outbox.current?.items ?? []).map(changeKey));
    try {
      const key = `fitowa-outbox-at:${scopeRef.current}`;
      if (Object.keys(timesRef.current).length) localStorage.setItem(key, JSON.stringify(timesRef.current));
      else localStorage.removeItem(key);
    } catch {
      // sama informacja „od kiedy”: bez pamięci zostaje w tej karcie
    }
    setQueueTick((n) => n + 1);
  }, []);
  const logSent = useCallback((it: WaitItem) => setSentLog((l) => [{ ...it, sentAt: new Date().toISOString() }, ...l.filter((x) => x.key !== it.key)].slice(0, 30)), []);

  const [freshAt, setFreshAt] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    const p = loadInner(quiet);
    lastLoad = p;
    return p;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, onEmpty, addRejected]);
  const loadInner = async (quiet: boolean) => {
    const seq = ++loadSeq.current;
    try {
      if (!outbox.current) {
        const scope = (await repo.outboxScope?.().catch(() => null)) ?? 'local';
        outbox.current = new Outbox(repo, scope, (n) => {
          setPending(n);
          stampQueue();
        });
        outbox.current.onFailed = (ch, e) => addRejected({ label: changeLabel(ch), error: errorText(e), change: ch });
        outbox.current.onSent = (ch) => {
          recent.current.push({ at: Date.now(), changes: [ch] });
          logSent(changeItem(ch, undefined, nameOf));
        };
        setPending(outbox.current.items.length);
        scopeRef.current = scope;
        try {
          timesRef.current = JSON.parse(localStorage.getItem(`fitowa-outbox-at:${scope}`) ?? '{}') ?? {};
        } catch {
          timesRef.current = {};
        }
        setQueueTick((n) => n + 1);
        try {
          setFreshAt(localStorage.getItem(`fitowa-fresh-at:${scope}`));
        } catch {
          // bez godziny
        }
        callsRef.current = readCalls(scope);
        setCallCount(callsRef.current.length);
        rejectedRef.current = readRejected(scope);
        setRejectedState(rejectedRef.current);
      }
      // start: od razu ostatnie dane z urządzenia, świeże z chmury dochodzą w tle (bez pustego ekranu na słabym zasięgu)
      if (!hasDb.current && repo.loadCached) {
        const cached = await repo.loadCached().catch(() => null);
        if (cached && !hasDb.current) {
          hasDb.current = true;
          setDb(applyCalls(outbox.current.merge(cached), callsRef.current));
        }
      }
      const t0 = Date.now();
      lastFresh.current = t0;
      let next = await repo.load();
      // nowsze pobranie już pokazało dane — to (starsze) nie może ich cofnąć
      if (seq < shownSeq.current) return;
      if (repo.stale) {
        // brak sieci: load() oddał kopię z urządzenia — to, co już jest na ekranie, jest co najmniej tak samo świeże
        lastFresh.current = 0;
        if (hasDb.current) return;
      }
      const seeded = onEmpty?.(next);
      if (seeded) {
        await repo.replaceAll(seeded);
        next = seeded;
      }
      // zapisy offline, które jeszcze nie doszły do serwera, zostają na ekranie
      recent.current = recent.current.filter((r) => r.at > t0 - 20_000);
      const merged = applyCalls(outbox.current.merge(next), journal(callsRef.current, inflightRef.current));
      shownSeq.current = seq;
      setDb(recent.current.reduce((d, r) => (r.fx ? r.fx(d) : applyChanges(d, r.changes ?? [])), merged));
      if (!repo.stale) {
        setFresh(true);
        const at = new Date(t0).toISOString();
        setFreshAt(at);
        try {
          if (cloud) localStorage.setItem(`fitowa-fresh-at:${scopeRef.current}`, at);
        } catch {
          // sama informacja o godzinie
        }
      }
      setLoadError(null);
    } catch (e) {
      lastFresh.current = 0;
      // gdy dane już są (np. chwilowy brak sieci) — zostają na ekranie, bez ekranu błędu
      if (hasDb.current) {
        if (!quiet) setToasts((t) => [...t, { id: ++toastId.current, text: 'Brak połączenia. Pokazuję ostatnie dane.' }]);
        return;
      }
      setLoadError(e && typeof e === 'object' && 'message' in e ? [(e as { code?: string }).code, (e as { message: string }).message].filter(Boolean).join(' · ') : String(e));
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  const pocketed = useCallback(async () => {
    const d = cloud && repo.loadCached ? await repo.loadCached().catch(() => null) : dbRef.current;
    return (d?.clients ?? []).map((c) => c.id);
  }, [cloud, repo]);
  const refresh = useCallback(async () => {
    const started = Date.now();
    await load(true);
    // lastFresh = 0 po nieudanym pobraniu (brak sieci albo błąd)
    if (lastFresh.current < started) return false;
    // kopia na urządzeniu nadąża za ekranem z opóźnieniem: tu czekamy, aż naprawdę się zapisze
    await new Promise((ok) => setTimeout(ok, 0));
    if (cloud && repo.saveCached && dbRef.current) await repo.saveCached(dbRef.current).catch(() => undefined);
    return true;
  }, [load, cloud, repo]);

  // pierwsze pobranie się nie udało (dane z kopii): ponawiaj co 30 s, aż dojdą świeże — bez czekania na schowanie aplikacji
  useEffect(() => {
    if (!cloud || fresh) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false && Date.now() - lastFresh.current > 30_000) void load(true);
    }, 30_000);
    return () => clearInterval(t);
  }, [cloud, fresh, load]);

  // kopia na urządzeniu nadąża za zmianami (nie tylko po pobraniu) — start z kopii nie cofa tego, co przed chwilą zapisano
  useEffect(() => {
    if (!cloud || !db || !repo.saveCached) return;
    const t = setTimeout(() => void repo.saveCached!(db).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [cloud, db, repo]);

  // Tryb lokalny: zmiana zapisana w innej karcie tej przeglądarki — wczytaj ją tutaj.
  useEffect(() => {
    if (cloud) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'panel-trenera:v1') void load();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [cloud, load]);

  // Trening w toku na drugim telefonie (trener ↔ podopieczny): co 15 s lekki odczyt samych znaczników,
  // bo pełne odświeżenie jest tylko przy powrocie do aplikacji.
  useEffect(() => {
    if (!cloud || !repo.pollLive) return;
    const poll = async () => {
      if (document.visibilityState !== 'visible' || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      try {
        const rows = await repo.pollLive!();
        const byId = new Map(rows.map((r) => [r.id, r]));
        const same = (a?: { at: string } | null, b?: { at: string } | null) => (a?.at ?? '') === (b?.at ?? '');
        setDb((cur) => {
          if (!cur) return cur;
          let changed = false;
          const clients = cur.clients.map((c) => {
            const r = byId.get(c.id);
            if (!r || (same(c.liveBy, r.liveBy) && same(c.athleteLive, r.athleteLive))) return c;
            changed = true;
            return { ...c, liveBy: r.liveBy, athleteLive: r.athleteLive };
          });
          return changed ? { ...cur, clients } : cur;
        });
      } catch {
        // pomocnicze — przy błędzie sieci spróbujemy za chwilę
      }
    };
    const t = setInterval(() => void poll(), 15_000);
    return () => clearInterval(t);
  }, [cloud, repo]);

  // Po powrocie do aplikacji (inne urządzenie mogło coś zmienić) — odśwież dane z chmury.
  useEffect(() => {
    if (!cloud) return;
    const onVis = () => document.visibilityState === 'visible' && Date.now() - lastFresh.current > 90_000 && void load();
    const onOnline = () => Date.now() - lastFresh.current > 90_000 && void load();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
    };
  }, [cloud, load]);

  const toast = useCallback((raw: string, action?: { label: string; run: () => void }) => {
    // podopieczny nie dostaje instrukcji technicznych (Supabase, sekcje SQL): tylko co się stało i co zrobić
    const text = scopeRef.current.startsWith('client')
      ? raw
          .replace(/ ?Baza wymaga aktualizacji po stronie trenera \([^)]*\)\./, ' Napisz do trenera, że aplikacja wymaga u niego aktualizacji.')
          .replace(/wymaga aktualizacji bazy przez trenera \([^)]*\)\./, 'wymaga aktualizacji po stronie trenera.')
      : raw;
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-1), { id, text, action }]); // najwyżej dwa naraz
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 9000 : Math.min(8000, 2600 + text.length * 45));
  }, []);

  /** Wysyła czekające zapisy offline (po kolei); po sukcesie — powiadomienie. */
  // jedno wywołanie naraz: dwa szybkie zapisy tego samego (ankieta, raport, samopoczucie) nie dojdą do bazy w odwrotnej
  // kolejności; bez odpowiedzi przez 15 s — jak brak sieci (wpis idzie do kolejki, ekran nie wisi)
  const callChain = useRef<Promise<unknown>>(Promise.resolve());
  const runCall = useCallback(
    (c: QueuedCall) => {
      const run = callChain.current.then(() => withTimeout((repo[c.method] as (...a: unknown[]) => Promise<void>).apply(repo, c.args), cloud ? APPLY_TIMEOUT_MS : 0));
      callChain.current = run.catch(() => undefined);
      return run;
    },
    [repo, cloud],
  );
  const flushingCalls = useRef<Promise<{ sent: number; failed: number }> | null>(null);
  const flushCalls = useCallback(() => {
    if (flushingCalls.current) return flushingCalls.current;
    const run = (async () => {
      let sent = 0;
      let failed = 0;
      while (callsRef.current.length) {
        const c = callsRef.current[0];
        try {
          await runCall(c);
          sent++;
          keep((d) => applyCalls(d, [c]));
          logSent(callItem(c));
        } catch (e) {
          if (isNetworkError(e)) break;
          failed++;
          addRejected({ label: c.label, error: errorText(e), call: c });
        }
        // nowsza wersja tego wpisu (zapisana w trakcie wysyłki) zostaje w kolejce
        setCalls(callsRef.current.filter((x) => x !== c));
      }
      return { sent, failed };
    })();
    flushingCalls.current = run;
    return run.finally(() => {
      flushingCalls.current = null;
    });
  }, [runCall, addRejected, setCalls, keep, logSent]);

  /** Wpis podopiecznego: od razu do bazy, bez zasięgu — do kolejki ('queued'). Odmowa bazy — wyjątek. */
  const viaQueue = useCallback(
    async (call: Omit<QueuedCall, 'at'>): Promise<'sent' | 'queued'> => {
      const c: QueuedCall = { ...call, at: new Date().toISOString() };
      if (!cloud) return (await runCall(c), 'sent');
      const mark = (list: QueuedCall[]) => {
        inflightRef.current = list;
        writeCalls(scopeRef.current, journal(callsRef.current, list));
      };
      mark([...inflightRef.current, c]);
      // po kolei: dwie wersje tego samego wpisu w locie mogłyby dojść do bazy w odwrotnej kolejności
      const job = directChain.current.then(async (): Promise<'sent' | 'queued'> => {
        const done = () => inflightRef.current.filter((x) => x !== c);
        if (callsRef.current.length) {
          // starsze wpisy czekają — nowy staje za nimi (kolejność zapisów zostaje)
          inflightRef.current = done();
          setCalls(enqueueCall(callsRef.current, c));
          void flushCalls();
          return 'queued';
        }
        try {
          await runCall(c);
          keep((d) => applyCalls(d, [c]));
          mark(done());
          return 'sent';
        } catch (e) {
          if (!isNetworkError(e)) {
            mark(done());
            throw e;
          }
          inflightRef.current = done();
          setCalls(enqueueCall(callsRef.current, c));
          return 'queued';
        }
      });
      directChain.current = job.catch(() => undefined);
      return job;
    },
    [cloud, runCall, setCalls, flushCalls, keep],
  );

  const sendPending = useCallback(async () => {
    const box = outbox.current;
    const hadCalls = callsRef.current.length;
    if (!box?.items.length && !hadCalls) return;
    const r = box?.items.length ? await box.flush() : { sent: 0, failed: [] as Change[] };
    const rc = hadCalls ? await flushCalls() : { sent: 0, failed: 0 };
    if (r.failed.length || rc.failed) {
      toast('Części zmian baza nie przyjęła. Są w „Niewysłane”, możesz je ponowić albo pobrać.');
      void load();
    }
    if (r.sent + rc.sent > 0 && !box?.items.length && !callsRef.current.length) toast('Wysłano zmiany zapisane bez internetu.');
  }, [toast, load, flushCalls]);

  const retryRejected = useCallback(
    async (id: string) => {
      const r = rejectedRef.current.find((x) => x.id === id);
      if (!r) return;
      try {
        if (r.change) await repo.apply([r.change]);
        else if (r.call) await runCall(r.call);
        setRejected(rejectedRef.current.filter((x) => x.id !== id));
        logSent(r.change ? changeItem(r.change, undefined, nameOf) : callItem(r.call!));
        toast('Zapisane.');
        void load();
      } catch (e) {
        setRejected(rejectedRef.current.map((x) => (x.id === id ? { ...x, error: errorText(e), at: new Date().toISOString() } : x)));
        toast(isNetworkError(e) ? 'Brak internetu. Spróbuj, gdy wróci połączenie.' : 'Baza dalej tego nie przyjmuje. Pobierz zmianę i napisz do trenera albo odrzuć.');
      }
    },
    [repo, runCall, setRejected, toast, load, logSent, nameOf],
  );
  const dropRejected = useCallback((id?: string) => setRejected(id ? rejectedRef.current.filter((x) => x.id !== id) : []), [setRejected]);

  // ponowna wysyłka: powrót internetu, powrót do aplikacji, co 30 s
  useEffect(() => {
    if (!pending && !callCount) return;
    const go = () => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) void sendPending();
    };
    const onVis = () => document.visibilityState === 'visible' && go();
    window.addEventListener('online', go);
    window.addEventListener('focus', go);
    document.addEventListener('visibilitychange', onVis);
    const t = setInterval(go, 30_000);
    // od razu przy starcie (krótkie otwarcie aplikacji też wysyła zaległe zapisy)
    go();
    return () => {
      window.removeEventListener('online', go);
      window.removeEventListener('focus', go);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(t);
    };
  }, [pending, callCount, sendPending]);

  /** Zapis zmian; zwraca false, gdy się nie udał (wtedy np. trening zostaje do ponownego zapisu). */
  const apply = useCallback(
    async (changes: Change[], message?: string): Promise<boolean> => {
      let before: Db | null = null;
      setDb((cur) => {
        before = cur;
        return cur ? applyChanges(cur, changes) : cur;
      });
      const mark = { at: Date.now(), changes };
      recent.current.push(mark);
      const fly = (on: boolean) => {
        flyingRef.current = on ? [...flyingRef.current, changes] : flyingRef.current.filter((x) => x !== changes);
        setQueueTick((n) => n + 1);
      };
      if (cloud) fly(true);
      try {
        // brak sieci: zmiana zostaje na ekranie i w kolejce na tym urządzeniu, wyśle się sama
        const had = outbox.current?.items.length ?? 0;
        const res = outbox.current ? await outbox.current.submit(changes) : (await repo.apply(changes), 'sent');
        if (res === 'queued') toast('Brak internetu. Zapisane na tym telefonie, wyślę, gdy wróci połączenie.');
        else if (had > 0 && !outbox.current?.items.length) toast('Wysłano zapisane offline treningi.');
        if (res === 'sent' && message) toast(message);
        return true;
      } catch (e) {
        // współpracownik bez uprawnień (data/staffRepository.ts): konkretny powód zamiast „sprawdź internet”
        toast((e as { permission?: boolean } | null)?.permission ? (e as Error).message : 'Nie udało się zapisać. Sprawdź internet i spróbuj ponownie.');
        recent.current = recent.current.filter((r) => r !== mark);
        // cofamy podgląd zmiany, żeby ponowny zapis nie zdublował treningu
        const was = before as Db | null;
        if (was) setDb((cur) => (cur ? revertChanges(cur, was, changes) : cur));
        if (typeof navigator === 'undefined' || navigator.onLine) void load();
        return false;
      } finally {
        if (cloud) fly(false);
      }
    },
    [toast, repo, load, cloud],
  );

  const saveCheckin = useCallback(
    async (clientId: string, checkin: Checkin) => {
      setDb((cur) =>
        cur
          ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, checkins: [...c.checkins.filter((x) => x.date !== checkin.date), checkin] } : c)) }
          : cur,
      );
      try {
        const r = await viaQueue({ key: `checkin:${clientId}:${checkin.date}`, method: 'saveCheckin', args: [clientId, checkin], label: `Samopoczucie · ${checkin.date}` });
        toast(r === 'queued' ? 'Brak internetu. Zapisane na tym telefonie, wyślę, gdy wróci połączenie.' : 'Samopoczucie zapisane.');
      } catch (e) {
        toast((e as Error).message === 'DB_OUTDATED' ? 'Samopoczucie nie zapisało się. Baza wymaga aktualizacji po stronie trenera (Supabase, sekcja 7 w hardening.sql).' : 'Nie udało się zapisać samopoczucia. Sprawdź połączenie.');
        void load();
      }
    },
    [viaQueue, toast, load],
  );

  /** Pomiar od podopiecznego (waga, obwody) — osobna lista, zapis przez funkcję w bazie. */
  const addMeasurement = useCallback(
    async (clientId: string, m: Measurement) => {
      const item: Measurement = { ...m, by: 'client' };
      setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, selfMeasurements: [...(c.selfMeasurements ?? []), item] } : c)) } : cur));
      try {
        const r = await viaQueue({ key: `meas:${item.id}`, method: 'addMeasurement', args: [clientId, item], label: `Pomiar · ${item.date}` });
        toast(r === 'queued' ? 'Brak internetu. Zapisane na tym telefonie, wyślę, gdy wróci połączenie.' : 'Pomiar zapisany.');
        return true;
      } catch {
        toast('Nie udało się zapisać pomiaru. Sprawdź połączenie.');
        void load();
        return false;
      }
    },
    [viaQueue, toast, load],
  );

  /** Ankieta podopiecznego — zapis całości (poprawki w każdej chwili). */
  const saveIntake = useCallback(
    async (clientId: string, intake: Intake) => {
      const prev = db?.clients.find((c) => c.id === clientId)?.intake;
      setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, intake } : c)) } : cur));
      try {
        const r = await viaQueue({ key: `intake:${clientId}`, method: 'saveIntake', args: [clientId, intake], label: 'Ankieta startowa' });
        if (r === 'queued') toast('Brak internetu. Zapisane na tym telefonie, wyślę, gdy wróci połączenie.');
        return true;
      } catch (e) {
        // cofamy tylko, gdy na ekranie dalej jest ta (nieudana) wersja — nowszej nie ruszamy
        setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId && c.intake === intake ? { ...c, intake: prev } : c)) } : cur));
        toast(e instanceof Error && e.message === 'DB_OUTDATED' ? 'Pliki w ankiecie się nie zapisały. Baza wymaga aktualizacji po stronie trenera (Supabase, sekcja 18 w hardening.sql).' : 'Nie udało się zapisać ankiety. Sprawdź połączenie i spróbuj ponownie.');
        return false;
      }
    },
    [db, viaQueue, toast],
  );

  const saveClientEntry = useCallback(
    async (clientId: string, kind: ClientEntryKind, entry: WeeklyReport | ProgressPhoto | DayLog | import('../domain').ConsentEntry | import('../domain').Absence | import('../domain').ExNote | import('../lib/dayExtra').DayExtra | import('../lib/uiPrefs').UiPref | import('../lib/athletePrefs').AthletePref, okMessage?: string) => {
      const ekey = (x: { id?: string; date?: string }) => x.id ?? x.date;
      if (kind === 'consents' && cloud && scopeRef.current.startsWith('trainer')) {
        // baza przyjmuje zgody (RODO) tylko z konta podopiecznego
        toast('Zgodę może dać albo cofnąć tylko podopieczny, po zalogowaniu na swoim telefonie.');
        return false;
      }
      const prevEntry = ((db?.clients.find((c) => c.id === clientId)?.[kind] ?? []) as { id?: string; date?: string }[]).find((x) => ekey(x) === ekey(entry as { id?: string; date?: string }));
      const upd = (list: unknown) => withEntry((list ?? []) as { id?: string; date?: string }[], entry as { id?: string; date?: string });
      setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, [kind]: upd(c[kind]) } : c)) } : cur));
      try {
        const ek = (entry as { id?: string; date?: string }).id ?? (entry as { date?: string }).date;
        const r = await viaQueue({ key: `entry:${clientId}:${kind}:${ek}`, method: 'saveClientEntry', args: [clientId, kind, entry], label: `${ENTRY_LABEL[kind]}${(entry as { date?: string }).date ? ' · ' + (entry as { date?: string }).date : ''}` });
        if (r === 'queued') toast('Brak internetu. Zapisane na tym telefonie, wyślę, gdy wróci połączenie.');
        else if (okMessage) toast(okMessage);
        return true;
      } catch (e) {
        // cofamy tylko ten jeden wpis (inne, zapisane w międzyczasie, zostają)
        const undo = (list: unknown) => {
          const l = (list ?? []) as { id?: string; date?: string }[];
          if (!l.includes(entry as { id?: string; date?: string })) return l;
          const rest = l.filter((x) => x !== entry);
          return prevEntry ? withEntry(rest, prevEntry) : rest;
        };
        setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, [kind]: undo(c[kind]) } : c)) } : cur));
        const m = (e as Error).message;
        toast(m === 'DB_OUTDATED' || m === 'DB_OUTDATED_22' ? `Nie zapisało się. Baza wymaga aktualizacji po stronie trenera (Supabase, sekcja ${m === 'DB_OUTDATED_22' ? '22' : kind === 'consents' ? '24' : kind === 'absences' || kind === 'exNotes' ? '26' : kind === 'uiPrefs' ? '71' : kind === 'prefs' ? '74' : '19'} w hardening.sql).` : 'Nie udało się zapisać. Sprawdź połączenie i spróbuj ponownie.');
        return false;
      }
    },
    [db, viaQueue, toast, cloud],
  );

  const saveDayTags = useCallback(
    (clientId: string, entry: import('../lib/dayTags').DayTags) => viaQueue({ key: `tags:${clientId}:${entry.date}`, method: 'saveDayTags', args: [clientId, entry], label: `Co było inaczej · ${entry.date}` }),
    [viaQueue],
  );

  // odhaczenia zapisywane po kolei — szybkie stuknięcia nie wyprzedzają się w sieci
  const habitQueue = useRef<Promise<unknown>>(Promise.resolve());
  const saveHabitDay = useCallback(
    async (clientId: string, date: string, done: string[]) => {
      setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, habitLog: withDay(c.habitLog, date, done) } : c)) } : cur));
      const job = habitQueue.current.then(() => viaQueue({ key: `habit:${clientId}:${date}`, method: 'saveHabitDay', args: [clientId, date, done], label: `Nawyki · ${date}` }));
      habitQueue.current = job.catch(() => undefined);
      try {
        await job;
      } catch (e) {
        toast((e as Error).message === 'DB_OUTDATED' ? 'Odhaczenie nie zapisało się. Baza wymaga aktualizacji po stronie trenera (Supabase, sekcja 10 w hardening.sql).' : 'Nie udało się zapisać. Sprawdź połączenie.');
        void load();
      }
    },
    [viaQueue, toast, load],
  );

  /** Notatka od podopiecznego: zapis w aplikacji + e-mail do trenera. */
  const sendClientMessage = useCallback(
    async (clientId: string, text: string, extra: Pick<ClientNote, 'ref' | 'media' | 'textAuto' | 'sessionId' | 'urgent'>): Promise<boolean> => {
      const note: ClientNote = { id: uid(), at: new Date().toISOString(), text: text.trim().slice(0, 2000), ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v != null)) };
      const client = db?.clients.find((c) => c.id === clientId);
      // trener na urlopie: automatyczna odpowiedź (ta sama, którą dopisze baza — sekcja 29; id raz na dzień)
      const vac = client ? vacationAutoReply(client, getTrainerProfileCache()) : null;
      setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, inbox: [...(c.inbox ?? []), note], ...(vac && !(c.replies ?? []).some((r) => r.id === vac.id) ? { replies: [...(c.replies ?? []), vac] } : {}) } : c)) } : cur));
      let saved = true;
      try {
        const r = await viaQueue({ key: `note:${note.id}`, method: 'addClientNote', args: [clientId, note], label: `Wiadomość: ${note.text.slice(0, 40)}` });
        if (r === 'queued') {
          toast('Brak internetu. Wiadomość czeka na tym telefonie, wyślę ją, gdy wróci połączenie.');
          return true;
        }
      } catch {
        saved = false;
        // nie zapisało się w bazie — nie udajemy, że jest w aplikacji
        setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, inbox: (c.inbox ?? []).filter((n) => n.id !== note.id) } : c)) } : cur));
      }
      const mail = await emailTrainer(client?.name ?? 'Podopieczny', client?.email, note.urgent ? `PILNE: ${note.text}` : note.text);
      if (!saved && mail !== 'sent') {
        toast('Nie udało się wysłać. Sprawdź połączenie i spróbuj ponownie.');
        return false;
      }
      toast(saved && mail !== 'failed' ? 'Wysłano do trenera.' : saved ? 'Zapisano w aplikacji (e-mail nie wyszedł, trener zobaczy wiadomość w panelu).' : 'Wysłano e-mailem do trenera.');
      return true;
    },
    [db, viaQueue, toast],
  );
  const sendClientNote = useCallback(
    (clientId: string, text: string, sessionId?: string) => sendClientMessage(clientId, text, sessionId ? { sessionId } : {}),
    [sendClientMessage],
  );

  const chatOp = useCallback(
    async (op: import('../lib/chatOps').ChatOp, label: string): Promise<boolean> => {
      const cid = op.clientId;
      setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === cid ? applyChatOp(c, op) : c)) } : cur));
      const key = op.t === 'badDay' ? `badDay:${cid}` : op.t === 'edit' ? `edit:${op.id}` : `talk:${op.op}:${op.id}`;
      try {
        const r = await viaQueue({ key, method: 'chatOp', args: [cid, op], label });
        if (r === 'queued') toast('Brak internetu. Zapisane na tym telefonie, wyślę, gdy wróci połączenie.');
        return true;
      } catch (e) {
        const m = (e as Error)?.message ?? '';
        toast(m === 'DB_OUTDATED' ? 'Nie zapisało się. Baza wymaga aktualizacji po stronie trenera (Supabase, sekcja 72 w hardening.sql).' : /^(Minęło|Najwyżej|Ta wiadomość|Tej wiadomości|Nie ma)/.test(m) ? `${m.replace(/\.$/, '')}.` : 'Nie udało się zapisać. Sprawdź połączenie i spróbuj ponownie.');
        void load(true); // wraca stan z bazy
        return false;
      }
    },
    [viaQueue, toast, load],
  );

  const respondAppointment = useCallback(
    async (id: string, kind: 'confirm' | 'cancel', reason?: string): Promise<boolean> => {
      if (!repo.respondAppointment) return false;
      try {
        const saved = await repo.respondAppointment(id, kind, reason);
        if (saved) {
          const fx = (cur: Db): Db => ({ ...cur, appointments: cur.appointments.map((a) => (a.id === id ? { ...a, ...saved, id: a.id, clientId: a.clientId } : a)) });
          keep(fx);
          setDb((cur) => (cur ? fx(cur) : cur));
        }
        return true;
      } catch (e) {
        const m = (e as Error).message;
        toast(m === 'DB_OUTDATED' ? 'Nie zapisało się. Baza wymaga aktualizacji po stronie trenera (Supabase, sekcja 23 w hardening.sql).' : /odbyła|zaplanowana/.test(m) ? m + '.' : 'Nie udało się zapisać. Sprawdź połączenie i spróbuj ponownie.');
        return false;
      }
    },
    [repo, toast, keep],
  );

  const movePlanWorkout = useCallback(
    async (planId: string, workoutId: string, date: string, from?: string) => {
      if (!repo.movePlanWorkout) return false;
      const before = db?.plans.find((p) => p.id === planId);
      if (!before) return false;
      const fx = (d: Db): Db => ({ ...d, plans: d.plans.map((p) => (p.id === planId ? moveWorkoutInPlan(p, workoutId, date, from, 'client') : p)) });
      const mine = moveWorkoutInPlan(before, workoutId, date, from, 'client');
      setDb((cur) => (cur ? { ...cur, plans: cur.plans.map((p) => (p.id === planId ? (p === before ? mine : moveWorkoutInPlan(p, workoutId, date, from, 'client')) : p)) } : cur));
      try {
        await repo.movePlanWorkout(planId, workoutId, date, from);
        keep(fx);
        return true;
      } catch (e) {
        // plan zmieniony w międzyczasie inną (zapisaną) zmianą — nie cofamy go do starej kopii, tylko pobieramy stan z bazy
        if (dbRef.current?.plans.find((p) => p.id === planId) === mine) setDb((cur) => (cur ? { ...cur, plans: cur.plans.map((p) => (p === mine ? before : p)) } : cur));
        else void load(true);
        toast(
          (e as Error)?.message === 'DB_OUTDATED'
            ? 'Przenoszenie treningów wymaga aktualizacji bazy przez trenera (sekcja 32). Napisz do trenera, kiedy zrobisz trening.'
            : navigator.onLine === false
              ? 'Brak internetu. Trening nie został przeniesiony.'
              : scopeRef.current.startsWith('client')
                ? 'Nie udało się przenieść treningu. Spróbuj za chwilę albo napisz do trenera.'
                : `Nie udało się przenieść treningu: ${(e as Error)?.message ?? 'błąd'}`,
        );
        return false;
      }
    },
    [repo, db, toast, keep, load],
  );
  const skipPlanWorkout = useCallback(
    async (planId: string, workoutId: string, reason?: string, undo = false) => {
      if (!repo.skipPlanWorkout) return false;
      const before = db?.plans.find((p) => p.id === planId);
      if (!before) return false;
      const one = (p: Db['plans'][number]) => (undo ? unskipWorkoutInPlan(p, workoutId) : skipWorkoutInPlan(p, workoutId, reason, 'client'));
      const mine = one(before);
      setDb((cur) => (cur ? { ...cur, plans: cur.plans.map((p) => (p.id === planId ? (p === before ? mine : one(p)) : p)) } : cur));
      try {
        await repo.skipPlanWorkout(planId, workoutId, reason, undo);
        keep((d) => ({ ...d, plans: d.plans.map((p) => (p.id === planId ? one(p) : p)) }));
        return true;
      } catch (e) {
        if (dbRef.current?.plans.find((p) => p.id === planId) === mine) setDb((cur) => (cur ? { ...cur, plans: cur.plans.map((p) => (p === mine ? before : p)) } : cur));
        else void load(true);
        toast(navigator.onLine === false ? 'Brak internetu. Zmiana nie została zapisana.' : scopeRef.current.startsWith('client') ? 'Nie udało się zapisać. Spróbuj za chwilę albo napisz do trenera.' : `Nie udało się zapisać: ${(e as Error)?.message ?? 'błąd'}`);
        return false;
      }
    },
    [repo, db, toast, keep, load],
  );
  const setAthleteLive = useCallback(
    async (clientId: string, mark: { name: string; workoutId?: string } | null) => {
      if (!repo.setAthleteLive) return;
      const athleteLive = mark ? { ...mark, at: new Date().toISOString() } : undefined;
      setDb((cur) => (cur ? { ...cur, clients: cur.clients.map((c) => (c.id === clientId ? { ...c, athleteLive } : c)) } : cur));
      try {
        await repo.setAthleteLive(clientId, mark);
      } catch {
        // znacznik pomocniczy — bez komunikatu (np. baza bez sekcji 27 albo brak internetu)
      }
    },
    [repo],
  );

  // zainteresowani: osobna lista poza `db` (tabela leads), odświeżana przy powrocie do aplikacji (najwyżej co 60 s)
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const leadsAt = useRef(0);
  const classSignup = useCallback(
    async (clientId: string, ref: import('../lib/groups').ClassRef, on: boolean) => {
      if (!repo.classSignup) return null;
      if (cloud && scopeRef.current.startsWith('trainer')) {
        // podgląd trybu podopiecznego u trenera: baza przyjmuje ten zapis tylko z konta podopiecznego
        toast('Tutaj zapisuje się tylko sam podopieczny. Ty dopiszesz go w Kalendarzu, na liście tych zajęć.');
        return null;
      }
      try {
        const saved = await repo.classSignup(clientId, ref, on);
        const fx = (cur: Db): Db => applyChanges(cur, [{ op: 'put', col: 'group_classes', item: saved }]);
        keep(fx);
        setDb((cur) => (cur ? fx(cur) : cur));
        return saved;
      } catch (e) {
        const m = (e as Error)?.message ?? '';
        toast(m === 'DB_OUTDATED' ? 'Zapisy na zajęcia wymagają aktualizacji bazy przez trenera (sekcja 62).' : navigator.onLine === false ? 'Brak internetu. Zapis na zajęcia wymaga połączenia.' : /zajęć|zajęcia|miejsc|poziom|Brak dostępu/.test(m) ? `${m.replace(/\.$/, '')}.` : 'Nie udało się zapisać. Spróbuj za chwilę.');
        return null;
      }
    },
    [repo, toast, keep, cloud],
  );
  const markAnn = useCallback(
    async (clientId: string, groupId: string, annId: string, reply?: string) => {
      if (!repo.markAnn) return;
      const fx = (cur: Db): Db => ({ ...cur, groups: (cur.groups ?? []).map((g) => (g.id === groupId ? withAnnSeen(g, annId, clientId, new Date(), reply) : g)) });
      try {
        await repo.markAnn(clientId, groupId, annId, reply);
        keep(fx);
        setDb((cur) => (cur ? fx(cur) : cur));
      } catch {
        // znacznik „przeczytane” to dodatek: brak sieci albo starsza baza nie przeszkadza w czytaniu
      }
    },
    [repo, keep],
  );

  const myReferrals = useCallback(
    async (clientId: string) => {
      try {
        return (await repo.myReferrals?.(clientId)) ?? null;
      } catch {
        return null; // dodatek: bez komunikatu o błędzie
      }
    },
    [repo],
  );

  const loadLeads = useCallback(async () => {
    if (!repo.loadLeads) return;
    leadsAt.current = Date.now();
    try {
      setLeads(await repo.loadLeads());
    } catch {
      // brak internetu — zostaje ostatnia lista
    }
  }, [repo]);
  useEffect(() => {
    void loadLeads();
    const onVis = () => document.visibilityState === 'visible' && Date.now() - leadsAt.current > 60_000 && void loadLeads();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [loadLeads]);
  const saveLead = useCallback(
    async (lead: Lead, okMessage?: string) => {
      if (!repo.saveLead) return false;
      const before = leads;
      setLeads((cur) => (cur ? (cur.some((l) => l.id === lead.id) ? cur.map((l) => (l.id === lead.id ? lead : l)) : [lead, ...cur]) : [lead]));
      try {
        await repo.saveLead(lead);
        if (okMessage) toast(okMessage);
        return true;
      } catch (e) {
        setLeads(before);
        toast(isNetworkError(e) ? 'Brak internetu. Zgłoszenie nie zostało zapisane.' : 'Nie udało się zapisać zgłoszenia.');
        return false;
      }
    },
    [repo, leads, toast],
  );
  const deleteLead = useCallback(
    async (id: string) => {
      if (!repo.deleteLead) return false;
      const before = leads;
      setLeads((cur) => (cur ? cur.filter((l) => l.id !== id) : cur));
      try {
        await repo.deleteLead(id);
        toast('Usunięto zgłoszenie.');
        return true;
      } catch {
        setLeads(before);
        toast('Nie udało się usunąć zgłoszenia.');
        return false;
      }
    },
    [repo, leads, toast],
  );

  const ask = useCallback(
    (message: string, opts: { confirm?: string; danger?: boolean; cancel?: string } = {}) =>
      new Promise<boolean>((resolve) =>
        setAsk({ message, confirm: opts.confirm ?? 'Usuń', danger: opts.danger ?? true, cancel: opts.cancel, resolve: (v) => resolve(v === true) }),
      ),
    [],
  );
  const choose = useCallback(
    (message: string, opts: { confirm: string; alt: string; danger?: boolean; cancel?: string }) =>
      new Promise<'confirm' | 'alt' | null>((resolve) =>
        setAsk({ message, confirm: opts.confirm, alt: opts.alt, danger: opts.danger ?? true, cancel: opts.cancel, resolve: (v) => resolve(v === 'alt' ? 'alt' : v ? 'confirm' : null) }),
      ),
    [],
  );

  const reset = useCallback(
    async (mode: 'seed' | 'empty') => {
      const next = mode === 'seed' ? sampleDb() : createEmpty();
      await repo.replaceAll(next);
      outbox.current?.clear();
      setCalls([]);
      setDb(next);
      toast(mode === 'seed' ? 'Wczytano dane przykładowe.' : 'Wyczyszczono dane.');
    },
    [toast, repo, setCalls],
  );

  const importDb = useCallback(
    async (next: Db) => {
      await repo.replaceAll(next);
      outbox.current?.clear();
      setCalls([]);
      setDb(next);
      toast('Zaimportowano dane.');
    },
    [toast, repo, setCalls],
  );

  const waiting = useMemo(
    () => [...(outbox.current?.items ?? []).map((ch) => changeItem(ch, timesRef.current[changeKey(ch)], nameOf)), ...callsRef.current.map(callItem)],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queueTick, callCount, pending, nameOf],
  );
  const unsent = useMemo(
    () => new Set([...(outbox.current?.items ?? []), ...flyingRef.current.flat()].map(changeKey)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queueTick, pending],
  );

  // rekordy liczone od nowego startu (193): przed ekranami, które je liczą
  const people = db?.clients;
  useMemo(() => setNewStarts(people ?? []), [people]);
  const value = useMemo(
    () =>
      db
        ? { db, latestDb, apply, toast, ask, choose, reset, importDb, saveCheckin, addMeasurement, saveIntake, saveClientEntry, saveDayTags, saveHabitDay, sendClientNote, sendClientMessage, chatOp, respondAppointment, setAthleteLive, movePlanWorkout, skipPlanWorkout, classSignup, markAnn, myReferrals, leads, saveLead, deleteLead, cloud, fresh, freshAt, refresh, pocketed, signOut, pending: pending + callCount, sendPending, waiting, sentLog, unsent, rejected, retryRejected, dropRejected }
        : null,
    [db, latestDb, apply, toast, ask, choose, reset, importDb, saveCheckin, addMeasurement, saveIntake, saveClientEntry, saveDayTags, saveHabitDay, sendClientNote, sendClientMessage, chatOp, respondAppointment, setAthleteLive, movePlanWorkout, skipPlanWorkout, classSignup, markAnn, myReferrals, leads, saveLead, deleteLead, cloud, fresh, freshAt, refresh, pocketed, signOut, pending, callCount, sendPending, waiting, sentLog, unsent, rejected, retryRejected, dropRejected],
  );
  if (loadError)
    return (
      <div className="center-screen">
        <div className="card auth-card">
          <h2>Brak połączenia</h2>
          <p className="muted">Nie udało się wczytać danych. Sprawdź internet i spróbuj ponownie.</p>
          <p className="muted small">{loadError}</p>
          <div className="actions">
            <button className="btn btn-primary" onClick={() => void load()}>
              Spróbuj ponownie
            </button>
            {signOut && (
              <button className="btn btn-ghost" onClick={signOut}>
                Wyloguj
              </button>
            )}
          </div>
        </div>
      </div>
    );
  if (!value)
    return (
      <BootSkeleton variant={skeleton} />
    );

  const close = (ok: boolean | 'alt') => {
    askState?.resolve(ok);
    setAsk(null);
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.action ? 'toast-action' : ''}`}>
            <span>{t.text}</span>
            {t.action && (
              <button
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  t.action!.run();
                  setToasts((x) => x.filter((y) => y.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
      {askState && <AskDialog state={askState} onClose={close} />}
    </Ctx.Provider>
  );
}

const ENTRY_LABEL: Record<ClientEntryKind, string> = {
  weeklyReports: 'Raport tygodniowy',
  progressPhotos: 'Zdjęcie sylwetki',
  dayLog: 'Żywienie i kroki',
  consents: 'Zgoda',
  absences: 'Nieobecność',
  exNotes: 'Notatka do ćwiczenia',
  dayExtra: 'Sen i cele żywieniowe',
  uiPrefs: 'Ustawienie widoku',
  prefs: 'Ustawienie',
};

/** Wpisy z kolejki offline nałożone na dane z serwera (po przeładowaniu zostają na ekranie). */
export function applyCalls(db: Db, calls: readonly QueuedCall[]): Db {
  if (!calls.length) return db;
  const on = (cid: string, f: (c: Db['clients'][number]) => Db['clients'][number]) => (db = { ...db, clients: db.clients.map((c) => (c.id === cid ? f(c) : c)) });
  for (const k of calls) {
    const [cid] = k.args as [string];
    if (k.method === 'chatOp') on(cid, (c) => applyChatOp(c, k.args[1] as import('../lib/chatOps').ChatOp));
    else if (k.method === 'saveCheckin') {
      const ch = k.args[1] as Checkin;
      on(cid, (c) => ({ ...c, checkins: [...c.checkins.filter((x) => x.date !== ch.date), ch] }));
    } else if (k.method === 'saveHabitDay') on(cid, (c) => ({ ...c, habitLog: withDay(c.habitLog, k.args[1] as string, k.args[2] as string[]) }));
    else if (k.method === 'addClientNote') {
      const n = k.args[1] as ClientNote;
      on(cid, (c) => (c.inbox ?? []).some((x) => x.id === n.id) ? c : { ...c, inbox: [...(c.inbox ?? []), n] });
    } else if (k.method === 'addMeasurement') {
      const m = k.args[1] as Measurement;
      on(cid, (c) => (c.selfMeasurements ?? []).some((x) => x.id === m.id) ? c : { ...c, selfMeasurements: [...(c.selfMeasurements ?? []), m] });
    } else if (k.method === 'saveIntake') on(cid, (c) => ({ ...c, intake: k.args[1] as Intake }));
    else if (k.method === 'saveClientEntry') {
      const kind = k.args[1] as ClientEntryKind;
      on(cid, (c) => ({ ...c, [kind]: withEntry((c[kind] ?? []) as { id?: string; date?: string }[], k.args[2] as { id?: string; date?: string }) }));
    }
  }
  return db;
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore poza StoreProvider');
  return v;
}

/** Okno potwierdzenia: przy usuwaniu fokus startuje na „Anuluj”, Escape anuluje. */
function AskDialog({ state, onClose }: { state: AskState; onClose: (ok: boolean | 'alt') => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, () => onClose(false), state.danger ? '.ask-cancel' : '.ask-ok');
  return (
    <div className="modal-backdrop ask-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose(false)}>
      <div ref={ref} className="card modal modal-sm" role="alertdialog" aria-modal="true" aria-describedby="ask-text" tabIndex={-1}>
        <p className="ask-text" id="ask-text">
          {state.message}
        </p>
        <div className="modal-actions">
          <button className="btn btn-ghost ask-cancel" onClick={() => onClose(false)}>
            {state.cancel ?? 'Anuluj'}
          </button>
          {state.alt && (
            <button className="btn btn-secondary ask-alt" onClick={() => onClose('alt')}>
              {state.alt}
            </button>
          )}
          <button className={`${state.danger ? 'btn btn-danger' : 'btn btn-primary'} ask-ok`} onClick={() => onClose(true)}>
            {state.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Podgląd „Zobacz jako {imię}”: te same dane, ale każdy zapis jest zablokowany (komunikat zamiast zapisu).
 * Czytanie, pytania i powiadomienia działają jak zwykle.
 */
export function ReadOnlyStore({ children, message = 'To tylko podgląd. Nic się nie zapisuje.' }: { children: ReactNode; message?: string }) {
  const v = useStore();
  const value = useMemo<StoreValue>(() => {
    const no = () => {
      v.toast(message);
      return Promise.resolve(false);
    };
    const noVoid = () => {
      v.toast(message);
      return Promise.resolve();
    };
    return {
      ...v,
      // pliki nie są w podglądzie wysyłane (lib/previewStorage.ts): zamiast „sprawdź połączenie” prawdziwy powód
      toast: (m, action) => v.toast(/^Nie udało się (wysłać|zapisać)/.test(m) ? message : m, action),
      apply: no,
      reset: noVoid,
      importDb: noVoid,
      saveCheckin: noVoid,
      addMeasurement: no,
      saveIntake: no,
      saveClientEntry: no,
      saveDayTags: () => Promise.reject(new Error('PREVIEW')),
      saveHabitDay: noVoid,
      sendClientNote: no,
      sendClientMessage: no,
      chatOp: no,
      respondAppointment: no,
      // znacznik treningu w toku ustawia się sam (bez komunikatu) — w podglądzie po cichu nic
      setAthleteLive: () => Promise.resolve(),
      movePlanWorkout: no,
      skipPlanWorkout: no,
      classSignup: () => (v.toast(message), Promise.resolve(null)),
      markAnn: () => Promise.resolve(),
      saveLead: no,
      deleteLead: no,
      fresh: false,
      // kolejka tego telefonu należy do trenera, nie do oglądanej osoby
      pending: 0,
      sendPending: () => Promise.resolve(),
      waiting: [],
      sentLog: [],
      rejected: [],
      retryRejected: () => Promise.resolve(),
      dropRejected: () => undefined,
    };
  }, [v, message]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Dane sprzed przekształcenia przez MappedStore (np. kopia danych podopiecznego musi być pełna). */
const RawDb = createContext<Db | null>(null);

/**
 * Te same zapisy i powiadomienia, ale ekrany poniżej dostają przekształcone dane (`map`), np. bez masy ciała,
 * gdy podopieczny nie chce jej widzieć (lib/hideWeight.ts). Dane w bazie się nie zmieniają.
 */
export function MappedStore({ map, children }: { map: (db: Db) => Db; children: ReactNode }) {
  const v = useStore();
  const db = useMemo(() => map(v.db), [map, v.db]);
  const value = useMemo<StoreValue>(() => ({ ...v, db, latestDb: () => map(v.latestDb()) }), [v, db, map]);
  return (
    <RawDb.Provider value={v.db}>
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
    </RawDb.Provider>
  );
}

/** Pełne dane także wewnątrz MappedStore. */
export function useRawDb(): Db {
  const raw = useContext(RawDb);
  const { db } = useStore();
  return raw ?? db;
}
