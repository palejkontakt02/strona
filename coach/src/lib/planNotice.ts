/**
 * „Co się zmieniło w planie”: poprawki trenera zebrane w jedną kartę nad planem podopiecznego, z jednym powodem.
 * Karta leży w planie (`plan.notice`), a „Jasne” zapisuje jej id na koncie podopiecznego (`client.uiPrefs, „planNotice”`).
 * Kolejne poprawki, zanim podopieczny kliknie „Jasne”, dopisują się do tej samej karty.
 */
import type { ISODate, Plan, PlanExercise, PlanWorkout } from '../domain';
import { plural, uid } from '../format';
import { weekStart } from './dates';
import { workoutDate } from './plan';
import { isTimed } from './run';

/** Ćwiczenie w skrócie: tyle, ile trzeba do zdania „3 serie zamiast 4”. */
export interface NoticeSnap {
  name: string;
  sets: number;
  reps: string;
  load: string;
  rpe: string;
  rest: string;
  timed?: boolean;
}

export interface NoticeRow {
  /** Trening („A”) i ćwiczenie — jedna zmiana w kilku tygodniach to jeden wiersz. */
  key: string;
  unit: string;
  name: string;
  from: NoticeSnap | null;
  to: NoticeSnap | null;
  /** Inny dzień treningu: „czwartek, wcześniej środa”. */
  day?: { from: string; to: string };
  /** Ćwiczenia planu, których dotyczy wiersz (kropki na liście). */
  ids: string[];
}

export interface PlanNotice {
  id: string;
  day: ISODate;
  at: string;
  why?: string;
  rows: NoticeRow[];
}

const DAYS = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
const nf = (s: string) => s.trim().replace('.', ',');
const uniq = (v: string[]) => [...new Set(v.map((x) => x.trim()).filter(Boolean))].join(' / ');

function snap(e: PlanExercise): NoticeSnap {
  const work = e.groups.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa');
  const g = work.length ? work : e.groups;
  return {
    name: e.name.trim(),
    sets: g.reduce((a, x) => a + Math.max(1, parseInt(x.sets || '1', 10) || 1), 0),
    reps: uniq(g.map((x) => x.reps)),
    load: uniq(g.map((x) => x.load)),
    rpe: uniq(g.map((x) => x.rpe)),
    rest: (e.rest ?? '').trim(),
    ...(e.cardio || isTimed(e) ? { timed: true } : {}),
  };
}
const same = (a: NoticeSnap | null, b: NoticeSnap | null) => JSON.stringify(a) === JSON.stringify(b);

/** Zmiany widoczne dla podopiecznego (treningi od dziś w górę). Nowe tygodnie to ciąg dalszy planu, nie zmiana. */
export function planChanges(before: Plan, after: Plan, today: ISODate, /** Jednostki zrobione w bieżącym przejściu planu. */ done: ReadonlySet<string> = new Set()): NoticeRow[] {
  // zaległy trening z tego tygodnia można jeszcze zrobić, więc jego zmiana też się liczy; gdy wszystkie daty planu
  // już minęły, podopieczny idzie nim dalej po kolei i liczy się każdy trening, którego nie zrobił
  const monday = weekStart(today);
  const over = !after.weeks.some((w, wi) => w.workouts.some((k) => (workoutDate(after, wi, k) ?? monday) >= monday));
  const old = new Map(before.weeks.flatMap((w) => w.workouts.map((k) => [k.id, k] as const)));
  const oldWeeks = new Set(before.weeks.map((w) => w.id));
  const rows = new Map<string, NoticeRow>();
  const add = (r: NoticeRow) => {
    const cur = rows.get(r.key);
    if (cur) cur.ids.push(...r.ids);
    else rows.set(r.key, r);
  };
  const ex = (k: PlanWorkout) => k.exercises.filter((e) => e.name.trim());
  const past = (p: Plan, wi: number, k: PlanWorkout) => {
    const d = workoutDate(p, wi, k);
    return done.has(k.id) || (!over && !!d && d < monday);
  };
  after.weeks.forEach((w, wi) => {
    if (!oldWeeks.has(w.id)) return;
    for (const k of w.workouts) {
      if (past(after, wi, k)) continue;
      const o = old.get(k.id);
      const unit = k.name.trim() || 'Trening';
      if (o && !k.date && !o.date && k.day && o.day && k.day !== o.day) add({ key: `day|${unit}`, unit, name: unit, from: null, to: null, day: { from: DAYS[o.day - 1], to: DAYS[k.day - 1] }, ids: [] });
      const was = new Map((o ? ex(o) : []).map((e) => [e.id, e] as const));
      for (const e of ex(k)) {
        const a = was.get(e.id);
        was.delete(e.id);
        const from = a ? snap(a) : null;
        const to = snap(e);
        if (!same(from, to)) add({ key: `${unit}|${(from?.name ?? to.name).toLowerCase()}`, unit, name: to.name, from, to, ids: [e.id] });
      }
      for (const e of was.values()) add({ key: `${unit}|${e.name.trim().toLowerCase()}`, unit, name: e.name.trim(), from: snap(e), to: null, ids: [] });
    }
  });
  return [...rows.values()];
}

/**
 * Nowa karta z poprzednią, której podopieczny jeszcze nie zamknął: zostaje pierwsze „było”, a „jest” jest z ostatniej
 * zmiany; zmiana cofnięta do stanu początkowego znika.
 */
export function mergeRows(prev: NoticeRow[], next: NoticeRow[], onlyKnown = false): NoticeRow[] {
  const out = prev.map((r) => ({ ...r }));
  for (const n of next) {
    const i = out.findIndex((r) => r.key === n.key || (!!r.to && !!n.from && r.unit === n.unit && r.to.name.toLowerCase() === n.from.name.toLowerCase()));
    if (i < 0) {
      if (!onlyKnown) out.push(n);
      continue;
    }
    const o = out[i];
    out[i] = { ...o, name: n.to?.name ?? o.from?.name ?? n.name, to: n.to, ...(n.day ? { day: { from: o.day?.from ?? n.day.from, to: n.day.to } } : {}), ids: n.ids.length || !n.to ? n.ids : o.ids };
  }
  return out.filter((r) => (r.day ? r.day.from !== r.day.to : !same(r.from, r.to)));
}

/** Karta po zapisie planu. `silent` — „Zmień bez informowania”: nic nowego, ale otwarta karta mówi prawdę. */
export function nextNotice(prev: PlanNotice | undefined, seenId: string | undefined, rows: NoticeRow[], why: string, today: ISODate, silent = false, now = new Date().toISOString()): PlanNotice | undefined {
  const open = prev && prev.id !== seenId ? prev : undefined;
  if (silent) {
    if (!open) return prev;
    const r = mergeRows(open.rows, rows, true);
    return r.length ? { ...open, rows: r } : undefined;
  }
  const merged = mergeRows(open?.rows ?? [], rows).slice(0, 40);
  if (!merged.length) return undefined;
  return { id: uid(), day: today, at: now, ...(why.trim() ? { why: why.trim().slice(0, 300) } : {}), rows: merged };
}

const setsW = (n: number) => `${n} ${plural(n, 'seria', 'serie', 'serii')}`;
const repsW = (s: NoticeSnap) => (/^\d+$/.test(s.reps) ? (s.timed ? `${s.reps} s` : s.reps) : s.reps || 'bez liczby');
const kgW = (v: string) => (!v ? 'bez ciężaru' : /^[\d.,]+$/.test(v) ? `${nf(v)} kg` : nf(v));

/** Zmiana jednym zdaniem: „3 serie zamiast 4”, „nowe, 3 serie po 10”, „40 s zamiast 30 s”. */
export function noticeText(r: NoticeRow): string {
  if (r.day) return `${r.day.to}, wcześniej ${r.day.from}`;
  const { from: a, to: b } = r;
  if (!b) return 'już bez tego ćwiczenia';
  if (!a) return `nowe, ${setsW(b.sets)}${b.reps ? ` po ${repsW(b)}` : ''}`;
  const p: string[] = [];
  if (a.name.toLowerCase() !== b.name.toLowerCase()) p.push(`zamiast: ${a.name}`);
  if (a.sets !== b.sets) p.push(`${setsW(b.sets)} zamiast ${a.sets}`);
  if (a.reps !== b.reps) p.push(`${repsW(b)}${/^\d+$/.test(b.reps) && !b.timed ? ` ${plural(Number(b.reps), 'powtórzenie', 'powtórzenia', 'powtórzeń')}` : ''} zamiast ${repsW(a)}`);
  if (a.load !== b.load) p.push(`${kgW(b.load)} zamiast ${kgW(a.load)}`);
  if (a.rpe !== b.rpe) p.push(b.rpe ? `wysiłek ${nf(b.rpe)} na 10${a.rpe ? ` zamiast ${nf(a.rpe)}` : ''}` : 'bez podanego wysiłku');
  if (a.rest !== b.rest) p.push(b.rest ? `przerwa ${b.rest}${a.rest ? ` zamiast ${a.rest}` : ''}` : 'bez podanej przerwy');
  return p.slice(0, 3).join(', ') || 'drobna zmiana';
}

/** Klocki obok zdania: serie zostawione, dodane i zdjęte; przy zmianie czasu albo powtórzeń pasek. */
export function noticeBlocks(r: NoticeRow): { kind: 'sets'; keep: number; added: number; removed: number } | { kind: 'more' | 'less' } | null {
  if (r.day || !r.to) return r.to || r.day || !r.from ? null : { kind: 'sets', keep: 0, added: 0, removed: Math.min(6, r.from.sets) };
  const a = r.from && r.from.name.toLowerCase() === r.to.name.toLowerCase() ? r.from.sets : 0;
  const b = r.to.sets;
  if (a !== b) {
    const k = Math.min(a, b);
    const cap = Math.min(k, Math.max(0, 6 - Math.abs(a - b)));
    return { kind: 'sets', keep: cap, added: Math.min(6, Math.max(0, b - a)), removed: Math.min(6, Math.max(0, a - b)) };
  }
  const n = (v: string) => parseFloat(v.replace(',', '.'));
  for (const f of ['reps', 'load'] as const) {
    const x = n(r.from![f]);
    const y = n(r.to[f]);
    if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return { kind: y > x ? 'more' : 'less' };
  }
  return null;
}

const WORDS = ['', 'jedna', 'dwie', 'trzy', 'cztery'];
export const noticeTitle = (n: number): string => (n === 1 ? 'Zmieniła się jedna rzecz' : n <= 4 ? `Zmieniły się ${WORDS[n]} rzeczy` : `Zmieniło się ${n} rzeczy`);

/** Karta do pokazania: aktywny plan, niezamknięta przez „Jasne”. */
export const openNotice = (plan: Pick<Plan, 'notice'> | null | undefined, seenId: string | undefined): PlanNotice | null => {
  const n = plan?.notice;
  return n && n.rows?.length && n.id !== seenId ? n : null;
};
