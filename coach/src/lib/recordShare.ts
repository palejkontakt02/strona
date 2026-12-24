import type { Client, ISODate, TrainingSession } from '../domain';
import { addDays, daysBetween } from './dates';
import { num } from './parse';
import { bestSet } from './strength';

/*
 * Grafika z rekordem na Instagram (trener, za zgodą podopiecznego): treść grafiki bez rysowania.
 * Rysowanie: athlete/recordCard.ts (canvas), podgląd i udostępnienie: views/client/RecordShareSheet.tsx.
 */

export interface RecordShare {
  exercise: string;
  date: ISODate;
  /** Ciężar najlepszej serii (kg). */
  load: number | null;
  reps: number | null;
  /** O ile więcej niż dotychczasowy najcięższy ciężar w tym ćwiczeniu (kg); null, gdy nie więcej. */
  diff: number | null;
  /** Najcięższy ciężar około pół roku wcześniej (albo na początku, jeśli ćwiczenie jest krócej). */
  then: { load: number; months: number } | null;
  firstName: string;
  /** Masa ciała z ostatniego pomiaru przed rekordem (kg). */
  bodyweight: number | null;
  fileBase: string;
}

export interface RecordToggles {
  name: boolean;
  weight: boolean;
  body: boolean;
}

export const DEFAULT_TOGGLES: RecordToggles = { name: true, weight: true, body: false };

/** Liczba po polsku: „102,5”, bez zbędnych zer. */
export const kg = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 2 });

const topLoad = (s: TrainingSession, name: string): number | null => {
  let best: number | null = null;
  for (const e of s.exercises) {
    if (e.name !== name) continue;
    const l = num(bestSet(e).load);
    if (l != null && l > 0 && (best == null || l > best)) best = l;
    for (const x of e.setsLog ?? []) {
      const v = x.warmup ? null : num(x.load);
      if (v != null && v > 0 && (best == null || v > best)) best = v;
    }
  }
  return best;
};

const maxUpTo = (sessions: TrainingSession[], name: string, pred: (s: TrainingSession) => boolean): number | null => {
  let best: number | null = null;
  for (const s of sessions) {
    if (!pred(s)) continue;
    const v = topLoad(s, name);
    if (v != null && (best == null || v > best)) best = v;
  }
  return best;
};

const slug = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

/** Treść grafiki dla rekordu `rec` (z listy rekordów: lib/strength.ts records()). */
export function recordShare(
  client: Pick<Client, 'name' | 'measurements'>,
  sessions: TrainingSession[],
  rec: { name: string; date: ISODate; load: unknown; reps: unknown },
): RecordShare {
  const name = rec.name;
  const load = num(rec.load);
  const reps = num(rec.reps);
  const before = maxUpTo(sessions, name, (s) => s.date < rec.date);
  const diff = load != null && before != null && load > before ? Math.round((load - before) * 100) / 100 : null;

  // pół roku wcześniej: najcięższy ciężar do tego dnia; gdy ćwiczenie jest młodsze, pierwszy zapis (co najmniej miesiąc wcześniej)
  const halfYear = addDays(rec.date, -182);
  let then: RecordShare['then'] = null;
  const old = maxUpTo(sessions, name, (s) => s.date <= halfYear);
  if (old != null) then = { load: old, months: 6 };
  else {
    const first = sessions
      .filter((s) => s.date < rec.date && topLoad(s, name) != null)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    const days = first ? daysBetween(first.date, rec.date) : 0;
    if (first && days >= 28) then = { load: topLoad(first, name)!, months: Math.max(1, Math.round(days / 30.44)) };
  }
  if (then && load != null && then.load >= load) then = null;

  const bw = [...(client.measurements ?? [])]
    .filter((m) => m.weight != null && m.weight > 0 && m.date <= rec.date)
    .sort((a, b) => a.date.localeCompare(b.date))
    .pop()?.weight;

  return {
    exercise: name,
    date: rec.date,
    load,
    reps,
    diff,
    then,
    firstName: client.name.trim().split(/\s+/)[0] ?? '',
    bodyweight: bw ?? null,
    fileBase: `rekord-${slug(name) || 'cwiczenie'}-${rec.date}`,
  };
}

const monthsAgo = (n: number) => (n === 1 ? 'miesiąc temu' : `${n} ${n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'miesiące' : 'miesięcy'} temu`);
const repsText = (n: number) => `${n} ${n === 1 ? 'powtórzenie' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'powtórzenia' : 'powtórzeń'}`;

export interface RecordLines {
  /** Imię nad nazwą ćwiczenia (opcjonalnie). */
  name?: string;
  exercise: string;
  big: string;
  unit?: string;
  reps?: string;
  /** Mały dopisek: „+2,5 kg · 6 miesięcy temu 95 kg”. */
  note?: string;
  /** Masa ciała: „masa ciała 82 kg · 1,22 × masa ciała”. */
  body?: string;
}

/** Teksty na grafice według przełączników (imię / ciężar / masa ciała). */
export function recordLines(d: RecordShare, t: RecordToggles): RecordLines {
  const out: RecordLines = { exercise: d.exercise.toUpperCase(), big: 'REKORD' };
  if (t.name && d.firstName) out.name = d.firstName;
  const ratio = d.load != null && d.bodyweight ? d.load / d.bodyweight : null;
  if (t.weight && d.load != null) {
    out.big = kg(d.load);
    out.unit = 'kg';
    const parts: string[] = [];
    if (d.diff) parts.push(`+${kg(d.diff)} kg`);
    if (d.then) parts.push(`${monthsAgo(d.then.months)} ${kg(d.then.load)} kg`);
    if (parts.length) out.note = parts.join(' · ');
    if (t.body && d.bodyweight) out.body = `masa ciała ${kg(d.bodyweight)} kg · ${ratio!.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} × masa ciała`;
  } else {
    if (t.body && ratio) out.big = ratio.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
    if (d.load != null && d.then) {
      const pct = Math.round(((d.load - d.then.load) / d.then.load) * 100);
      if (pct > 0) out.note = `+${pct}% w ${d.then.months === 1 ? 'miesiąc' : monthsAgo(d.then.months).replace(' temu', '')}`;
    }
  }
  const reps = d.reps != null && d.reps > 0 ? repsText(d.reps) : undefined;
  const byBody = !t.weight && t.body && !!ratio;
  out.reps = byBody ? ['× masa ciała', reps].filter(Boolean).join(' · ') : reps;
  return out;
}

/** Konto na Instagramie z profilu trenera: „@konto” (bez @ w zapisie, tylko dozwolone znaki). */
export function igHandle(raw: string | undefined | null): string | undefined {
  const s = (raw ?? '')
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/[/?#].*$/, '')
    .replace(/^@+/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(s) ? s : undefined;
}
