/**
 * „Mój postęp”: trzy pytania i trzy odpowiedzi, wynik postępu 0–100 i wiersz panelu „Jak komu idzie” u trenera.
 * Wszystko liczone z tych samych danych: siła (główne ćwiczenia), ciało (masa jako średnia 7 dni, talia),
 * regularność (zrobione z zaplanowanych). Porównujemy osobę tylko z nią samą sprzed kilku tygodni.
 * Czyste funkcje, testy w progressTrend.test.ts.
 */
import type { Absence, ISODate, Measurement, Plan, TrainingSession } from '../domain';
import { plural } from '../format';
import { absentWeek } from './absence';
import { addDays, daysBetween, weekStart } from './dates';
import { bodyDirection, type BodyDir, type DatedGoal } from './goals';
import { weightTrend } from './progress';
import { fieldChange, kgPl, levelAt, liftChange, liftDays, mainLifts, rangeAgo, rangeFrom, signedPl, type FieldChange, type LiftChange, type RangeKey } from './progressBase';
import { attendance, mostMissed, weekRun, type Attendance } from './regularity';
import { weekStreak } from './weekStreak';

export interface ProgressData {
  sessions: TrainingSession[];
  plans: Plan[];
  measurements: Measurement[];
  absences?: Absence[];
  goals?: DatedGoal[];
  /** Cel z profilu (tekst). */
  goalText?: string;
  daysPerWeek?: number;
  /** Ile treningów ma tydzień planu realizowany teraz (plan po terminie: daty z kalendarza już minęły). */
  liveGoal?: number;
}

/** Dane do dnia `at` (do liczenia wyniku wstecz). */
export function dataAt(d: ProgressData, at: ISODate): ProgressData {
  return { ...d, sessions: d.sessions.filter((s) => s.date <= at), measurements: d.measurements.filter((m) => m.date <= at) };
}

export const firstDate = (d: ProgressData): ISODate | null => {
  const all = [...d.sessions.map((s) => s.date), ...d.measurements.map((m) => m.date)].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
  return all.length ? all.reduce((a, x) => (x < a ? x : a)) : null;
};

/* ---------- siła ---------- */

export interface StrengthTrend {
  lifts: LiftChange[];
  /** Ile ćwiczeń urosło o co najmniej 1%. */
  up: number;
  total: number;
  /** Średnia zmiana szacowanego maksimum w głównych ćwiczeniach; null, gdy brak danych. */
  pct: number | null;
  /** Indeks siły tydzień po tygodniu (1 = początek zakresu), do małej linii. */
  spark: number[];
}

export function strengthTrend(sessions: TrainingSession[], from: ISODate, to: ISODate): StrengthTrend {
  const names = mainLifts(sessions, to);
  const days = names.map((n) => liftDays(sessions, n));
  const lifts = names.map((n, i) => liftChange(days[i], n, from, to)).filter((x): x is LiftChange => !!x);
  const pct = lifts.length ? lifts.reduce((a, l) => a + l.pct, 0) / lifts.length : null;
  // linia: 8 punktów, średni poziom względem startu (tylko ćwiczenia, które mają oba końce)
  const spark: number[] = [];
  if (lifts.length) {
    const used = names.map((n, i) => ({ n, d: days[i] })).filter((x) => lifts.some((l) => l.name === x.n));
    const span = Math.max(7, daysBetween(from, to));
    for (let i = 0; i <= 7; i++) {
      const at = addDays(from, Math.round((span * i) / 7));
      const vals = used
        .map(({ d }) => {
          const base = levelAt(d, from) ?? d.find((x) => x.date > from);
          const cur = levelAt(d, at) ?? (base && 'date' in base && base.date <= at ? base : null);
          return base && cur ? cur.e1 / base.e1 : null;
        })
        .filter((v): v is number => v != null);
      spark.push(vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : spark.length ? spark[spark.length - 1] : 1);
    }
  }
  return { lifts, up: lifts.filter((l) => l.pct >= 0.01).length, total: lifts.length, pct, spark };
}

/* ---------- ciało ---------- */

export interface BodyTrend {
  weight: FieldChange | null;
  waist: FieldChange | null;
  dir: BodyDir;
  /** Masa idzie w stronę celu (co najmniej 0,3 kg); null, gdy nie wiadomo, jaki jest kierunek. */
  toward: boolean | null;
  /** Od ilu tygodni masa stoi (zmiana poniżej 0,5 kg), gdy stoi. */
  flatWeeks: number;
  /** Dni od ostatniego pomiaru; null, gdy nie ma żadnego. */
  lastAgo: number | null;
  spark: number[];
}

export function bodyTrend(ms: Measurement[], from: ISODate, to: ISODate, dir: BodyDir): BodyTrend {
  const upTo = ms.filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.date) && m.date <= to && !m.hidden);
  const wt = weightTrend(upTo);
  const weight = fieldChange(wt.avg, from, to);
  const waist = fieldChange(upTo.filter((m) => m.waist != null).map((m) => ({ x: m.date, y: m.waist! })), from, to);
  const toward = dir && weight ? (dir === 'down' ? weight.delta <= -0.3 : weight.delta >= 0.3) : null;
  // od kiedy średnia nie odeszła o więcej niż 0,5 kg od dzisiejszej
  let flatWeeks = 0;
  if (wt.avg.length >= 2) {
    const last = wt.avg[wt.avg.length - 1];
    let since = last.x;
    for (let i = wt.avg.length - 2; i >= 0; i--) {
      if (Math.abs(wt.avg[i].y - last.y) >= 0.5) break;
      since = wt.avg[i].x;
    }
    flatWeeks = Math.floor(daysBetween(since, last.x) / 7);
  }
  const lastDate = upTo.reduce((a, m) => (m.date > a ? m.date : a), '');
  const inRange = wt.avg.filter((p) => p.x >= addDays(from, -21));
  return { weight, waist, dir, toward, flatWeeks, lastAgo: lastDate ? daysBetween(lastDate, to) : null, spark: inRange.slice(-12).map((p) => p.y) };
}

/* ---------- całość ---------- */

export interface Snapshot {
  range: RangeKey;
  from: ISODate;
  to: ISODate;
  strength: StrengthTrend;
  body: BodyTrend;
  att: Attendance;
  /** Tygodnie: zrobione / zaplanowane (do małej linii regularności). */
  attSpark: number[];
  missed: { name: string; count: number } | null;
  /** Seria tygodni teraz. */
  streak: number;
  /** Następna jednostka z bieżącego tygodnia, która jeszcze czeka (liczba). */
  leftThisWeek: number;
  doneThisWeek: number;
}

export function snapshot(d: ProgressData, today: ISODate, range: RangeKey): Snapshot {
  const from = rangeFrom(range, today, firstDate(d));
  const sessions = d.sessions.filter((s) => s.date <= today);
  const absent = d.absences?.length ? absentWeek(d.absences) : undefined;
  const ws = weekStreak(d.plans, sessions, today, absent, 60, d.liveGoal ?? 0);
  const doneBy = new Map<ISODate, number>();
  for (const s of sessions) doneBy.set(weekStart(s.date), (doneBy.get(weekStart(s.date)) ?? 0) + 1);
  const att = attendance(ws.cells, from, today, d.daysPerWeek ?? 0, doneBy);
  const fromMon = weekStart(from);
  const attSpark = ws.cells.filter((c) => c.monday >= fromMon && c.state !== 'skip' && c.state !== 'live').slice(-12).map((c) => (c.planned ? Math.min(1, c.done / c.planned) : 1));
  const tw = ws.thisWeek;
  return {
    range,
    from,
    to: today,
    strength: strengthTrend(sessions, from, today),
    body: bodyTrend(d.measurements, from, today, bodyDirection(d.goals, d.goalText)),
    att,
    attSpark,
    missed: mostMissed(d.plans, sessions, from, today, d.absences),
    streak: weekRun(sessions, today, d.absences).current,
    leftThisWeek: tw && tw.state !== 'skip' ? Math.max(0, tw.planned - tw.done) : 0,
    doneThisWeek: tw ? tw.done : 0,
  };
}

/* ---------- trzy odpowiedzi ---------- */

export type Arrow = 'up' | 'down' | 'flat';
export type AnswerTone = 'ok' | 'warn' | 'muted';

export interface Answer {
  key: 'strength' | 'body' | 'regular';
  question: string;
  word: string;
  arrow: Arrow;
  tone: AnswerTone;
  /** Jedno, dwa zdania; `*…*` = pogrubienie. */
  text: string;
  spark: number[];
}

const kg = (v: number) => `*${signedPl(v, 2)} kg*`;

function strengthAnswer(s: Snapshot): Answer {
  const st = s.strength;
  const base = { key: 'strength' as const, question: 'Siła rośnie?', spark: st.spark };
  if (!st.total || st.pct == null) return { ...base, word: 'Za wcześnie', arrow: 'flat', tone: 'muted', text: 'Odpowiedź pojawi się po kilku treningach z zapisanym ciężarem.' };
  const best = [...st.lifts].sort((a, b) => b.kg - a.kg)[0];
  const ago = rangeAgo(s.range);
  if (st.pct >= 0.01 && st.up * 2 >= st.total) {
    const head = st.up === st.total && st.total > 1 ? 'Rośnie każde główne ćwiczenie.' : `W ${st.up} z ${st.total} głównych ćwiczeń dźwigasz więcej niż ${ago}.`;
    return { ...base, word: 'Tak', arrow: 'up', tone: 'ok', text: best.kg > 0 ? `${head} ${best.name} ${kg(best.kg)}.` : head };
  }
  if (st.pct <= -0.02) return { ...base, word: 'Trochę słabiej', arrow: 'down', tone: 'warn', text: `Ciężary są trochę niższe niż ${ago}. Po przerwie albo cięższym okresie to normalne i szybko wraca.` };
  const up = st.lifts.filter((l) => l.kg > 0)[0];
  return { ...base, word: 'Stoi', arrow: 'flat', tone: 'muted', text: up ? `Większość ciężarów bez zmian, ale ${up.name} ${kg(up.kg)}. Trener to widzi i dobierze zmianę w planie.` : `Ciężary jak ${ago}. Zdarza się każdemu, trener to widzi i dobierze zmianę w planie.` };
}

function bodyAnswer(s: Snapshot): Answer {
  const b = s.body;
  const base = { key: 'body' as const, question: 'Ciało się zmienia?', spark: b.spark };
  if (!b.weight && !b.waist) return { ...base, word: 'Za wcześnie', arrow: 'flat', tone: 'muted', text: b.lastAgo == null ? 'Dodaj pierwszy pomiar masy albo talii, a zobaczysz tu zmianę.' : 'Potrzebne są dwa pomiary w tym okresie. Dodaj dzisiejszy.' };
  const parts: string[] = [];
  if (b.weight) parts.push(b.weight.delta === 0 ? 'Masa bez zmian' : `Masa *${signedPl(b.weight.delta)} kg*`);
  if (b.waist) parts.push(`talia ${b.waist.delta === 0 ? 'bez zmian' : `*${signedPl(b.waist.delta)} cm*`}`);
  let nums = parts.join(', ');
  nums = nums.charAt(0).toLocaleUpperCase('pl') + nums.slice(1);
  const wd = b.weight?.delta ?? 0;
  const moved = Math.abs(wd) >= 0.5 || Math.abs(b.waist?.delta ?? 0) >= 1;
  const arrow: Arrow = wd <= -0.3 ? 'down' : wd >= 0.3 ? 'up' : 'flat';
  if (b.dir && b.weight) {
    if (b.toward) return { ...base, word: 'Tak', arrow, tone: 'ok', text: `${nums}. To kierunek, który ustaliliście z trenerem.` };
    if (Math.abs(wd) < 0.5) {
      const waistOk = b.waist && (b.dir === 'down' ? b.waist.delta <= -1 : false);
      const strong = s.strength.pct != null && s.strength.pct >= 0.01;
      const since = b.flatWeeks >= 3 ? ` od ${b.flatWeeks} tygodni` : '';
      const first = b.waist ? `Masa bez zmian${since}, talia ${b.waist.delta === 0 ? 'bez zmian' : `*${signedPl(b.waist.delta)} cm*`}.` : `Masa bez zmian${since}.`;
      if (waistOk) return { ...base, word: 'Tak', arrow: 'down', tone: 'ok', text: `${first} Obwód spada, więc sylwetka się zmienia mimo tej samej masy.` };
      return { ...base, word: 'Stoi', arrow: 'flat', tone: 'muted', text: `${first} ${strong ? 'Siła rośnie, więc trening działa. Trener sprawdzi jedzenie.' : 'Tak bywa przez kilka tygodni. Trener sprawdzi jedzenie i plan.'}` };
    }
    return { ...base, word: 'Nie w tę stronę', arrow, tone: 'warn', text: `${nums}, a cel to ${b.dir === 'down' ? 'mniej' : 'więcej'}. Jeden okres niczego nie przesądza. Porozmawiaj z trenerem o jedzeniu.` };
  }
  if (moved) return { ...base, word: 'Tak', arrow, tone: 'ok', text: `${nums}.` };
  return { ...base, word: 'Bez zmian', arrow: 'flat', tone: 'muted', text: `${nums}. Jeśli celem jest utrzymanie, to dobra wiadomość.` };
}

function regularAnswer(s: Snapshot): Answer {
  const a = s.att;
  const base = { key: 'regular' as const, question: 'Trenuję regularnie?', spark: s.attSpark };
  if (a.pct == null) return { ...base, word: 'Za wcześnie', arrow: 'flat', tone: 'muted', text: 'Odpowiedź pojawi się po pierwszym pełnym tygodniu z planem.' };
  const done = `Zrobione *${a.done} z ${a.planned}* ${plural(a.planned, 'treningu', 'treningów', 'treningów')}.`;
  const miss = s.missed ? ` ${s.missed.count === 1 ? 'Raz' : s.missed.count === 2 ? 'Dwa razy' : `${s.missed.count} razy`} ${s.missed.count === 1 ? 'wypadł' : 'wypadł'} ${missedWord(s.missed.name)}.` : '';
  if (a.pct >= 0.9) return { ...base, word: 'Tak', arrow: 'up', tone: 'ok', text: `${done}${a.done === a.planned && s.streak >= 3 ? ` ${ordinalWeek(s.streak)} tydzień bez przerwy.` : miss}` };
  if (a.pct >= 0.7) return { ...base, word: 'Prawie', arrow: 'flat', tone: 'warn', text: `${done}${miss}` };
  return { ...base, word: 'Rzadziej', arrow: 'down', tone: 'warn', text: `${done}${miss} Zacznij od jednego stałego dnia w tygodniu, reszta dojdzie.` };
}

const missedWord = (day: string) => day;
const ORD = ['', 'Pierwszy', 'Drugi', 'Trzeci', 'Czwarty', 'Piąty', 'Szósty', 'Siódmy', 'Ósmy', 'Dziewiąty', 'Dziesiąty', 'Jedenasty', 'Dwunasty'];
const ordinalWeek = (n: number) => ORD[n] ?? `${n}.`;

export function threeAnswers(s: Snapshot): Answer[] {
  return [strengthAnswer(s), bodyAnswer(s), regularAnswer(s)];
}

export type NextKind = 'plan' | 'measure' | 'nutrition' | 'chat' | 'records';

/** „Najwięcej da teraz”: jedna rzecz, która pomoże najbardziej. `nextName` — nazwa najbliższego treningu z planu. */
export function bestNext(s: Snapshot, nextName?: string): { kind: NextKind; text: string } {
  const [st, bo, re] = threeAnswers(s);
  if (re.tone !== 'ok' && s.leftThisWeek > 0) return { kind: 'plan', text: nextName ? `${nextName} w tym tygodniu` : 'Najbliższy trening z planu' };
  if (s.body.lastAgo == null || s.body.lastAgo > 14) return { kind: 'measure', text: 'Pomiar masy i talii' };
  if (bo.word === 'Stoi' || bo.word === 'Nie w tę stronę') return { kind: 'nutrition', text: 'Trzy dni zapisu posiłków dla trenera' };
  if (st.tone !== 'ok' && st.word !== 'Za wcześnie') return { kind: 'chat', text: 'Krótka wiadomość do trenera o ciężarach' };
  if (s.leftThisWeek > 0) return { kind: 'plan', text: nextName ? `${nextName} w tym tygodniu` : 'Najbliższy trening z planu' };
  return { kind: 'records', text: 'Rekord, który jest najbliżej' };
}

/* ---------- wynik postępu 0–100 ---------- */

export interface ScorePart {
  key: 'strength' | 'regular' | 'body';
  label: string;
  hint: string;
  points: number;
  max: number;
}

export interface Score {
  /** 0–100 albo null, gdy nie ma żadnych danych. */
  value: number | null;
  label: string;
  parts: ScorePart[];
}

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** Punkty za siłę (0–40): ile głównych ćwiczeń rośnie (24) i o ile średnio (16, pełne przy +8%). */
export function strengthPoints(st: StrengthTrend): number | null {
  if (!st.total || st.pct == null) return null;
  return Math.round((st.up / st.total) * 24 + clamp(st.pct / 0.08) * 16);
}

/** Punkty za pomiary (0–25): świeżość (10: do 14 dni, 5: do 28) i kierunek (15). */
export function bodyPoints(b: BodyTrend): number | null {
  if (b.lastAgo == null) return null;
  const fresh = b.lastAgo <= 14 ? 10 : b.lastAgo <= 28 ? 5 : 0;
  let dir = 0;
  if (b.weight || b.waist) {
    if (b.dir == null) dir = 9;
    else if (b.toward) dir = 15;
    else if (b.waist && ((b.dir === 'down' && b.waist.delta <= -1) || (b.dir === 'up' && b.waist.delta >= 1))) dir = 12;
    else if (b.weight && Math.abs(b.weight.delta) < 0.5) dir = 6;
    else dir = 2;
  }
  return fresh + dir;
}

export const scoreLabel = (v: number) => (v >= 80 ? 'Świetne tempo' : v >= 60 ? 'Dobre tempo' : v >= 40 ? 'Spokojne tempo' : 'Jest od czego się odbić');

/** Wynik zawsze z ostatnich 8 tygodni (niezależnie od zakresu na ekranie). */
export function progressScore(d: ProgressData, today: ISODate): Score {
  const s = snapshot(d, today, '8w');
  return scoreOf(s);
}

export function scoreOf(s: Snapshot): Score {
  const sp = strengthPoints(s.strength);
  const bp = bodyPoints(s.body);
  const rp = s.att.pct == null ? null : Math.round(s.att.pct * 35);
  const parts: ScorePart[] = [];
  if (sp != null) parts.push({ key: 'strength', label: 'Siła', hint: 'czy ciężary w głównych ćwiczeniach rosną', points: sp, max: 40 });
  if (rp != null) parts.push({ key: 'regular', label: 'Regularność', hint: 'zrobione treningi z planu, ostatnie 8 tygodni', points: rp, max: 35 });
  if (bp != null) parts.push({ key: 'body', label: 'Pomiary', hint: 'czy masa i obwody idą w stronę celu', points: bp, max: 25 });
  const max = parts.reduce((a, p) => a + p.max, 0);
  if (!max) return { value: null, label: 'Za wcześnie na wynik', parts };
  // brakujący składnik nie zaniża wyniku: skala z tego, co da się policzyć
  const value = Math.round((parts.reduce((a, p) => a + p.points, 0) / max) * 100);
  return { value, label: scoreLabel(value), parts };
}

/** Wynik tydzień po tygodniu (od najstarszego), ostatni punkt = dziś. */
export function scoreHistory(d: ProgressData, today: ISODate, weeks = 12): { x: ISODate; y: number }[] {
  const out: { x: ISODate; y: number }[] = [];
  const first = firstDate(d);
  for (let i = weeks - 1; i >= 0; i--) {
    const at = addDays(today, -7 * i);
    // tygodnie sprzed pierwszego treningu i pomiaru nie są zerem, tylko brakiem wyniku
    if (!first || at < first) continue;
    const v = progressScore(dataAt(d, at), at).value;
    if (v != null) out.push({ x: at, y: v });
  }
  return out;
}

export interface ScoreAction {
  key: string;
  title: string;
  sub: string;
  /** O ile podniesie wynik. */
  gain: number;
  done: boolean;
  kind: 'training' | 'measure' | 'lift';
}

/**
 * Co podniesie wynik w tym tygodniu: zrobione i czekające treningi, pomiar (gdy ostatni ma ponad 14 dni),
 * rekord w zasięgu (`liftHint`). Zysk liczony tym samym wzorem co wynik.
 */
export function scoreActions(d: ProgressData, today: ISODate, opts: { nextNames?: string[]; liftHint?: { title: string; sub: string } | null } = {}): { actions: ScoreAction[]; now: number | null; reach: number | null } {
  const s = snapshot(d, today, '8w');
  const now = scoreOf(s).value;
  const max = scoreOf(s).parts.reduce((a, p) => a + p.max, 0) || 100;
  const scale = (pts: number) => Math.max(1, Math.round((pts / max) * 100));
  const actions: ScoreAction[] = [];
  const per = s.att.planned > 0 ? 35 / (s.att.planned + s.leftThisWeek) : 0;
  if (s.doneThisWeek > 0) actions.push({ key: 'done', title: `${s.doneThisWeek} ${plural(s.doneThisWeek, 'trening zrobiony', 'treningi zrobione', 'treningów zrobionych')} w tym tygodniu`, sub: 'regularność', gain: scale(per * s.doneThisWeek), done: true, kind: 'training' });
  for (let i = 0; i < s.leftThisWeek; i++) {
    const total = s.doneThisWeek + s.leftThisWeek;
    actions.push({ key: `left${i}`, title: opts.nextNames?.[i] ?? 'Kolejny trening z planu', sub: i === s.leftThisWeek - 1 ? `pełny tydzień, ${total} z ${total}` : 'regularność', gain: scale(per || 2), done: false, kind: 'training' });
  }
  const ago = s.body.lastAgo;
  if (ago == null || ago > 14) {
    const freshNow = ago == null ? 0 : ago <= 28 ? 5 : 0;
    actions.push({ key: 'measure', title: 'Pomiar masy i talii', sub: ago == null ? 'jeszcze żadnego' : `ostatni ${Math.round(ago / 7)} ${plural(Math.round(ago / 7), 'tydzień', 'tygodnie', 'tygodni')} temu`, gain: scale(10 - freshNow), done: false, kind: 'measure' });
  }
  if (opts.liftHint) actions.push({ key: 'lift', title: opts.liftHint.title, sub: opts.liftHint.sub, gain: 1, done: false, kind: 'lift' });
  const reach = now == null ? null : Math.min(100, now + actions.filter((a) => !a.done).reduce((a, x) => a + x.gain, 0));
  return { actions, now, reach };
}

/* ---------- panel trenera: „Jak komu idzie” ---------- */

export type Signal = 'back' | 'flat' | 'forward' | 'nodata';
export const SIGNAL_LABEL: Record<Signal, string> = { back: 'cofa się', flat: 'stoi', forward: 'idzie', nodata: 'za mało danych' };
export type RowAction = 'call' | 'write' | 'plan' | 'food' | 'open';
export const ROW_ACTION_LABEL: Record<RowAction, string> = { call: 'Zadzwoń', write: 'Napisz', plan: 'Zmień plan', food: 'Jedzenie', open: 'Otwórz' };

export interface PeopleRow {
  strengthPct: number | null;
  spark: number[];
  weightDelta: number | null;
  /** Masa idzie w stronę celu tej osoby (zielono), w przeciwną (czerwono) albo nie wiadomo. */
  weightTone: 'ok' | 'bad' | 'muted';
  attPct: number | null;
  att: Attendance;
  signal: Signal;
  reason: string;
  action: RowAction;
}

export function peopleRow(d: ProgressData, today: ISODate, range: RangeKey): PeopleRow {
  const s = snapshot(d, today, range);
  const st = s.strength;
  const b = s.body;
  const wd = b.weight?.delta ?? null;
  const weightTone: PeopleRow['weightTone'] = wd == null || !b.dir || Math.abs(wd) < 0.3 ? 'muted' : b.toward ? 'ok' : 'bad';
  const attPct = s.att.pct;
  const base = { strengthPct: st.pct, spark: st.spark, weightDelta: wd, weightTone, attPct, att: s.att };
  const attText = s.att.pct != null ? `${s.att.done} z ${s.att.planned} ${plural(s.att.planned, 'treningu', 'treningów', 'treningów')}` : '';
  const goalText = b.dir === 'down' ? 'Cel: redukcja' : b.dir === 'up' ? 'Cel: masa' : '';
  const down = [...st.lifts].sort((a, x) => a.kg - x.kg)[0];
  const up = [...st.lifts].sort((a, x) => x.kg - a.kg)[0];

  if (st.pct == null && attPct == null && wd == null) return { ...base, signal: 'nodata', reason: 'Za mało treningów i pomiarów w tym okresie.', action: 'open' };

  // cofa się: siła wyraźnie w dół albo mało zrobionych treningów
  if ((st.pct != null && st.pct <= -0.02) || (attPct != null && attPct < 0.65 && s.att.planned >= 4)) {
    const bits: string[] = [];
    if (st.pct != null && st.pct <= -0.02) bits.push(down && down.kg < 0 ? `${down.name} spadło o ${kgPl(Math.abs(down.kg))} kg` : 'Ciężary spadają');
    if (attPct != null && attPct < 0.8) bits.push(s.missed && s.missed.count >= 2 ? `opuszcza ${dayPlural(s.missed.name)}, ${attText}` : attText);
    let reason = cap(bits.join(', ')) + '.';
    if (weightTone === 'bad' && goalText) reason += ` ${goalText}, masa ${wd! > 0 ? 'w górę' : 'w dół'}.`;
    return { ...base, signal: 'back', reason, action: attPct != null && attPct < 0.55 ? 'call' : 'write' };
  }
  // stoi: siła bez zmian albo masa stoi mimo celu
  const flatStrength = st.pct != null && Math.abs(st.pct) < 0.02 && daysBetween(s.from, s.to) >= 28;
  const flatBody = !!b.dir && wd != null && Math.abs(wd) < 0.5 && b.flatWeeks >= 4;
  if (flatStrength) {
    const names = st.lifts.filter((l) => l.kg === 0).slice(0, 2).map((l) => l.name);
    return { ...base, signal: 'flat', reason: `${names.length ? `${names.join(' i ')} bez zmian` : 'Ciężary bez zmian'}${attPct != null ? `, frekwencja ${attPct >= 0.8 ? 'dobra' : 'średnia'}` : ''}.`, action: 'plan' };
  }
  if (flatBody) return { ...base, signal: 'flat', reason: `${st.pct != null && st.pct > 0 ? 'Siła rośnie, masa' : 'Masa'} bez zmian od ${b.flatWeeks} tygodni. ${goalText}.`, action: 'food' };
  if (weightTone === 'bad' && Math.abs(wd!) >= 1) return { ...base, signal: 'flat', reason: `Masa ${signedPl(wd!)} kg. ${goalText}.`, action: 'food' };

  const bits: string[] = [];
  if (up && up.kg > 0) bits.push(`${up.name} ${signedPl(up.kg, 2)} kg`);
  if (attText) bits.push(attText);
  if (weightTone === 'ok') bits.push(`masa ${signedPl(wd!)} kg, jak w celu`);
  return { ...base, signal: 'forward', reason: bits.length ? cap(bits.join(', ')) + '.' : 'Wszystko zgodnie z planem.', action: 'open' };
}

const cap = (t: string) => t.charAt(0).toLocaleUpperCase('pl') + t.slice(1);
const dayPlural = (d: string) => ({ poniedziałek: 'poniedziałki', wtorek: 'wtorki', środa: 'środy', czwartek: 'czwartki', piątek: 'piątki', sobota: 'soboty', niedziela: 'niedziele' })[d] ?? d;

export const PEOPLE_SORTS = [
  ['react', 'od wymagających reakcji'],
  ['strength', 'siła'],
  ['weight', 'masa'],
  ['att', 'frekwencja'],
  ['name', 'alfabetycznie'],
] as const;
export type PeopleSort = (typeof PEOPLE_SORTS)[number][0];
const SIGNAL_ORDER: Record<Signal, number> = { back: 0, flat: 1, forward: 2, nodata: 3 };

export function sortPeople<T extends { name: string; row: PeopleRow }>(list: T[], by: PeopleSort): T[] {
  const nul = (v: number | null, d: number) => (v == null ? d : v);
  const cmp: Record<PeopleSort, (a: T, b: T) => number> = {
    react: (a, b) => SIGNAL_ORDER[a.row.signal] - SIGNAL_ORDER[b.row.signal] || nul(a.row.strengthPct, 9) - nul(b.row.strengthPct, 9),
    strength: (a, b) => nul(a.row.strengthPct, 9) - nul(b.row.strengthPct, 9),
    weight: (a, b) => nul(b.row.weightDelta, -99) - nul(a.row.weightDelta, -99),
    att: (a, b) => nul(a.row.attPct, 9) - nul(b.row.attPct, 9),
    name: () => 0,
  };
  return [...list].sort((a, b) => cmp[by](a, b) || a.name.localeCompare(b.name, 'pl'));
}
