import type { Intake } from '../lib/intake';
import type { Appointment, Checkin, Client, ClientNote, DayLog, Group, GroupClass, LibraryExercise, Location, Measurement, Plan, ProgressPhoto, TrainerNotes, TrainingSession, WeeklyReport } from '../domain';

export interface Db {
  clients: Client[];
  plans: Plan[];
  sessions: TrainingSession[];
  appointments: Appointment[];
  library: LibraryExercise[];
  locations: Location[];
  /** Tylko trener: wywiad zdrowotny i prywatne notatki (osobna tabela w bazie). */
  trainer_notes: TrainerNotes[];
  /** Stałe grupy (budowa/GRUPY-model.md). Opcjonalne w typie: starsze kopie i dane współpracownika ich nie mają; `normalizeDb` zawsze uzupełnia. */
  groups?: Group[];
  /** Zajęcia grupowe: terminy z zapisami i listą obecności. */
  group_classes?: GroupClass[];
}

type Rec = Record<string, unknown>;
const isRec = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const isDate = (x: unknown) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x);

/** Rekordy z `id`; pomija śmieci (np. zapisane ręcznie przez API), żeby jeden zły wiersz nie zablokował całego panelu. */
function clean<T>(list: unknown, ok: (r: Rec) => boolean, fix: (r: Rec) => Rec = (r) => r): T[] {
  return arr(list)
    .filter((r): r is Rec => isRec(r) && typeof r.id === 'string' && ok(r))
    .map((r) => fix(r) as T);
}

/** Uzupełnia brakujące kolekcje i pola (dane ze starszej wersji aplikacji albo uszkodzone). */
export function normalizeDb(db: Partial<Db>): Db {
  return {
    clients: clean<Client>(db.clients, (r) => typeof r.name === 'string', (r) => ({
      ...r,
      payments: arr(r.payments)
        .filter((p) => isRec(p) && isDate(p.date))
        .map((p) => ({ type: 'pojedyncza', status: 'due', ...(p as Rec), amount: typeof (p as Rec).amount === 'number' ? (p as Rec).amount : 0 })),
      measurements: arr(r.measurements).filter(isRec),
      intake: isRec(r.intake) && isRec(r.intake.answers)
        ? {
            ...r.intake,
            answers: Object.fromEntries(Object.entries(r.intake.answers as Rec).filter(([, v]) => typeof v === 'string')),
            // pliki: tylko poprawne wpisy (odnośnik do magazynu, nazwa)
            files: Array.isArray(r.intake.files) ? (r.intake.files as unknown[]).filter((f): f is Rec => isRec(f) && typeof f.ref === 'string' && /^(sb|idb):/.test(f.ref) && typeof f.name === 'string') : undefined,
          }
        : undefined,
      selfMeasurements: Array.isArray(r.selfMeasurements) ? r.selfMeasurements.filter((m) => isRec(m) && isDate(m.date)) : undefined,
      tests: arr(r.tests).filter(isRec),
      injuryLog: arr(r.injuryLog).filter(isRec),
      checkins: arr(r.checkins).filter((c) => isRec(c) && isDate(c.date)),
      habits: Array.isArray(r.habits)
        ? r.habits
            .filter((h): h is Rec => isRec(h) && typeof h.id === 'string' && typeof h.title === 'string')
            .map((h) => {
              const sc = isRec(h.schedule) ? h.schedule : {};
              const kind = sc.kind === 'week' || sc.kind === 'month' ? sc.kind : 'daily';
              return { ...h, schedule: kind === 'daily' ? { kind } : { kind, days: arr(sc.days).filter((d) => Number.isInteger(d)) } };
            })
        : undefined,
      habitLog: Array.isArray(r.habitLog) ? r.habitLog.filter((d) => isRec(d) && isDate(d.date) && Array.isArray(d.done)) : undefined,
      inbox: Array.isArray(r.inbox)
        ? r.inbox.filter((n): n is Rec => isRec(n) && typeof n.text === 'string').map((n, i) => ({ ...n, id: typeof n.id === 'string' ? n.id : `n${i}`, at: typeof n.at === 'string' ? n.at : '' }))
        : undefined,
      weeklyReports: Array.isArray(r.weeklyReports) ? r.weeklyReports.filter((x) => isRec(x) && typeof x.id === 'string' && isDate(x.week)) : undefined,
      progressPhotos: Array.isArray(r.progressPhotos) ? r.progressPhotos.filter((x) => isRec(x) && typeof x.id === 'string' && isDate(x.date) && typeof x.ref === 'string' && /^(sb|idb):/.test(x.ref)) : undefined,
      dayLog: Array.isArray(r.dayLog) ? r.dayLog.filter((x) => isRec(x) && isDate(x.date)) : undefined,
      replies: Array.isArray(r.replies)
        ? r.replies.filter((n): n is Rec => isRec(n) && typeof n.text === 'string').map((n, i) => ({ ...n, id: typeof n.id === 'string' ? n.id : `r${i}`, at: typeof n.at === 'string' ? n.at : '', text: n.text as string }))
        : undefined,
    })),
    plans: clean<Plan>(db.plans, (r) => typeof r.clientId === 'string', (r) => ({
      ...r,
      weeks: arr(r.weeks).filter(isRec).map((w) => ({ ...w, workouts: arr(w.workouts).filter(isRec).map((k) => ({ ...k, exercises: arr(k.exercises).filter(isRec).map((e) => ({ ...e, groups: arr(e.groups).filter(isRec) })) })) })),
    })),
    sessions: clean<TrainingSession>(db.sessions, (r) => typeof r.clientId === 'string' && isDate(r.date), (r) => ({
      ...r,
      charge: typeof r.charge === 'string' ? r.charge : 'brak',
      exercises: arr(r.exercises).filter((e) => isRec(e) && typeof e.name === 'string').map((e) => ({ ...(e as Rec), setsLog: Array.isArray((e as Rec).setsLog) ? ((e as Rec).setsLog as unknown[]).filter(isRec) : undefined })),
    })),
    appointments: clean<Appointment>(db.appointments, (r) => typeof r.clientId === 'string' && isDate(r.date) && typeof r.time === 'string', (r) => ({
      ...r,
      status: ['planned', 'done', 'cancel', 'noshow'].includes(r.status as string) ? r.status : 'planned',
    })),
    library: clean<LibraryExercise>(db.library, (r) => typeof r.name === 'string'),
    locations: clean<Location>(db.locations, (r) => typeof r.name === 'string', (r) => ({ ...r, payouts: arr(r.payouts).filter(isRec) })),
    trainer_notes: clean<TrainerNotes>(db.trainer_notes, (r) => typeof r.clientId === 'string', (r) => ({ ...r, visits: arr(r.visits).filter((v) => isRec(v) && typeof v.text === 'string') })),
    groups: clean<Group>(db.groups, (r) => typeof r.name === 'string', (r) => ({
      ...r,
      memberIds: arr(r.memberIds).filter((x) => typeof x === 'string'),
      slots: arr(r.slots).filter((x) => isRec(x) && Number.isInteger(x.day) && typeof x.time === 'string'),
      plan: isRec(r.plan) ? { ...r.plan, workouts: arr(r.plan.workouts).filter(isRec).map((w) => ({ ...w, exercises: arr(w.exercises).filter((e) => isRec(e) && typeof e.name === 'string') })), exceptions: arr(r.plan.exceptions).filter(isRec) } : undefined,
      blocks: Array.isArray(r.blocks) ? r.blocks.filter(isRec) : undefined,
      announcements: Array.isArray(r.announcements) ? r.announcements.filter((a) => isRec(a) && typeof a.id === 'string' && typeof a.text === 'string') : undefined,
    })),
    group_classes: clean<GroupClass>(db.group_classes, (r) => isDate(r.date) && typeof r.time === 'string', (r) => ({
      ...r,
      name: typeof r.name === 'string' ? r.name : 'Zajęcia',
      signups: arr(r.signups).filter((x) => isRec(x) && typeof x.clientId === 'string' && ['in', 'wait', 'out'].includes(x.status as string)),
      attendance: isRec(r.attendance) ? r.attendance : undefined,
      blocks: Array.isArray(r.blocks) ? r.blocks.filter(isRec) : undefined,
    })),
  };
}

export type Collection = keyof Db;
type Item<C extends Collection> = NonNullable<Db[C]>[number];

/** Zmiana w danych: zapis (upsert) lub usunięcie jednego rekordu kolekcji. */
export type Change =
  | { [C in Collection]: { op: 'put'; col: C; item: Item<C> } }[Collection]
  | { op: 'del'; col: Collection; id: string };

export const put = <C extends Collection>(col: C, item: Item<C>): Change => ({ op: 'put', col, item }) as Change;
export const del = (col: Collection, id: string): Change => ({ op: 'del', col, id });

/** Stosuje zmiany do kopii bazy (rekordy identyfikowane po `id`). */
export function applyChanges(db: Db, changes: Change[]): Db {
  const next = { ...db } as Record<Collection, { id: string }[]>;
  for (const ch of changes) {
    const list = next[ch.col] ?? [];
    if (ch.op === 'del') next[ch.col] = list.filter((x) => x.id !== ch.id);
    else {
      const i = list.findIndex((x) => x.id === ch.item.id);
      next[ch.col] = i >= 0 ? list.map((x, j) => (j === i ? ch.item : x)) : [...list, ch.item];
    }
  }
  return next as unknown as Db;
}

/** Cofa na ekranie TYLKO rekordy z nieudanego zapisu (do stanu `before`); reszta zmian zrobionych w międzyczasie zostaje. */
export function revertChanges(cur: Db, before: Db, changes: Change[]): Db {
  const next = { ...cur } as Record<Collection, { id: string }[]>;
  for (const ch of changes) {
    const id = ch.op === 'del' ? ch.id : ch.item.id;
    const old = ((before[ch.col] ?? []) as { id: string }[]).find((x) => x.id === id);
    next[ch.col] ??= [];
    const now = next[ch.col].find((x) => x.id === id);
    // rekord zmieniony już przez nowszy zapis — nie ruszamy
    if (ch.op === 'put' ? now !== ch.item : now !== undefined) continue;
    next[ch.col] = old ? (now ? next[ch.col].map((x) => (x.id === id ? old : x)) : [...next[ch.col], old]) : next[ch.col].filter((x) => x.id !== id);
  }
  return next as unknown as Db;
}

/**
 * Warstwa danych. Implementacja localStorage teraz; Supabase później
 * (każda kolekcja = tabela, `Change` = upsert/delete wiersza).
 */
export interface Repository {
  load(): Promise<Db>;
  /** Ostatnie dane zapisane na urządzeniu (start aplikacji bez czekania na sieć); null, gdy ich nie ma. */
  loadCached?(): Promise<Db | null>;
  /** Zapis bieżącego stanu jako kopii na urządzeniu (start offline pokazuje też zmiany zrobione po ostatnim pobraniu). */
  saveCached?(db: Db): Promise<void>;
  /** Ostatnie `load()` oddało kopię z urządzenia (brak sieci), a nie świeże dane z chmury. */
  stale?: boolean;
  /** `signal` — przerwanie zapytania, na które aplikacja już nie czeka (kolejka offline po przekroczeniu czasu). */
  apply(changes: Change[], signal?: AbortSignal): Promise<void>;
  replaceAll(db: Db): Promise<void>;
  /** Check-in samopoczucia (klient zapisuje tylko to w swoim profilu). */
  saveCheckin(clientId: string, checkin: Checkin): Promise<void>;
  /** Odhaczone zadania dzienne podopiecznego w danym dniu. */
  saveHabitDay(clientId: string, date: string, done: string[]): Promise<void>;
  /** Notatka od podopiecznego do trenera. */
  addClientNote(clientId: string, note: ClientNote): Promise<void>;
  /** Pomiar wpisany przez podopiecznego. */
  addMeasurement(clientId: string, m: Measurement): Promise<void>;
  /** Ankieta podopiecznego (zapis całości). */
  saveIntake(clientId: string, intake: Intake): Promise<void>;
  /**
   * Wpis podopiecznego w jego profilu: raport tygodniowy (po `id`), zdjęcie sylwetki (po `id`)
   * albo dzienny zapis makro / kroków (po `date`). Zastępuje wpis o tym samym kluczu.
   */
  saveClientEntry(clientId: string, kind: ClientEntryKind, entry: WeeklyReport | ProgressPhoto | DayLog | import('../domain').ConsentEntry | import('../domain').Absence | import('../domain').ExNote | import('../lib/dayExtra').DayExtra | import('../lib/uiPrefs').UiPref | import('../lib/athletePrefs').AthletePref): Promise<void>;
  /** Poprawka wiadomości, tematy na trening, plan na gorszy dzień (funkcje edit_message, talk_save, save_bad_day, sekcja 72). */
  chatOp?(clientId: string, op: import('../lib/chatOps').ChatOp): Promise<void>;
  /** Znaczniki dnia „Co było inaczej” (osobna tabela, sekcja 74; trener nie ma do niej dostępu) — data/dayTags.ts. */
  saveDayTags(clientId: string, entry: import('../lib/dayTags').DayTags): Promise<void>;
  /** Czyja kolejka zapisów offline na tym urządzeniu (konto); brak = „local”. */
  outboxScope?(): Promise<string>;
  /** Podopieczny potwierdza albo odwołuje wizytę (funkcja client_respond_appointment, sekcja 23). Zwraca zapisaną wizytę. */
  respondAppointment?(id: string, kind: 'confirm' | 'cancel', reason?: string): Promise<Appointment | null>;
  /** Przeniesienie treningu z planu na inny dzień (funkcja move_plan_workout, sekcja 32 — także dla podopiecznego). */
  movePlanWorkout?(planId: string, workoutId: string, date: string, from?: string): Promise<void>;
  /** „Nie dam rady”: odpuszczenie jednostki planu albo cofnięcie (funkcja skip_plan_workout, sekcja 40). */
  skipPlanWorkout?(planId: string, workoutId: string, reason: string | undefined, undo: boolean): Promise<void>;
  /** Podopieczny: znacznik „trenuje teraz u siebie” (null = koniec). Sekcja 27 w hardening.sql. */
  setAthleteLive?(clientId: string, mark: { name: string; workoutId?: string } | null): Promise<void>;
  /** Lekki odczyt znaczników treningu w toku (trener / podopieczny) — bez pobierania całej bazy. */
  pollLive?(): Promise<{ id: string; liveBy?: import('../domain').LiveMark; athleteLive?: import('../domain').LiveMark }[]>;
  /** Profil trenera (jeden rekord, odczyt także dla podopiecznych) — data/trainerProfile.ts, sekcja 29 w hardening.sql. */
  loadTrainerProfile?(): Promise<import('./trainerProfile').TrainerProfile>;
  saveTrainerProfile?(p: import('./trainerProfile').TrainerProfile): Promise<void>;
  /**
   * Zainteresowani (zgłoszenia ze strony i wpisy trenera) — osobna tabela leads (sekcja 43 w hardening.sql),
   * poza `Db`. Tylko trener; null = lista niedostępna (np. tabela jeszcze nie założona).
   */
  loadLeads?(): Promise<import('../lib/leads').Lead[] | null>;
  saveLead?(lead: import('../lib/leads').Lead): Promise<void>;
  deleteLead?(id: string): Promise<void>;
  /**
   * Podopieczny zapisuje albo wypisuje SIEBIE z zajęć grupowych (funkcja client_class_signup, sekcja 62).
   * `ref` wskazuje termin: zapisane zajęcia po `id` albo termin stałej grupy (`groupId`, `date`, `time`).
   * Zwraca zajęcia po zmianie (u podopiecznego w wersji okrojonej).
   */
  classSignup?(clientId: string, ref: import('../lib/groups').ClassRef, on: boolean): Promise<GroupClass>;
  /** Podopieczny otworzył ogłoszenie grupy (i ewentualnie odpisał) — funkcja client_group_ann_seen, sekcja 62. */
  markAnn?(clientId: string, groupId: string, annId: string, reply?: string): Promise<void>;
  /** Osoby, które polecił podopieczny: imię i stan (funkcja client_referrals, sekcja 65). */
  myReferrals?(clientId: string): Promise<import('../lib/referral').ReferredPerson[]>;
}

export type ClientEntryKind = 'weeklyReports' | 'progressPhotos' | 'dayLog' | 'consents' | 'absences' | 'exNotes' | 'dayExtra' | 'uiPrefs' | 'prefs';

/** Wstawia albo podmienia wpis (raport / zdjęcie po id, dzień po dacie); najwyżej `max` ostatnich. */
export function withEntry<T extends { id?: string; date?: string }>(list: T[] | undefined, entry: T, max = 400): T[] {
  const key = (x: T) => x.id ?? x.date;
  return [...(list ?? []).filter((x) => key(x) !== key(entry)), entry].slice(-max);
}
