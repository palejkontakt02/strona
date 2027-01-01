import { activeLimits } from './healthLimits';
import type { Client, Group, GroupClass, GroupPlan, ISODate, SessionExercise, SetLog, TrainerNotes, TrainingSession } from '../domain';
import { DEFAULT_SHARED, ZERO_CLOCK, clockPos, normCircuit, sharedAt, sharedNow, stationAt, toggleClock, type Clock, type SharedCfg, type SharedState } from './classTimer';
import { daysBetween } from './dates';
import { fmtLoad, memberCell, setLoad } from './groupPlan';
import { firstName, roster } from './groups';
import { lastExerciseLog } from './lastResult';
import { formatFromLive, type ClassFormat } from './repeatClass';

/*
 * Prowadzenie zajęć grupowych na żywo (makiety 27, 81–94): obecność przed startem, lista z odhaczaniem serii,
 * stacje z rotacją, ciężary osób, wersje ćwiczenia dla jednej osoby, pary i drużyny, wyniki grupy, spóźnieni
 * i wychodzący, uwagi zdrowotne, podsumowanie. Stan zajęć (`LiveState`) żyje na urządzeniu trenera; do bazy
 * trafia obecność (model grup), treningi osób (zwykłe TrainingSession) i podsumowanie zajęć (`GroupClass.summary`).
 * Ekran sali i telefony uczestników dostają tylko wycinki z `publicView` i `memberViews`.
 * Czyste funkcje (testy: groupLive.test.ts).
 */

export type AttMark = 'in' | 'late' | 'out';

export interface LiveGuest {
  phone?: string;
  health?: string;
  consent: boolean;
}

export interface LivePerson {
  id: string;
  name: string;
  guest?: LiveGuest;
  mark: AttMark;
  /** Dołączył po starcie: kiedy i od której rundy liczą się serie. */
  joinedAt?: number;
  fromRound?: number;
  /** Dołączył w trybie listy: `fromRound` to numer serii tylko w tym ćwiczeniu (następne robi od pierwszej serii). */
  fromEx?: string;
  /** Wyszedł wcześniej. */
  leftAt?: number;
  leftWhy?: string;
  leftRound?: number;
}

export interface LiveEx {
  id: string;
  name: string;
  sets: number;
  reps: string;
  timed?: boolean;
  noLoad?: boolean;
  rest?: string;
}

export type VariantKind = 'easier' | 'harder' | 'swap';

export interface LiveVariant {
  kind: VariantKind;
  name: string;
  load?: string;
  /** Tylko ta runda (brak: do końca zajęć). */
  round?: number;
  why?: string;
  at: number;
}

export interface LiveLog {
  /** Runda / numer serii (od 1). */
  r: number;
  name: string;
  load: string;
  reps: string;
  at: number;
  by: 'trainer' | 'self' | 'auto';
}

export interface LiveCell {
  load: string;
  /** Wyjątek z planu grupy: pomija albo robi zamiennik. */
  skip?: boolean;
  swap?: { name: string; note?: string };
  v?: LiveVariant;
  log: LiveLog[];
}

export type ResultKind = 'time' | 'amrap' | 'reps';

export interface ResultRow {
  sec?: number;
  rounds?: number;
  reps?: number;
}

export interface LiveResult {
  id: string;
  kind: ResultKind;
  title: string;
  startedAt?: number;
  rows: Record<string, ResultRow>;
}

export interface LiveTeams {
  kind: 'pairs' | 'teams';
  n: number;
  by: 'level' | 'random';
  groups: string[][];
  ok?: boolean;
  /** Pokazane na ekranie sali. */
  show?: boolean;
}

export type LiveTab = 'list' | 'stations' | 'timer' | 'results' | 'board';

export interface LiveState {
  v: 1;
  classId: string;
  groupId?: string;
  name: string;
  date: ISODate;
  time: string;
  duration: number;
  locationId?: string;
  workoutId?: string;
  workoutName?: string;
  phase: 'checkin' | 'health' | 'live' | 'done';
  startedAt?: number;
  endedAt?: number;
  people: LivePerson[];
  ex: LiveEx[];
  cells: Record<string, Record<string, LiveCell>>;
  tab: LiveTab;
  /** Co grupa teraz robi, gdy trener zagląda do „Wyników” albo „Tablicy”: ostatnio używany tryb. */
  run?: 'list' | 'timer';
  exIdx: number;
  setNo: number;
  /** Ćwiczenia z zatwierdzonymi ciężarami (84). */
  confirmed: string[];
  rest?: { end: number; total: number };
  /** Stacje obwodu (id ćwiczeń) i stacja startowa każdej osoby. */
  stations: string[];
  start: Record<string, number>;
  timer: SharedCfg;
  clock: Clock;
  /** Ile odcinków pracy obwodu już zapisano osobom. */
  logged: number;
  /** Rundy zapisane przed tym przejściem obwodu (obwód puszczony drugi raz liczy serie dalej, a nie od nowa). */
  base?: number;
  results: LiveResult[];
  teams?: LiveTeams;
  pain: Record<string, { at: number; note: string }>;
  /** Uczestnicy odhaczają sami (87): tylko po włączeniu przez trenera. */
  self: boolean;
  /** Uczestnicy widzą stoper i swoją stację w aplikacji (90). */
  share: boolean;
  screen?: { code: string; timer: boolean; stations: boolean; table: boolean };
  helpAck: Record<string, string>;
  /** Serie cofnięte przez trenera („osoba|ćwiczenie|runda”): odhaczenie z telefonu ich nie przywraca. */
  undone?: string[];
  opts: { countdown: boolean; sound: boolean };
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const num = (s: string | number | undefined) => {
  const n = typeof s === 'number' ? s : Number(String(s ?? '').replace(',', '.').match(/-?\d+(?:\.\d+)?/)?.[0]);
  return Number.isFinite(n) ? n : null;
};
export const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s)) % 60).padStart(2, '0')}`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} i ${xs[xs.length - 1]}`);
const pl = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);

/* ---------- start: obecność (81) ---------- */

function exFromPlan(plan: GroupPlan | undefined, workoutId: string | undefined): { ex: LiveEx[]; workoutId?: string; workoutName?: string } {
  const w = plan?.workouts.find((x) => x.id === workoutId) ?? plan?.workouts[0];
  if (!w) return { ex: [] };
  return { workoutId: w.id, workoutName: w.name, ex: w.exercises.map((e) => ({ id: e.id, name: e.name, sets: Math.min(20, Math.max(1, Math.round(num(e.sets) ?? 1))), reps: e.reps, ...(e.timed ? { timed: true } : {}), ...(e.noLoad ? { noLoad: true } : {}), ...(e.rest ? { rest: e.rest } : {}) })) };
}

function cellsFor(plan: GroupPlan | undefined, workoutId: string | undefined, ids: string[]): LiveState['cells'] {
  const w = plan?.workouts.find((x) => x.id === workoutId);
  const out: LiveState['cells'] = {};
  for (const id of ids) {
    out[id] = {};
    for (const e of w?.exercises ?? []) {
      const c = memberCell(plan!, e, id);
      out[id][e.id] = { load: c.load, ...(c.skip ? { skip: true } : {}), ...(c.exception?.swapName ? { swap: { name: c.exception.swapName, ...(c.exception.note ? { note: c.exception.note } : {}) } } : {}), log: [] };
    }
  }
  return out;
}

/** Która jednostka planu wypada na te zajęcia: wskazana w zajęciach albo kolejna po ostatnio prowadzonej. */
export function defaultWorkoutId(group: Group | undefined, cls: GroupClass, classes: GroupClass[]): string | undefined {
  const ws = group?.plan?.workouts ?? [];
  if (!ws.length) return undefined;
  if (cls.workoutId && ws.some((w) => w.id === cls.workoutId)) return cls.workoutId;
  const prev = classes
    .filter((c) => c.groupId === group!.id && c.workoutId && (c.date < cls.date || (c.date === cls.date && c.time < cls.time)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time))[0];
  const i = prev ? ws.findIndex((w) => w.id === prev.workoutId) : -1;
  return ws[(i + 1) % ws.length].id;
}

/** Nowy stan zajęć: lista z modelu grup, ćwiczenia i ciężary z planu grupy. */
export function initLive(cls: GroupClass, group: Group | undefined, clients: Pick<Client, 'id' | 'name'>[], workoutId?: string): LiveState {
  const ids = roster(cls, group).in;
  // zajęcia powtórzone z wcześniejszych: stacje, rundy i przerwa z zapisanego układu
  const f = cls.format;
  const p = f ? { ex: f.stations.map((e) => ({ ...e })), workoutId: undefined, workoutName: undefined } : exFromPlan(group?.plan, workoutId);
  const people = ids.map((id): LivePerson | null => {
    const c = clients.find((x) => x.id === id);
    return c ? { id, name: c.name, mark: cls.attendance ? (cls.attendance[id] ? 'in' : 'out') : 'in' } : null;
  }).filter((x): x is LivePerson => !!x);
  return {
    v: 1,
    classId: cls.id,
    ...(cls.groupId ? { groupId: cls.groupId } : {}),
    name: cls.name,
    date: cls.date,
    time: cls.time,
    duration: cls.duration ?? 60,
    ...(cls.locationId ?? group?.locationId ? { locationId: cls.locationId ?? group?.locationId } : {}),
    ...(p.workoutId ? { workoutId: p.workoutId, workoutName: p.workoutName } : {}),
    phase: 'checkin',
    people,
    ex: p.ex,
    cells: f ? Object.fromEntries(people.map((x) => [x.id, Object.fromEntries(p.ex.map((e) => [e.id, { load: '', log: [] } as LiveCell]))])) : cellsFor(group?.plan, p.workoutId, people.map((x) => x.id)),
    tab: f?.mode === 'circuit' ? 'stations' : 'list',
    exIdx: 0,
    setNo: 1,
    confirmed: [],
    stations: p.ex.map((e) => e.id),
    start: {},
    timer: { ...DEFAULT_SHARED, circuit: { ...DEFAULT_SHARED.circuit, ...(f?.mode === 'circuit' ? { work: f.work ?? DEFAULT_SHARED.circuit.work, rest: f.rest, rounds: f.rounds } : {}), stations: Math.max(1, p.ex.length) } },
    clock: ZERO_CLOCK,
    logged: 0,
    results: [],
    pain: {},
    self: false,
    share: true,
    helpAck: {},
    opts: { countdown: true, sound: true },
  };
}

/** Powrót na ekran obecności: świeża lista i plan (`fresh`), a z poprzedniego razu znaczniki obecności i goście. */
export function refreshCheckin(fresh: LiveState, saved: LiveState | null): LiveState {
  if (!saved) return fresh;
  const guests = saved.people.filter((p) => p.guest);
  return {
    ...fresh,
    people: [...fresh.people.map((p) => ({ ...p, mark: saved.people.find((x) => x.id === p.id)?.mark ?? p.mark })), ...guests],
    cells: { ...fresh.cells, ...Object.fromEntries(guests.map((p) => [p.id, Object.fromEntries(fresh.ex.map((e) => [e.id, { load: '', log: [] } as LiveCell]))])) },
    opts: saved.opts,
    share: saved.share,
  };
}

/** Zmiana jednostki planu przed startem (ćwiczenia i ciężary od nowa). */
export function setWorkout(s: LiveState, group: Group | undefined, workoutId: string): LiveState {
  const p = exFromPlan(group?.plan, workoutId);
  const cells = cellsFor(group?.plan, p.workoutId, s.people.map((x) => x.id));
  return { ...s, workoutId: p.workoutId, workoutName: p.workoutName, ex: p.ex, cells, stations: p.ex.map((e) => e.id), confirmed: [], exIdx: 0, setNo: 1, timer: { ...s.timer, circuit: { ...s.timer.circuit, stations: Math.max(1, p.ex.length) } } };
}

/** Zmiana zakładki: „Wyniki” i „Tablica” nie zmieniają tego, co robi grupa (lista albo stoper). */
export const setTab = (s: LiveState, tab: LiveTab): LiveState => {
  const from = s.tab === 'list' ? 'list' : s.tab === 'stations' || s.tab === 'timer' ? 'timer' : s.run;
  return { ...s, tab, ...(from ? { run: from } : {}) };
};
/** Grupa idzie listą (seria po serii), a nie stoperem. */
export const inList = (s: LiveState) => s.tab === 'list' || ((s.tab === 'results' || s.tab === 'board') && s.run === 'list');
/** Obwód ze stacjami jest tym, co grupa teraz robi. */
const inCircuit = (s: LiveState) => !inList(s) && s.timer.mode === 'circuit' && s.stations.length > 0;
/** Numer rundy obwodu w zapisie serii (z rundami z poprzednich przejść obwodu). */
export const absRound = (s: LiveState, round: number) => round + (s.base ?? 0);
/** Osoba dołączyła później: ta runda (albo seria tego ćwiczenia na liście) jeszcze jej nie dotyczy. */
export const waitsFor = (p: LivePerson, round: number, listEx?: string) => (p.fromRound ?? 1) > round && (listEx ? p.fromEx === listEx : !p.fromEx);

/** Najwyższa runda zapisana już komukolwiek na stacjach obwodu. */
const maxRound = (s: LiveState) => Math.max(0, ...Object.values(s.cells).flatMap((c) => s.stations.flatMap((id) => (c[id]?.log ?? []).map((l) => l.r))));

/** Start, pauza, wznowienie. Obwód puszczony od początku (także drugi raz) dopisuje serie po już zapisanych. */
export function toggleTimer(s: LiveState, now: number): LiveState {
  const x = autoLog(s, now);
  const pos = clockPos(x.clock, now);
  const fresh = pos === 0 || sharedNow(x.timer, x.clock, now).done;
  const clock = toggleClock(x.timer, x.clock, now);
  return x.timer.mode === 'circuit' && fresh && clock.on ? { ...x, clock, logged: 0, base: maxRound(x) } : { ...x, clock };
}

/** Stoper w innym trybie, od zera. Serie z dotychczasowego obwodu zostają. */
export function resetTimer(s: LiveState, mode: SharedCfg['mode'], now: number): LiveState {
  const x = autoLog(s, now);
  return { ...x, timer: { ...x.timer, mode, circuit: { ...x.timer.circuit, stations: Math.max(1, x.stations.length) } }, clock: ZERO_CLOCK, logged: 0, base: maxRound(x) };
}

/** Ćwiczenie dopisane w trakcie (grupa bez planu albo dodatek). Gdy obwód już chodzi, nowe ćwiczenie jest tylko na liście. */
export function addEx(s0: LiveState, e: Omit<LiveEx, 'id'>, id: string, now = Date.now()): LiveState {
  const circuitOn = s0.phase === 'live' && s0.timer.mode === 'circuit' && (s0.clock.on || s0.clock.pos > 0);
  const over = circuitOn && sharedNow(s0.timer, s0.clock, now).done;
  const s = over ? resetTimer(s0, 'circuit', now) : s0;
  const ex: LiveEx = { ...e, id, name: e.name.trim().slice(0, 80), sets: Math.min(20, Math.max(1, Math.round(e.sets) || 1)) };
  if (!ex.name) return s;
  const cells = Object.fromEntries(Object.entries(s.cells).map(([pid, c]) => [pid, { ...c, [id]: { load: '', log: [] } }]));
  if (circuitOn && !over) return { ...s, ex: [...s.ex, ex], cells };
  const stations = [...s.stations, id];
  // przed startem stopera osoby rozstawiają się od nowa po wszystkich stacjach; w trakcie nikt nie zmienia miejsca
  const fresh = s.phase === 'live' && !s.clock.on && s.clock.pos === 0;
  const start = fresh ? Object.fromEntries(s.people.filter((p) => p.mark === 'in' && !p.leftAt).map((p, i) => [p.id, i % stations.length])) : s.start;
  return { ...s, ex: [...s.ex, ex], cells, stations, start, timer: { ...s.timer, circuit: { ...s.timer.circuit, stations: stations.length } } };
}

export const setMark = (s: LiveState, id: string, mark: AttMark): LiveState => ({ ...s, people: s.people.map((p) => (p.id === id ? { ...p, mark } : p)) });
export const allIn = (s: LiveState): LiveState => ({ ...s, people: s.people.map((p) => ({ ...p, mark: 'in' as const })) });

export const markCounts = (s: LiveState) => ({ in: s.people.filter((p) => p.mark === 'in').length, late: s.people.filter((p) => p.mark === 'late').length, out: s.people.filter((p) => p.mark === 'out').length });

/** „6 jest · 1 się spóźni · 1 nie ma”. */
export function markLine(s: LiveState): string {
  const n = markCounts(s);
  return [`${n.in} jest`, n.late ? `${n.late} się spóźni` : '', n.out ? `${n.out} nie ma` : ''].filter(Boolean).join(' · ');
}

/** Na sali teraz: obecni, którzy nie wyszli. */
export const active = (s: LiveState) => s.people.filter((p) => p.mark === 'in' && !p.leftAt);
/** Byli na zajęciach choć przez chwilę (do listy obecności i podsumowania). */
export const attended = (s: LiveState) => s.people.filter((p) => p.mark === 'in');
export const person = (s: LiveState, id: string) => s.people.find((p) => p.id === id);

/* ---------- gość bez konta (94) ---------- */

/** Od której serii / rundy liczy się osoba, która właśnie dołącza (`round` tak, jak widać na ekranie). */
const joinPoint = (s: LiveState, round: number): Pick<LivePerson, 'fromRound' | 'fromEx'> => {
  const r = Math.max(1, round);
  const ex = s.ex[s.exIdx]?.id;
  if (inList(s)) return { fromRound: r, fromEx: ex };
  return { fromRound: absRound(s, r), fromEx: undefined };
};

export const GUEST_HEALTH = ['brak', 'bark', 'plecy', 'kolano'] as const;
export const isGuestId = (id: string) => id.startsWith('guest-');

export function addGuest(s: LiveState, g: { name: string; phone?: string; health?: string; consent: boolean }, id: string, now: number, round = 1, station?: number): LiveState {
  const name = g.name.trim().slice(0, 60);
  if (!name || !g.consent) return s;
  const health = g.health?.trim().slice(0, 120);
  const phone = g.phone?.trim().slice(0, 40);
  const p: LivePerson = { id, name, mark: 'in', guest: { consent: true, ...(phone ? { phone } : {}), ...(health && health !== 'brak' ? { health } : {}) }, ...(s.phase === 'live' ? { joinedAt: now, ...joinPoint(s, round) } : {}) };
  const cells = { ...s.cells, [id]: Object.fromEntries(s.ex.map((e) => [e.id, { load: '', log: [] } as LiveCell])) };
  const next: LiveState = { ...s, people: [...s.people, p], cells };
  return s.phase === 'live' ? { ...next, start: { ...next.start, [id]: station ?? freeStation(next, shiftNow(next, now)) } } : next;
}

/* ---------- start zajęć ---------- */

/** Start: stoper jeszcze stoi, osoby rozstawione po stacjach po kolei. */
export function startLive(s: LiveState, now: number): LiveState {
  const act = active(s);
  const n = Math.max(1, s.stations.length);
  return { ...s, phase: 'live', startedAt: s.startedAt ?? now, start: Object.fromEntries(act.map((p, i) => [p.id, i % n])), timer: { ...s.timer, circuit: { ...s.timer.circuit, stations: n } }, tab: s.ex.length ? s.tab : 'timer' };
}

/* ---------- co robi osoba w danej rundzie (84, 85) ---------- */

export interface Effective {
  name: string;
  load: string;
  reps: string;
  /** Inna wersja niż u reszty grupy. */
  variant?: VariantKind | 'plan';
  skip: boolean;
  why?: string;
}

export function effective(s: LiveState, pid: string, exId: string, round?: number): Effective {
  const e = s.ex.find((x) => x.id === exId);
  const c = s.cells[pid]?.[exId];
  if (!e) return { name: '', load: '', reps: '', skip: true };
  const v = c?.v && (c.v.round == null || round == null || c.v.round === round) ? c.v : undefined;
  if (v) return { name: v.name, load: v.kind === 'swap' ? (v.load ?? '') : v.load || c?.load || '', reps: e.reps, variant: v.kind, skip: false, ...(v.why ? { why: v.why } : {}) };
  if (c?.skip) return { name: e.name, load: '', reps: e.reps, skip: true };
  if (c?.swap) return { name: c.swap.name, load: c.load, reps: e.reps, variant: 'plan', skip: false, ...(c.swap.note ? { why: c.swap.note } : {}) };
  return { name: e.name, load: e.noLoad ? '' : (c?.load ?? ''), reps: e.reps, skip: false };
}

/** „28 kg × 10”, „× 12”, „40 s”. */
export function doseText(e: Pick<LiveEx, 'timed'> | undefined, eff: Pick<Effective, 'load' | 'reps'>): string {
  const reps = e?.timed && /^\d+$/.test(eff.reps.trim()) ? `${eff.reps.trim()} s` : eff.reps;
  if (e?.timed) return eff.load ? `${fmtLoad(eff.load)} · ${reps}` : reps;
  return eff.load ? `${fmtLoad(eff.load)} × ${reps}` : `× ${reps}`;
}

const mapCell = (s: LiveState, pid: string, exId: string, f: (c: LiveCell) => LiveCell): LiveState => {
  const cur = s.cells[pid]?.[exId] ?? { load: '', log: [] };
  return { ...s, cells: { ...s.cells, [pid]: { ...s.cells[pid], [exId]: f(cur) } } };
};

export const isDone = (s: LiveState, pid: string, exId: string, round: number) => !!s.cells[pid]?.[exId]?.log.some((l) => l.r === round);

/** Odhaczenie serii (albo cofnięcie): zapisuje się to, co osoba faktycznie robiła w tej rundzie. */
export function setDone(s: LiveState, pid: string, exId: string, round: number, on: boolean, now: number, by: LiveLog['by'] = 'trainer'): LiveState {
  const eff = effective(s, pid, exId, round);
  if (eff.skip && on) return s;
  // trener cofnął serię: odhaczenie z telefonu tej samej serii nie wraca przy następnym odczycie
  const key = `${pid}|${exId}|${round}`;
  const undone = by === 'trainer' ? (on ? (s.undone ?? []).filter((k) => k !== key) : [...new Set([...(s.undone ?? []), key])]) : s.undone;
  return mapCell(undone && undone !== s.undone ? { ...s, undone } : s, pid, exId, (c) => {
    const rest = c.log.filter((l) => l.r !== round);
    if (!on) return { ...c, log: rest };
    if (rest.length !== c.log.length) return c;
    return { ...c, log: [...rest, { r: round, name: eff.name, load: eff.load, reps: eff.reps, at: now, by }].sort((a, b) => a.r - b.r) };
  });
}

/** Osoby, które w tej serii (tryb listy) mają to ćwiczenie do zrobienia (bez pomijających i tych, którzy dołączyli później). */
export const dueFor = (s: LiveState, exId: string, round: number) => active(s).filter((p) => !effective(s, p.id, exId, round).skip && !waitsFor(p, round, exId));

/** „Wszyscy zrobili”. */
export function allDone(s: LiveState, exId: string, round: number, now: number): LiveState {
  return dueFor(s, exId, round).reduce((acc, p) => setDone(acc, p.id, exId, round, true, now), s);
}

export function parseRest(r?: string): number {
  if (!r) return 0;
  const m = r.trim().match(/^(\d+):(\d{1,2})$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = num(r);
  return n == null ? 0 : /min/.test(r) ? n * 60 : n;
}

/** „Dalej” w trybie listy: następna seria (ze wspólną przerwą) albo następne ćwiczenie. */
export function nextStep(s: LiveState, now: number): LiveState {
  const e = s.ex[s.exIdx];
  if (!e) return s;
  if (s.setNo < e.sets) {
    const sec = parseRest(e.rest);
    return { ...s, setNo: s.setNo + 1, rest: sec > 0 ? { end: now + sec * 1000, total: sec } : undefined };
  }
  if (s.exIdx < s.ex.length - 1) return { ...s, exIdx: s.exIdx + 1, setNo: 1, rest: undefined };
  return { ...s, rest: undefined };
}

/** Przejście do innego ćwiczenia: seria ustawia się na pierwszą, której grupa jeszcze nie zrobiła. */
export function goEx(s: LiveState, idx: number): LiveState {
  const e = s.ex[idx];
  if (!e || idx === s.exIdx) return s;
  const due = dueFor(s, e.id, 1);
  const least = due.length ? Math.min(...due.map((p) => s.cells[p.id]?.[e.id]?.log.length ?? 0)) : 0;
  return { ...s, exIdx: idx, setNo: Math.min(e.sets, least + 1), rest: undefined };
}

export const addRest = (s: LiveState, sec: number): LiveState => (s.rest ? { ...s, rest: { end: s.rest.end + sec * 1000, total: s.rest.total + sec } } : s);
export const skipRest = (s: LiveState): LiveState => ({ ...s, rest: undefined });

/** Co będzie potem w trybie listy: następna seria albo następne ćwiczenie. */
export function upNext(s: LiveState): { label: string; text: string } | null {
  const e = s.ex[s.exIdx];
  if (!e) return null;
  if (s.setNo < e.sets) return { label: 'zaraz, wszyscy', text: `${e.name}: seria ${s.setNo + 1} z ${e.sets}` };
  const n = s.ex[s.exIdx + 1];
  return n ? { label: 'potem, wszyscy', text: `${n.name} ${n.sets} × ${n.timed && /^\d+$/.test(n.reps) ? `${n.reps} s` : n.reps}` } : { label: 'to ostatnie ćwiczenie', text: 'Potem „Zakończ” i podsumowanie' };
}

/* ---------- ciężary z historii (84) ---------- */

export interface LoadHint {
  /** Podpowiedziany ciężar na dziś (tekst jak w planie). */
  load: string;
  /** Różnica względem ostatniego razu (kg). */
  delta: number;
  /** „pełne serie”, „po przerwie”, „bez zmian”, „pierwszy raz”. */
  why: string;
  /** „26 × 10, 10, 10” albo „pierwszy raz”. */
  last: string;
  /** Krótko do telefonu: „ostatnio 26 × 10”. */
  lastShort: string;
}

const stepFor = (load: number) => (load >= 40 ? 2.5 : load >= 10 ? 2 : 1);
const roundTo = (v: number, step: number) => Math.round(v / step) * step;
const str = (n: number) => String(Math.round(n * 100) / 100);

/** Podpowiedź ciężaru: pełne serie ostatnio → więcej, dłuższa przerwa → mniej, uwaga zdrowotna → bez podnoszenia. */
export function loadHint(o: { planLoad: string; last: SetLog[]; reps: string; breakDays?: number | null; flagged?: boolean }): LoadHint {
  const target = num(o.reps);
  const sets = o.last.filter((l) => l.load != null || l.reps != null);
  const lastLoad = sets.reduce<number | null>((m, l) => (l.load != null && (m == null || l.load > m) ? l.load : m), null);
  const planN = num(o.planLoad);
  if (!sets.length || lastLoad == null) return { load: o.planLoad, delta: 0, why: o.planLoad ? `na start ${fmtLoad(o.planLoad)}` : 'ustal na start', last: 'pierwszy raz', lastShort: 'pierwszy raz' };
  const repsTxt = sets.map((l) => l.reps ?? '?');
  const last = `${fmtLoad(str(lastLoad))} × ${repsTxt.join(', ')}`;
  const lastShort = `ostatnio ${str(lastLoad).replace('.', ',')} × ${Math.min(...sets.map((l) => l.reps ?? 0))}`;
  if ((o.breakDays ?? 0) >= 21) {
    const step = stepFor(lastLoad);
    const v = Math.max(0, Math.min(lastLoad - step, roundTo(lastLoad * 0.9, step)));
    return { load: str(v), delta: v - lastLoad, why: 'po przerwie', last, lastShort };
  }
  const full = target != null && sets.every((l) => (l.reps ?? 0) >= target);
  if (full && !o.flagged && (planN == null || lastLoad >= planN)) {
    const v = lastLoad + stepFor(lastLoad);
    return { load: str(v), delta: v - lastLoad, why: 'pełne serie', last, lastShort };
  }
  const keep = planN != null && planN > lastLoad && full && !o.flagged ? planN : lastLoad;
  return { load: str(keep), delta: keep - lastLoad, why: o.flagged ? 'bez zmian, uwaga zdrowotna' : keep !== lastLoad ? 'z planu grupy' : 'bez zmian', last, lastShort };
}

/** Podpowiedzi dla wszystkich na dane ćwiczenie (liczone z nazwy, którą osoba faktycznie robi). */
export function loadHints(s: LiveState, exId: string, sessions: TrainingSession[], health: Record<string, HealthNote | undefined> = {}): Record<string, LoadHint> {
  const e = s.ex.find((x) => x.id === exId);
  const out: Record<string, LoadHint> = {};
  if (!e) return out;
  for (const p of active(s)) {
    const eff = effective(s, p.id, exId);
    if (eff.skip) continue;
    // bez zapisu z tych samych zajęć (po „Wróć do zajęć”)
    const mine = sessions.filter((x) => x.clientId === p.id && x.date <= s.date && x.id !== sessionId(s.classId, p.id));
    const lastDate = mine.reduce((m, x) => (x.date > m ? x.date : m), '');
    const h = health[p.id];
    out[p.id] = loadHint({ planLoad: eff.load, last: lastExerciseLog(mine, eff.name), reps: e.reps, breakDays: lastDate ? daysBetween(lastDate, s.date) : null, flagged: !!h && h.avoid.some((a) => norm(eff.name).includes(a)) });
  }
  return out;
}

/** „Zatwierdź ciężary”: zapis ciężarów osób na to ćwiczenie. */
export function confirmLoads(s: LiveState, exId: string, loads: Record<string, string>): LiveState {
  let next = s;
  for (const [pid, load] of Object.entries(loads)) next = mapCell(next, pid, exId, (c) => (c.v && c.v.round == null ? { ...c, v: { ...c.v, load: load.trim().replace(',', '.') } } : { ...c, load: load.trim().replace(',', '.') }));
  return { ...next, confirmed: [...new Set([...s.confirmed, exId])] };
}

export const needsLoads = (s: LiveState, exId: string) => {
  const e = s.ex.find((x) => x.id === exId);
  return !!e && !e.noLoad && !s.confirmed.includes(exId) && active(s).some((p) => !effective(s, p.id, exId).skip);
};

/* ---------- łatwiej / trudniej / zamiennik dla jednej osoby (85) ---------- */

export function setVariant(s: LiveState, pid: string, exId: string, v: Omit<LiveVariant, 'at'> | null, now: number): LiveState {
  const name = v?.name.trim().slice(0, 80);
  const next = mapCell(s, pid, exId, (c) => {
    if (!v || !name) {
      const { v: _drop, ...rest } = c;
      return rest;
    }
    return { ...c, v: { kind: v.kind, name, ...(v.load?.trim() ? { load: v.load.trim().replace(',', '.') } : {}), ...(v.round ? { round: v.round } : {}), ...(v.why?.trim() ? { why: v.why.trim().slice(0, 120) } : {}), at: now } };
  });
  if (v?.kind === 'swap' && v.why) return { ...next, pain: { ...next.pain, [pid]: { at: now, note: v.why.trim().slice(0, 120) } } };
  return next;
}

/** „Przywróć plan wszystkim” dla jednego ćwiczenia. */
export const clearVariants = (s: LiveState, exId: string): LiveState => ({ ...s, cells: Object.fromEntries(Object.entries(s.cells).map(([pid, c]) => [pid, c[exId]?.v ? { ...c, [exId]: (({ v: _v, ...rest }) => rest)(c[exId]) } : c])) });

export const variantCount = (s: LiveState, exId: string) => active(s).filter((p) => s.cells[p.id]?.[exId]?.v).length;

/* ---------- stacje (82) ---------- */

export const shiftNow = (s: LiveState, now: number) => (s.timer.mode === 'circuit' ? sharedNow(s.timer, s.clock, now).shift : 0);

export interface StationView {
  n: number;
  exId: string;
  name: string;
  people: { id: string; name: string; eff: Effective; dose: string; guest: boolean }[];
}

/** Kto stoi na której stacji po `shift` zmianach. */
export function stationsAt(s: LiveState, shift: number, round?: number): StationView[] {
  const n = s.stations.length;
  const act = active(s);
  return s.stations.map((exId, i) => {
    const e = s.ex.find((x) => x.id === exId);
    return {
      n: i + 1,
      exId,
      name: e?.name ?? '',
      people: act
        .filter((p) => stationAt(s.start[p.id] ?? 0, shift, n) === i)
        .map((p) => {
          const eff = effective(s, p.id, exId, round);
          return { id: p.id, name: firstName(p.name), eff, dose: eff.skip ? 'pomija' : doseText(e, eff), guest: !!p.guest };
        }),
    };
  });
}

/** Stacja z najmniejszą liczbą osób (od 0), liczona dla bieżącej zmiany; zwraca stację STARTOWĄ do zapisania. */
export function freeStation(s: LiveState, shift: number, want?: number): number {
  const n = Math.max(1, s.stations.length);
  const counts = Array.from({ length: n }, () => 0);
  for (const p of active(s)) if (s.start[p.id] != null) counts[stationAt(s.start[p.id], shift, n)]++;
  const cur = want ?? counts.indexOf(Math.min(...counts));
  return stationAt(cur, -shift, n);
}

/** Stacja (od 0), na której osoba stoi teraz. */
export const stationOf = (s: LiveState, pid: string, shift: number) => stationAt(s.start[pid] ?? 0, shift, Math.max(1, s.stations.length));

/** „Przesuń osobę”: osoba staje teraz na stacji `to` (od 0). */
export const moveTo = (s: LiveState, pid: string, to: number, shift: number): LiveState => ({ ...s, start: { ...s.start, [pid]: stationAt(to, -shift, Math.max(1, s.stations.length)) } });

/** Kolejność stacji = kolejność ćwiczeń w obwodzie. */
export function setStations(s: LiveState, exIds: string[]): LiveState {
  const st = exIds.filter((id) => s.ex.some((e) => e.id === id));
  const n = Math.max(1, st.length);
  return { ...s, stations: st, start: Object.fromEntries(active(s).map((p, i) => [p.id, i % n])), timer: { ...s.timer, circuit: { ...s.timer.circuit, stations: n } } };
}

/**
 * Obwód: po każdej zakończonej pracy każda osoba ma zapisaną serię ze swojej stacji (bez odhaczania).
 * Gdy uczestnicy odhaczają sami (87), nic nie dopisujemy: liczy się to, co zaznaczą oni albo trener na tablicy.
 */
export function autoLog(s: LiveState, now: number): LiveState {
  if (s.timer.mode !== 'circuit' || s.phase !== 'live' || !s.stations.length) return s;
  const c = normCircuit(s.timer.circuit);
  const pos = clockPos(s.clock, now);
  const st = sharedAt(s.timer, pos, s.clock.hold != null && pos >= s.clock.hold - 1e-6);
  // zakończone odcinki pracy: w przerwie i po końcu także bieżący
  const done = st.done ? c.rounds * c.stations : st.kind === 'rest' || st.waiting ? st.shift + (st.waiting ? 1 : 0) : st.shift;
  if (done <= s.logged) return s;
  let next = s;
  if (!s.self) {
    for (let k = s.logged; k < done; k++) {
      const round = absRound(next, Math.floor(k / c.stations) + 1);
      for (const p of active(next)) {
        if (waitsFor(p, round)) continue;
        const exId = next.stations[stationAt(next.start[p.id] ?? 0, k, next.stations.length)];
        if (exId) next = setDone(next, p.id, exId, round, true, now, 'auto');
      }
    }
  }
  return { ...next, logged: done };
}

/* ---------- spóźniony dołącza, ktoś wychodzi (91) ---------- */

export const LEAVE_REASONS = ['musi wyjść', 'ból', 'zmęczenie'] as const;

/** Runda, od której spóźnionemu liczą się serie: bieżąca albo następna. */
export function joinLate(s: LiveState, pid: string, o: { fromRound: number; station?: number }, now: number): LiveState {
  const shift = shiftNow(s, now);
  const next: LiveState = { ...s, people: s.people.map((p) => (p.id === pid ? { ...p, mark: 'in' as const, ...(p.leftAt ? { joinedAt: p.joinedAt } : { joinedAt: now }), ...joinPoint(s, o.fromRound), leftAt: undefined, leftWhy: undefined, leftRound: undefined } : p)) };
  return { ...next, start: { ...next.start, [pid]: freeStation(next, shift, o.station) } };
}

/** Liczba rund zajęć w bieżącym trybie (obwód: rundy obwodu, lista: serie bieżącego ćwiczenia). */
export const roundInfo = (s: LiveState, now: number): { round: number; rounds: number; st?: SharedState } => {
  if (inList(s)) return { round: s.setNo, rounds: s.ex[s.exIdx]?.sets ?? 1 };
  const st = sharedNow(s.timer, s.clock, now);
  return { round: st.round, rounds: st.rounds, st };
};

export const setsOf = (s: LiveState, pid: string) => Object.values(s.cells[pid] ?? {}).reduce((a, c) => a + c.log.length, 0);
export const roundsOf = (s: LiveState, pid: string) => new Set(Object.values(s.cells[pid] ?? {}).flatMap((c) => c.log.map((l) => l.r))).size;

export function leave(s: LiveState, pid: string, why: string | undefined, now: number): LiveState {
  const { round } = roundInfo(s, now);
  const next: LiveState = { ...s, people: s.people.map((p) => (p.id === pid ? { ...p, leftAt: now, leftRound: round, ...(why ? { leftWhy: why } : {}) } : p)) };
  return why === 'ból' ? { ...next, pain: { ...next.pain, [pid]: next.pain[pid] ?? { at: now, note: 'wyjście z bólem' } } } : next;
}

/** „Rundy 2 i 3. Runda 1 nie liczy się jako pominięta.” Tryb listy: serie bieżącego ćwiczenia i wszystkie następne. */
export function joinText(fromRound: number, rounds: number, onList = false): string {
  if (onList) return fromRound <= 1 ? 'To ćwiczenie od pierwszej serii i wszystkie następne.' : `To ćwiczenie od serii ${fromRound} i wszystkie następne w całości. Wcześniejsze serie nie liczą się jako pominięte.`;
  if (fromRound <= 1) return rounds > 1 ? `Wszystkie rundy (${rounds}).` : 'Całe zajęcia od tej chwili.';
  const rs = Array.from({ length: Math.max(0, rounds - fromRound + 1) }, (_, i) => fromRound + i);
  const missed = Array.from({ length: fromRound - 1 }, (_, i) => i + 1);
  return `${rs.length === 1 ? 'Runda' : 'Rundy'} ${list(rs.map(String)) || fromRound}. ${missed.length === 1 ? `Runda ${missed[0]} nie liczy się jako pominięta` : `Rundy ${list(missed.map(String))} nie liczą się jako pominięte`}.`;
}

export interface TimelineRow {
  id: string;
  name: string;
  /** Odcinek obecności jako ułamki czasu zajęć (0–1); null: nieobecny / jeszcze nie przyszedł. */
  from: number | null;
  to: number | null;
  left: boolean;
  text: string;
}

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('pl-PL', { hour: 'numeric', minute: '2-digit' });

/** „Kto był kiedy”: pasek obecności każdej osoby na osi zajęć. */
export function timeline(s: LiveState, now: number): { rows: TimelineRow[]; now: number; t0: number; t1: number } {
  const t0 = s.startedAt ?? now;
  const t1 = Math.max(t0 + s.duration * 60000, s.endedAt ?? now);
  const f = (ms: number) => Math.min(1, Math.max(0, (ms - t0) / (t1 - t0)));
  const end = s.endedAt ?? now;
  const rows = s.people.map((p): TimelineRow => {
    if (p.mark !== 'in') return { id: p.id, name: firstName(p.name), from: null, to: null, left: false, text: p.mark === 'late' ? 'w drodze' : 'nie ma' };
    const from = p.joinedAt ?? t0;
    const to = p.leftAt ?? end;
    const bits = [p.joinedAt ? `od ${hhmm(p.joinedAt)}` : '', p.leftAt ? `do ${hhmm(p.leftAt)}` : '', p.joinedAt && (p.fromRound ?? 1) > 1 ? `od ${p.fromEx ? 'serii' : 'rundy'} ${p.fromRound}` : '', p.leftAt ? `${setsOf(s, p.id)} ${pl(setsOf(s, p.id), 'seria', 'serie', 'serii')}` : ''].filter(Boolean);
    return { id: p.id, name: firstName(p.name), from: f(from), to: f(to), left: !!p.leftAt, text: bits.length ? bits.join(' · ') : 'całe zajęcia' };
  });
  return { rows, now: f(end), t0, t1 };
}

/* ---------- uwagi zdrowotne (92) ---------- */

export interface HealthNote {
  /** Krótko: „plecy, L5”, „kolano prawe”, „po przerwie”. */
  tag: string;
  /** Fragmenty nazw ćwiczeń, których osoba unika (małe litery). */
  avoid: string[];
  limitKg?: number;
  /** Zdanie pod nazwiskiem: „Unika: swing, martwy ciąg”. */
  line?: string;
  /** Tylko przerwa w treningach (bez urazu). */
  breakOnly?: boolean;
}

const split = (s?: string) => (s ?? '').split(/[,;\n]/).map(norm).filter((x) => x.length >= 3);

/** Uwaga zdrowotna jednej osoby: przypięta notatka, aktywne urazy, przeciwwskazania z wywiadu, dłuższa przerwa. */
export function healthNote(c: Pick<Client, 'injuries' | 'injuryLog'> | undefined, notes: Pick<TrainerNotes, 'pinned' | 'health' | 'limits'> | undefined, lastDate: ISODate | undefined, today: ISODate, guestHealth?: string): HealthNote | undefined {
  if (guestHealth) return { tag: guestHealth, avoid: [], line: 'Zgłoszone przy wejściu (gość).' };
  const inj = (c?.injuryLog ?? []).filter((i) => i.status !== 'wyleczony');
  const pin = notes?.pinned;
  const limits = activeLimits(notes);
  const avoid = [...split(pin?.ex), ...split(notes?.health?.contraindications), ...limits.flatMap((l) => l.avoid.map(norm))];
  const injTag = inj.map((i) => [i.name, i.side].filter(Boolean).join(' ')).join(', ');
  const tag = (pin?.title || limits[0]?.text || injTag || c?.injuries || notes?.health?.contraindications || '').trim();
  const gap = lastDate ? daysBetween(lastDate, today) : 0;
  if (!tag && gap < 21) return undefined;
  if (!tag) return { tag: 'po przerwie', avoid: [], breakOnly: true, line: `Pierwsze zajęcia po ${Math.round(gap / 7)} tygodniach. Podpowiedzi ciężarów są o 10% lżejsze.` };
  const bits = [avoid.length ? `Unika: ${avoid.join(', ')}` : '', pin?.limitKg ? `limit ${pin.limitKg} kg` : '', gap >= 21 ? `po ${Math.round(gap / 7)} tyg. przerwy` : ''].filter(Boolean);
  return { tag: tag.slice(0, 40), avoid, ...(pin?.limitKg ? { limitKg: pin.limitKg } : {}), line: bits.join(' · ') || pin?.text?.slice(0, 120) || undefined };
}

export interface HealthRow {
  id: string;
  name: string;
  note: HealthNote;
  /** Co z tego wynika dziś. */
  today: { text: string; tone: 'ok' | 'warn' | 'neutral'; tag: string }[];
}

/** „Na kogo uważać dziś”: osoby z uwagą i to, które dzisiejsze ćwiczenia jej dotyczą. */
export function healthList(s: LiveState, notes: Record<string, HealthNote | undefined>): HealthRow[] {
  return s.people
    .filter((p) => p.mark !== 'out' && notes[p.id])
    .map((p): HealthRow => {
      const note = notes[p.id]!;
      const hits = s.ex.filter((e) => note.avoid.some((a) => norm(e.name).includes(a)));
      const today = note.breakOnly
        ? [{ text: 'Ciężary o 10% lżejsze', tone: 'ok' as const, tag: 'ustawione' }]
        : hits.length
          ? hits.map((e) => {
              const eff = effective(s, p.id, e.id);
              const st = s.stations.indexOf(e.id) + 1;
              const where = st ? `Stacja ${st}` : e.name;
              if (eff.skip) return { text: `${where}: pomija ${e.name.toLowerCase()}`, tone: 'ok' as const, tag: 'pomija' };
              if (eff.variant) return { text: `${where}: ${eff.name.toLowerCase()}`, tone: 'ok' as const, tag: 'zamiennik' };
              return { text: `${where}: ${e.name.toLowerCase()}${note.limitKg ? `, limit ${note.limitKg} kg` : ''}`, tone: 'warn' as const, tag: 'uważaj' };
            })
          : [{ text: note.avoid.length ? 'Dziś nie ma takich ćwiczeń' : 'Miej na oku przez całe zajęcia', tone: 'neutral' as const, tag: note.avoid.length ? 'bez zmian' : 'uwaga' }];
      return { id: p.id, name: p.name, note, today };
    });
}

/** Znaczek przy osobie: `pain` — ból zgłoszony dziś, `card` — uwaga z karty. */
export const flagOf = (s: LiveState, notes: Record<string, HealthNote | undefined>, pid: string): 'pain' | 'card' | null => (s.pain[pid] ? 'pain' : notes[pid] ? 'card' : null);

/** Czy to ćwiczenie jest na liście „unika” tej osoby (znaczek przy ćwiczeniu). */
export const exFlagged = (note: HealthNote | undefined, exName: string) => !!note && note.avoid.some((a) => norm(exName).includes(a));

/* ---------- pary i drużyny (86) ---------- */

const LEVEL_WORDS: [RegExp, number][] = [[/pocz/i, 0.15], [/zaaw/i, 0.9], [/śr|sred/i, 0.5]];

/**
 * Poziom osoby 0–1: poziom i staż z karty oraz ciężary z planu grupy względem najmocniejszej osoby.
 * Gość i osoba bez danych dostają środek skali.
 */
export function levelScores(ids: string[], clients: Pick<Client, 'id' | 'level' | 'experience'>[], plan?: GroupPlan): Record<string, number> {
  const out: Record<string, number> = {};
  const exs = (plan?.workouts ?? []).flatMap((w) => w.exercises).filter((e) => !e.noLoad && e.loads);
  for (const id of ids) {
    const c = clients.find((x) => x.id === id);
    const parts: number[] = [];
    const lv = c?.level ? LEVEL_WORDS.find(([re]) => re.test(c.level!))?.[1] : undefined;
    if (lv != null) parts.push(lv);
    const years = num(c?.experience);
    if (years != null) parts.push(Math.min(1, years / 6));
    const rel = exs
      .map((e) => {
        const mine = num(e.loads?.[id]);
        const max = Math.max(0, ...ids.map((x) => num(e.loads?.[x]) ?? 0));
        return mine != null && max > 0 ? mine / max : null;
      })
      .filter((x): x is number => x != null);
    if (rel.length) parts.push(rel.reduce((a, b) => a + b, 0) / rel.length, rel.reduce((a, b) => a + b, 0) / rel.length);
    out[id] = parts.length ? Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100) / 100 : 0.5;
  }
  return out;
}

/** Słupki poziomu 1–3. */
export const levelBars = (score: number) => (score >= 0.7 ? 3 : score >= 0.4 ? 2 : 1);

/** Pary (ostatnia grupa to trójka przy nieparzystej liczbie) albo `n` drużyn; według poziomu albo losowo. */
export function makeTeams(ids: string[], scores: Record<string, number>, kind: 'pairs' | 'teams', n: number, by: 'level' | 'random', rand: () => number = Math.random): string[][] {
  const order = [...ids];
  if (by === 'random') {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  } else order.sort((a, b) => (scores[b] ?? 0.5) - (scores[a] ?? 0.5));
  if (kind === 'pairs') {
    const out: string[][] = [];
    for (let i = 0; i < order.length; i += 2) out.push(order.slice(i, i + 2));
    if (out.length > 1 && out[out.length - 1].length === 1) out[out.length - 2].push(...out.pop()!);
    return out;
  }
  const k = Math.max(2, Math.min(n, order.length || 2));
  const out: string[][] = Array.from({ length: k }, () => []);
  if (by === 'random') order.forEach((id, i) => out[i % k].push(id));
  else {
    // po kolei od najmocniejszych: osoba trafia do drużyny o najmniejszej sumie (przy remisie: mniej osób)
    const sum = (g: string[]) => g.reduce((a, id) => a + (scores[id] ?? 0.5), 0);
    for (const id of order) out.sort((a, b) => sum(a) - sum(b) || a.length - b.length)[0].push(id);
    out.sort((a, b) => b.length - a.length || sum(b) - sum(a));
  }
  return out;
}

/** Przeniesienie osoby do innej pary / drużyny (puste grupy znikają). */
export function moveInTeams(groups: string[][], pid: string, to: number): string[][] {
  if (to < 0 || to >= groups.length || groups[to].includes(pid)) return groups;
  return groups.map((g, i) => (i === to ? [...g.filter((x) => x !== pid), pid] : g.filter((x) => x !== pid))).filter((g) => g.length);
}

/** Zamiana miejscami dwóch osób z różnych grup. */
export function swapInTeams(groups: string[][], a: string, b: string): string[][] {
  if (a === b) return groups;
  return groups.map((g) => g.map((x) => (x === a ? b : x === b ? a : x)));
}

/** Udział sił każdej drużyny w % (suma 100). */
export function balance(groups: string[][], scores: Record<string, number>): number[] {
  const sums = groups.map((g) => g.reduce((a, id) => a + (scores[id] ?? 0.5), 0));
  const all = sums.reduce((a, b) => a + b, 0);
  if (!all) return groups.map(() => Math.round(100 / Math.max(1, groups.length)));
  const pct = sums.map((x) => Math.round((x / all) * 100));
  pct[0] += 100 - pct.reduce((a, b) => a + b, 0);
  return pct;
}

/** „Para 1 · poziom zbliżony”, „Trójka · spokojniejsze tempo”, „Drużyna A”. */
export function teamTitle(kind: 'pairs' | 'teams', g: string[], i: number, scores: Record<string, number>): { title: string; hint: string } {
  if (kind === 'teams') return { title: `Drużyna ${String.fromCharCode(65 + i)}`, hint: `${g.length} ${pl(g.length, 'osoba', 'osoby', 'osób')}` };
  const v = g.map((id) => scores[id] ?? 0.5);
  const spread = Math.max(...v) - Math.min(...v);
  const avg = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
  const what = g.length === 3 ? 'Trójka' : g.length === 1 ? 'Solo' : `Para ${i + 1}`;
  return { title: what, hint: spread <= 0.2 ? (avg < 0.4 ? 'spokojniejsze tempo' : 'poziom zbliżony') : 'różny poziom' };
}

/* ---------- wyniki grupy (89) ---------- */

export const RESULT_KINDS: [ResultKind, string][] = [['time', 'Na czas'], ['amrap', 'AMRAP'], ['reps', 'Powtórzenia']];

export const hasResult = (kind: ResultKind, r: ResultRow | undefined) => !!r && (kind === 'time' ? r.sec != null : kind === 'amrap' ? r.rounds != null : r.reps != null);

/** „8:12”, „6 + 4”, „42”. */
export function fmtResult(kind: ResultKind, r: ResultRow | undefined): string {
  if (!hasResult(kind, r)) return 'brak';
  if (kind === 'time') return mmss(r!.sec!);
  if (kind === 'amrap') return `${r!.rounds} + ${r!.reps ?? 0}`;
  return String(r!.reps);
}

/** Wynik jako jedna liczba do porównań (większa = lepsza). */
export const resultScore = (kind: ResultKind, r: ResultRow) => (kind === 'time' ? -(r.sec ?? 0) : kind === 'amrap' ? (r.rounds ?? 0) * 10000 + (r.reps ?? 0) : (r.reps ?? 0));

export interface RankRow {
  id: string;
  name: string;
  place: number;
  text: string;
  row: ResultRow;
}

/** Tabela: tylko osoby z wynikiem, od najlepszego; ten sam wynik = to samo miejsce. */
export function rank(res: Pick<LiveResult, 'kind' | 'rows'>, people: Pick<LivePerson, 'id' | 'name'>[]): RankRow[] {
  const rows = people.filter((p) => hasResult(res.kind, res.rows[p.id])).map((p) => ({ id: p.id, name: firstName(p.name), row: res.rows[p.id], sc: resultScore(res.kind, res.rows[p.id]) }));
  rows.sort((a, b) => b.sc - a.sc || a.name.localeCompare(b.name, 'pl'));
  let place = 0;
  return rows.map((r, i) => {
    if (i === 0 || r.sc !== rows[i - 1].sc) place = i + 1;
    return { id: r.id, name: r.name, place, text: fmtResult(res.kind, r.row), row: r.row };
  });
}

export function setResult(s: LiveState, resId: string, pid: string, row: ResultRow | null): LiveState {
  return { ...s, results: s.results.map((r) => (r.id === resId ? { ...r, rows: row ? { ...r.rows, [pid]: row } : Object.fromEntries(Object.entries(r.rows).filter(([k]) => k !== pid)) } : r)) };
}

/** „Meta”: czas osoby od startu stopera (drugie dotknięcie cofa). */
export function finish(s: LiveState, resId: string, pid: string, now: number): LiveState {
  const r = s.results.find((x) => x.id === resId);
  if (!r || r.kind !== 'time' || !r.startedAt) return s;
  return setResult(s, resId, pid, r.rows[pid]?.sec != null ? null : { sec: Math.max(1, Math.round((now - r.startedAt) / 1000)) });
}

export const newResult = (s: LiveState, kind: ResultKind, title: string, id: string): LiveState => ({ ...s, results: [...s.results, { id, kind, title: title.trim().slice(0, 80) || RESULT_KINDS.find(([k]) => k === kind)![1], rows: {} }] });

/** Wcześniejsze najlepsze wyniki osób w tym samym teście (z podsumowań poprzednich zajęć). */
export function bestBefore(classes: Pick<GroupClass, 'id' | 'summary'>[], classId: string, kind: ResultKind, title: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of classes) {
    if (c.id === classId) continue;
    for (const r of c.summary?.results ?? []) {
      if (r.kind !== kind || norm(r.title) !== norm(title)) continue;
      for (const row of r.rows) {
        const sc = resultScore(kind, row);
        if (out[row.id] == null || sc > out[row.id]) out[row.id] = sc;
      }
    }
  }
  return out;
}

/* ---------- podsumowanie (93) ---------- */

export interface SummaryResult {
  kind: ResultKind;
  title: string;
  rows: (ResultRow & { id: string; name: string; text: string; place: number; record?: boolean })[];
}

export interface SummaryPerson {
  id: string;
  name: string;
  present: boolean;
  /** „od 10:14”, „wyszedł, kolano”, „wersje łatwiejsze”, „nieobecny”. */
  note: string;
  sets: number;
  guest?: { phone?: string; health?: string; invitedAt?: string; lines: string[] };
}

/** Zapis zakończonych zajęć w `GroupClass.summary` (widzi tylko trener). */
export interface ClassSummary {
  startedAt: string;
  endedAt: string;
  minutes: number;
  workoutName?: string;
  people: SummaryPerson[];
  results: SummaryResult[];
  records: { id: string; name: string; what: string; text: string }[];
  /** Jak wyglądały zajęcia (rundy, przerwa, stacje), żeby dało się je powtórzyć (lib/repeatClass.ts). */
  format?: ClassFormat;
  /** Do zrobienia po zajęciach. */
  todo: string[];
  messageAt?: string;
  messageTo?: number;
}

function personNote(s: LiveState, p: LivePerson): string {
  if (p.mark !== 'in') return 'nie było';
  const bits: string[] = [];
  if (p.guest) bits.push('gość');
  if (p.joinedAt) bits.push(`od ${hhmm(p.joinedAt)}`);
  if (p.leftAt) bits.push(`wyjście ${hhmm(p.leftAt)}${p.leftWhy && p.leftWhy !== 'musi wyjść' ? `, ${p.leftWhy}` : ''}`);
  if (s.pain[p.id] && !p.leftAt) bits.push(`ból: ${s.pain[p.id].note}`);
  const kinds = new Set(Object.values(s.cells[p.id] ?? {}).flatMap((c) => (c.v && c.log.some((l) => l.name === c.v!.name) ? [c.v.kind] : [])));
  if (kinds.has('easier')) bits.push('wersje łatwiejsze');
  if (kinds.has('harder')) bits.push('wersje trudniejsze');
  if (kinds.has('swap') && !s.pain[p.id]) bits.push('zamiennik');
  return bits.join(' · ');
}

/** Rekordy ciężaru: dziś więcej kilogramów w ćwiczeniu niż kiedykolwiek wcześniej (osoba musi mieć historię tego ćwiczenia). */
export function loadRecords(s: LiveState, sessions: TrainingSession[]): ClassSummary['records'] {
  const out: ClassSummary['records'] = [];
  for (const p of attended(s)) {
    if (p.guest) continue;
    const mine = sessions.filter((x) => x.clientId === p.id && x.id !== sessionId(s.classId, p.id) && x.date <= s.date);
    const best = new Map<string, { load: number; reps: string; name: string }>();
    for (const c of Object.values(s.cells[p.id] ?? {})) for (const l of c.log) {
      const v = num(l.load);
      if (v != null && v > 0 && v > (best.get(norm(l.name))?.load ?? 0)) best.set(norm(l.name), { load: v, reps: l.reps, name: l.name });
    }
    for (const [key, b] of best) {
      let prev = 0;
      let seen = false;
      for (const x of mine) for (const e of x.exercises) {
        if (norm(e.name) !== key) continue;
        seen = true;
        for (const l of e.setsLog ?? []) if (!l.warmup && (l.load ?? 0) > prev) prev = l.load ?? 0;
        const sum = num(e.load);
        if (!e.setsLog?.length && sum != null && sum > prev) prev = sum;
      }
      if (seen && b.load > prev) out.push({ id: p.id, name: firstName(p.name), what: b.name, text: `${fmtLoad(str(b.load))} × ${b.reps}` });
    }
  }
  return out;
}

export function buildSummary(s: LiveState, sessions: TrainingSession[], classes: Pick<GroupClass, 'id' | 'summary'>[], now: number): ClassSummary {
  const t0 = s.startedAt ?? now;
  const t1 = s.endedAt ?? now;
  const results = s.results
    .map((r): SummaryResult => {
      const before = bestBefore(classes, s.classId, r.kind, r.title);
      return { kind: r.kind, title: r.title, rows: rank(r, s.people).map((x) => ({ ...x.row, id: x.id, name: x.name, text: x.text, place: x.place, ...(before[x.id] != null && resultScore(r.kind, x.row) > before[x.id] ? { record: true } : {}) })) };
    })
    .filter((r) => r.rows.length);
  const records = [
    ...results.flatMap((r) => r.rows.filter((x) => x.record).map((x) => ({ id: x.id, name: x.name, what: r.title, text: x.text }))),
    ...loadRecords(s, sessions),
  ];
  const people = s.people.map((p): SummaryPerson => ({
    id: p.id,
    name: p.name,
    present: p.mark === 'in',
    note: personNote(s, p),
    sets: setsOf(s, p.id),
    ...(p.guest ? { guest: { ...(p.guest.phone ? { phone: p.guest.phone } : {}), ...(p.guest.health ? { health: p.guest.health } : {}), lines: guestLines(s, p.id) } } : {}),
  }));
  const todo = [
    ...Object.entries(s.pain).map(([id, x]) => `${firstName(person(s, id)?.name ?? '')}: zapytaj jutro, jak się czuje (${x.note})`),
    ...s.people.filter((p) => p.guest && p.mark === 'in').map((p) => `${firstName(p.name)} (gość): zaproś na tydzień próbny`),
  ];
  const format = formatFromLive(s);
  return { ...(format ? { format } : {}), startedAt: new Date(t0).toISOString(), endedAt: new Date(t1).toISOString(), minutes: Math.max(1, Math.round((t1 - t0) / 60000)), ...(s.workoutName ? { workoutName: s.workoutName } : {}), people, results, records, todo };
}

/** Co gość dziś zrobił (do zaproszenia): ćwiczenia z ciężarem i wyniki. */
export function guestLines(s: LiveState, pid: string): string[] {
  const ex = s.ex.flatMap((e) => {
    const log = s.cells[pid]?.[e.id]?.log ?? [];
    if (!log.length) return [];
    const l = log[log.length - 1];
    return [`${l.name}: ${log.length} × ${doseText(e, l).replace(/^× /, '')}`];
  });
  const res = s.results.filter((r) => hasResult(r.kind, r.rows[pid])).map((r) => `${r.title}: ${fmtResult(r.kind, r.rows[pid])}`);
  return [...res, ...ex];
}

export interface MessageOpts {
  records: boolean;
  next: boolean;
  table: boolean;
}

const DAY_ACC = ['niedzielę', 'poniedziałek', 'wtorek', 'środę', 'czwartek', 'piątek', 'sobotę'];
/** „w sobotę 16 stycznia o 10:00”. */
export function whenText(date: ISODate, time: string): string {
  const d = new Date(`${date}T12:00:00`);
  const dow = d.getDay();
  return `${dow === 2 ? 'we' : 'w'} ${DAY_ACC[dow]} ${d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })} o ${time.replace(/^0/, '')}`;
}

/** Wiadomość do uczestników: obecni dostają wyniki, nieobecni tylko termin następnych zajęć. */
export function summaryMessage(sum: ClassSummary, o: MessageOpts, next?: { date: ISODate; time: string }): { present: string; absent: string } {
  const n = sum.people.filter((p) => p.present).length;
  const names = [...new Set(sum.records.map((r) => r.name))];
  const rec = sum.records.length;
  const parts = ['Dzięki za dziś!'];
  parts.push(o.records && rec ? `Było nas ${n} i ${pl(rec, 'padł', 'padły', 'padło')} ${rec} ${pl(rec, 'rekord', 'rekordy', 'rekordów')}: ${list(names)}.` : `Było nas ${n}.`);
  if (o.table) for (const r of sum.results) parts.push(`${r.title}: ${r.rows.map((x) => `${x.place}. ${x.name} ${x.text}`).join(', ')}.`);
  const when = next ? `Następne zajęcia ${whenText(next.date, next.time)}.` : '';
  if (o.next && when) parts.push(when);
  return { present: parts.join(' '), absent: o.next && when ? `Szkoda, że Cię dziś nie było. ${when}` : '' };
}

/* ---------- zapis: treningi osób i ciężary w planie grupy ---------- */

export const sessionId = (classId: string, clientId: string) => `gs-${classId}-${clientId}`;

function exercisesOf(s: LiveState, pid: string): SessionExercise[] {
  const out: SessionExercise[] = [];
  for (const e of s.ex) {
    const log = s.cells[pid]?.[e.id]?.log ?? [];
    // jedna pozycja na faktycznie robioną wersję (np. dwie rundy planu i jedna łatwiejsza)
    for (const name of [...new Set(log.map((l) => l.name))]) {
      const mine = log.filter((l) => l.name === name);
      const timed = !!e.timed && name === e.name;
      out.push({
        name,
        ...(timed ? { timed: true } : {}),
        setsLog: mine.map((l): SetLog => {
          const load = num(l.load);
          const reps = num(l.reps);
          return { ...(load != null && load > 0 ? { load } : {}), ...(reps != null ? { reps } : {}), ...(timed ? { unit: 's' as const } : {}), done: true };
        }),
        ...(name !== e.name ? { notes: `zamiast: ${e.name}` } : {}),
      });
    }
  }
  for (const r of s.results) {
    const row = r.rows[pid];
    if (!hasResult(r.kind, row)) continue;
    out.push({ name: r.title, notes: `Wynik: ${fmtResult(r.kind, row)}${r.kind === 'amrap' ? ' (rundy + powtórzenia)' : ''}`, setsLog: [r.kind === 'time' ? { reps: row.sec, unit: 's', done: true } : { reps: r.kind === 'amrap' ? (row.rounds ?? 0) : row.reps, done: true }], ...(r.kind === 'time' ? { timed: true } : {}) });
  }
  return out;
}

/**
 * Treningi do zapisania: zwykła sesja każdej osoby z kontem, która coś zrobiła (tylko faktycznie wykonane serie).
 * Stałe id (zajęcia + osoba), więc ponowne zakończenie poprawia zapis zamiast go dublować. Rozliczenie: „brak”.
 */
export function sessionsFromLive(s: LiveState, now: number): TrainingSession[] {
  const end = s.endedAt ?? now;
  // bez `withIds`: edycja takiego treningu w karcie osoby nie może tworzyć kopii (i rozliczeń) u reszty grupy
  return attended(s)
    .filter((p) => !p.guest)
    .map((p): TrainingSession | null => {
      const exercises = exercisesOf(s, p.id);
      if (!exercises.length) return null;
      const from = p.joinedAt ?? s.startedAt ?? end;
      const note = [p.joinedAt ? `Dołączył(a) o ${hhmm(p.joinedAt)}.` : '', p.leftAt ? `Wyszedł/wyszła o ${hhmm(p.leftAt)}${p.leftWhy ? ` (${p.leftWhy})` : ''}.` : '', s.pain[p.id] ? `Ból zgłoszony na zajęciach: ${s.pain[p.id].note}.` : ''].filter(Boolean).join(' ');
      return {
        id: sessionId(s.classId, p.id),
        clientId: p.id,
        date: s.date,
        workoutName: [s.name, s.workoutName].filter(Boolean).join(' · '),
        charge: 'brak',
        duration: Math.max(1, Math.round(((p.leftAt ?? end) - from) / 60000)),
        ...(s.locationId ? { locationId: s.locationId } : {}),
        ...(note ? { notes: note } : {}),
        exercises,
        createdAt: new Date(end).toISOString(),
      };
    })
    .filter((x): x is TrainingSession => !!x);
}

/** Zatwierdzone dziś ciężary wracają do planu grupy (następne zajęcia startują od nich). */
export function planWithLoads(plan: GroupPlan, s: LiveState): GroupPlan {
  let next = plan;
  for (const exId of s.confirmed) for (const p of attended(s)) {
    if (p.guest) continue;
    const c = s.cells[p.id]?.[exId];
    if (!c || c.skip || c.swap || !c.load) continue;
    next = setLoad(next, exId, p.id, c.load);
  }
  return next;
}

/* ---------- widok dla ekranu sali i uczestników (83, 87, 90) ---------- */

/** Zegar w wersji do wysłania: pozycja w chwili wysyłki. */
export interface WireClock {
  pos: number;
  on: boolean;
  hold?: number;
}

/**
 * To, co widzi ekran sali i każdy uczestnik: nazwa zajęć, stoper, stacje i same imiona.
 * Bez nazwisk, ciężarów, zdrowia i powodów zamienników.
 */
export interface LivePublic {
  name: string;
  mode: 'stations' | 'list' | 'timer';
  cfg: SharedCfg;
  clock: WireClock;
  /** Tryb listy: bieżące ćwiczenie, seria i wspólna przerwa (sekundy do końca w chwili wysyłki). */
  list?: { id: string; ex: string; set: number; sets: number; rest?: number };
  stations?: { n: number; name: string; start: string[] }[];
  /** Imiona w kolejności stacji startowych: `stations[i].start` to osoby, które zaczynały na stacji i. */
  teams?: { title: string; names: string[] }[];
  table?: { title: string; rows: { place: number; name: string; text: string }[] };
  /** Rundy z poprzednich przejść obwodu (do kluczy odhaczania). */
  base?: number;
  ended?: boolean;
  countdown: boolean;
  sound: boolean;
}

export function publicView(s: LiveState, now: number): LivePublic {
  const act = active(s);
  const scr = s.screen;
  const mode: LivePublic['mode'] = inList(s) ? 'list' : inCircuit(s) ? 'stations' : 'timer';
  const e = s.ex[s.exIdx];
  const last = s.results[s.results.length - 1];
  return {
    name: s.name,
    mode,
    cfg: s.timer,
    clock: { pos: clockPos(s.clock, now), on: s.clock.on, ...(s.clock.hold != null ? { hold: s.clock.hold } : {}) },
    ...(mode === 'list' && e ? { list: { id: e.id, ex: e.name, set: s.setNo, sets: e.sets, ...(s.rest && s.rest.end > now ? { rest: Math.ceil((s.rest.end - now) / 1000) } : {}) } } : {}),
    ...(mode === 'stations' && scr?.stations !== false
      ? { stations: s.stations.map((exId, i) => ({ n: i + 1, name: s.ex.find((x) => x.id === exId)?.name ?? '', start: act.filter((p) => (s.start[p.id] ?? 0) === i).map((p) => firstName(p.name)) })) }
      : {}),
    ...(s.teams?.show ? { teams: s.teams.groups.map((g, i) => ({ title: teamTitle(s.teams!.kind, g, i, {}).title, names: g.map((id) => firstName(person(s, id)?.name ?? '')).filter(Boolean) })) } : {}),
    ...(scr?.table && last ? { table: { title: last.title, rows: rank(last, s.people).map((r) => ({ place: r.place, name: r.name, text: r.text })) } } : {}),
    ...(s.base ? { base: s.base } : {}),
    ...(s.phase === 'done' ? { ended: true } : {}),
    countdown: s.opts.countdown,
    sound: s.opts.sound,
  };
}

/** Wycinek dla jednego uczestnika: jego stacja startowa, jego dawki (z własnym ciężarem) i to, co może odhaczyć. */
export interface LiveMine {
  name: string;
  /** Stacja startowa (od 0) w obwodzie; brak: tryb listy. */
  start?: number;
  /** Dawka na każdej stacji / w każdym ćwiczeniu: nazwa (z jego wersją) i „28 kg × 10”. */
  ex: { id: string; name: string; dose: string; skip?: boolean }[];
  /** Klucze serii, które może teraz odhaczyć („idĆwiczenia|runda”); puste, gdy samodzielne odhaczanie jest wyłączone. */
  open: string[];
  /** Serie już zapisane u trenera. */
  done: string[];
  fromRound?: number;
  left?: boolean;
}

export const tickKey = (exId: string, round: number) => `${exId}|${round}`;

export function memberViews(s: LiveState, now: number): Record<string, LiveMine> {
  const out: Record<string, LiveMine> = {};
  const circuit = inCircuit(s);
  const st = sharedNow(s.timer, s.clock, now);
  for (const p of s.people) {
    if (p.guest || p.mark !== 'in') continue;
    const round = circuit ? absRound(s, st.round) : s.setNo;
    const ids = circuit ? s.stations : s.ex.map((e) => e.id);
    const curEx = circuit ? s.stations[stationAt(s.start[p.id] ?? 0, st.shift, s.stations.length)] : s.ex[s.exIdx]?.id;
    const waits = waitsFor(p, round, circuit ? undefined : curEx);
    const canTick = s.self && s.phase === 'live' && !p.leftAt && !!curEx && !waits && !effective(s, p.id, curEx, round).skip;
    out[p.id] = {
      name: firstName(p.name),
      ...(circuit ? { start: s.start[p.id] ?? 0 } : {}),
      ex: ids.map((id) => {
        const e = s.ex.find((x) => x.id === id);
        const eff = effective(s, p.id, id, round);
        return { id, name: eff.skip ? (e?.name ?? '') : eff.name, dose: eff.skip ? 'pomijasz' : doseText(e, eff), ...(eff.skip ? { skip: true } : {}) };
      }),
      open: canTick ? [tickKey(curEx!, round)] : [],
      done: Object.entries(s.cells[p.id] ?? {}).flatMap(([exId, c]) => c.log.map((l) => tickKey(exId, l.r))),
      ...(waits ? { fromRound: p.fromRound! - (circuit ? (s.base ?? 0) : 0) } : {}),
      ...(p.leftAt ? { left: true } : {}),
    };
  }
  return out;
}

/** To, co uczestnik zapisuje sam: odhaczone serie, prośba o pomoc, „za ciężko”, ostatni kontakt telefonu. */
export interface MemberTicks {
  seen?: string;
  done?: Record<string, string>;
  help?: string | null;
  hard?: string | null;
}

/** Odhaczenia uczestników dopisane do stanu trenera (tylko serie, których jeszcze nie ma). */
export function applyTicks(s: LiveState, ticks: Record<string, MemberTicks> | null | undefined): LiveState {
  if (!ticks || !s.self) return s;
  let next = s;
  for (const [pid, t] of Object.entries(ticks)) {
    const p = person(s, pid);
    if (!p || p.guest || p.mark !== 'in') continue;
    for (const [key, at] of Object.entries(t.done ?? {})) {
      const [exId, r] = key.split('|');
      const round = Number(r);
      if (!exId || !Number.isInteger(round) || round < 1 || round > 60 || !s.ex.some((e) => e.id === exId) || isDone(next, pid, exId, round) || s.undone?.includes(`${pid}|${key}`)) continue;
      next = setDone(next, pid, exId, round, true, Date.parse(at) || 0, 'self');
    }
  }
  return next;
}

/** Uczestnik cofnął w telefonie swoje odhaczenie (`prev` → `got`): seria znika też u trenera. Serii trenera nie rusza. */
export function dropTicks(s: LiveState, prev: Record<string, MemberTicks> | null | undefined, got: Record<string, MemberTicks> | null | undefined): LiveState {
  if (!prev || !got || !s.self) return s;
  let next = s;
  for (const [pid, t] of Object.entries(got)) {
    // pusty wiersz to nowe połączenie, a nie cofnięcie wszystkiego
    if (!t.done || !person(s, pid)) continue;
    for (const key of Object.keys(prev[pid]?.done ?? {})) {
      const [exId, r] = key.split('|');
      const round = Number(r);
      if (key in t.done || !next.cells[pid]?.[exId]?.log.some((l) => l.r === round && l.by === 'self')) continue;
      next = mapCell(next, pid, exId, (c) => ({ ...c, log: c.log.filter((l) => l.r !== round) }));
    }
  }
  return next;
}

export interface BoardRow {
  id: string;
  name: string;
  exName: string;
  /** Kropki postępu: stacje bieżącej rundy (albo serie bieżącego ćwiczenia). */
  dots: ('done' | 'now' | 'todo')[];
  state: 'help' | 'hard' | 'stuck' | 'ok' | 'nophone';
  text: string;
  curKey: string;
  curDone: boolean;
}

const agoText = (ms: number) => (ms < 20000 ? 'przed chwilą' : ms < 90000 ? `${Math.round(ms / 10000) * 10} s temu` : `${Math.round(ms / 60000)} min temu`);

/** Tablica grupy (87): kto skończył, kto stoi w miejscu, kto prosi o pomoc. Osoby wymagające uwagi na górze. */
export function board(s: LiveState, ticks: Record<string, MemberTicks> | null | undefined, now: number): { rows: BoardRow[]; done: number; total: number } {
  const circuit = inCircuit(s);
  const st = sharedNow(s.timer, s.clock, now);
  const round = circuit ? absRound(s, st.round) : s.setNo;
  let done = 0;
  let total = 0;
  const rows = active(s).map((p): BoardRow => {
    const t = ticks?.[p.id];
    const curEx = circuit ? s.stations[stationAt(s.start[p.id] ?? 0, st.shift, s.stations.length)] : (s.ex[s.exIdx]?.id ?? '');
    const e = s.ex.find((x) => x.id === curEx);
    const dots = circuit
      ? s.stations.map((id): BoardRow['dots'][number] => (isDone(s, p.id, id, round) ? 'done' : id === curEx ? 'now' : 'todo'))
      : Array.from({ length: e?.sets ?? 0 }, (_, i): BoardRow['dots'][number] => (isDone(s, p.id, curEx, i + 1) ? 'done' : i + 1 === round ? 'now' : 'todo'));
    done += dots.filter((d) => d === 'done').length;
    total += dots.length;
    const lastAt = Math.max(p.joinedAt ?? s.startedAt ?? now, ...Object.values(s.cells[p.id] ?? {}).flatMap((c) => c.log.map((l) => l.at)));
    const phone = !!t?.seen && now - Date.parse(t.seen) < 60000;
    const help = !!t?.help && t.help > (s.helpAck[p.id] ?? '');
    const hard = !!t?.hard && t.hard > (s.helpAck[p.id] ?? '');
    const curDone = isDone(s, p.id, curEx, round);
    const stuck = !curDone && s.clock.on && now - lastAt > 120000;
    const state: BoardRow['state'] = help ? 'help' : hard ? 'hard' : p.guest || !phone ? 'nophone' : stuck ? 'stuck' : 'ok';
    return {
      id: p.id,
      name: firstName(p.name),
      exName: effective(s, p.id, curEx, round).name || e?.name || '',
      dots,
      state,
      text: state === 'help' ? 'prosi o pomoc' : state === 'hard' ? 'za ciężko' : state === 'nophone' ? 'bez telefonu' : state === 'stuck' ? `stoi ${Math.round((now - lastAt) / 60000)} min` : agoText(now - lastAt),
      curKey: tickKey(curEx, round),
      curDone,
    };
  });
  const order = { help: 0, hard: 1, stuck: 2, ok: 3, nophone: 4 } as const;
  rows.sort((a, b) => order[a.state] - order[b.state]);
  return { rows, done, total };
}

/** Ile telefonów uczestników jest teraz połączonych. */
export const phonesOn = (s: LiveState, ticks: Record<string, MemberTicks> | null | undefined, now: number) => active(s).filter((p) => ticks?.[p.id]?.seen && now - Date.parse(ticks[p.id].seen!) < 60000).map((p) => p.id);

/* ---------- widok uczestnika ---------- */

export interface MineNow {
  st: SharedState;
  /** Tryb listy: wspólna przerwa (s) albo null. */
  round: number;
  rounds: number;
  station?: number;
  ex?: LiveMine['ex'][number];
  next?: LiveMine['ex'][number];
  key?: string;
  canTick: boolean;
  done: boolean;
}

/** Co uczestnik ma teraz na ekranie: jego stacja w tej chwili i następna (liczone z zegara, nie z ostatniej wysyłki). */
export function mineNow(pub: LivePublic, mine: LiveMine, pos: number, ticked: string[] = []): MineNow {
  const held = pub.clock.hold != null && pos >= pub.clock.hold - 1e-6;
  const st = sharedAt(pub.cfg, pos, held);
  // sam stoper (EMOM, AMRAP, tabata): bez stacji i ćwiczenia, liczy się wspólny czas
  if (pub.mode === 'timer' || (pub.mode !== 'list' && mine.start == null)) return { st, round: st.round, rounds: st.rounds, canTick: false, done: false };
  if (pub.mode === 'list' || mine.start == null) {
    const ex = mine.ex.find((e) => e.id === pub.list?.id);
    const round = pub.list?.set ?? 1;
    const key = ex ? tickKey(ex.id, round) : undefined;
    const i = ex ? mine.ex.indexOf(ex) : -1;
    return { st, round, rounds: pub.list?.sets ?? 1, ex, next: i >= 0 ? mine.ex[i + 1] : undefined, key, canTick: !!key && mine.open.includes(key), done: !!key && (mine.done.includes(key) || ticked.includes(key)) };
  }
  const n = Math.max(1, mine.ex.length);
  const cur = stationAt(mine.start, st.shift, n);
  const ex = mine.ex[cur];
  const key = ex ? tickKey(ex.id, st.round + (pub.base ?? 0)) : undefined;
  return { st, round: st.round, rounds: st.rounds, station: cur + 1, ex, next: mine.ex[stationAt(mine.start, st.shift + 1, n)], key, canTick: !!key && mine.open.includes(key) && !mine.left, done: !!key && (mine.done.includes(key) || ticked.includes(key)) };
}

/** Kto stoi na której stacji na ekranie sali (z imion startowych i liczby zmian). */
export function screenStations(pub: LivePublic, shift: number): { n: number; name: string; names: string[] }[] {
  const st = pub.stations ?? [];
  const n = st.length;
  return st.map((x, i) => ({ n: x.n, name: x.name, names: st.flatMap((y, j) => (stationAt(j, shift, n) === i ? y.start : [])) }));
}

/** Kod ekranu sali: 6 cyfr (demo losuje aplikacja, w chmurze baza). */
export const newScreenCode = (rand: () => number = Math.random) => String(Math.floor(rand() * 900000) + 100000);
export const cleanCode = (raw: string) => raw.replace(/\D/g, '').slice(0, 6);
