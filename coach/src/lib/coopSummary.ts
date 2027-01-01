import type { Client, ISODate, Measurement, ProgressPhoto, TrainingSession } from '../domain';
import { addDays, daysBetween, localDay } from './dates';
import { exerciseE1 } from './strength';
import { num } from './parse';
import { plural } from '../format';

/* Podsumowanie współpracy („było → jest”) przed końcem pakietu: treningi, rekordy, pomiary, zdjęcia. */

export type CoopPeriod = 'start' | '3m' | 'pkg';
export const COOP_PERIOD_LABEL: Record<CoopPeriod, string> = { start: 'Od startu', '3m': 'Ostatnie 3 miesiące', pkg: 'Od początku pakietu' };

/** Początek współpracy: data z profilu, potem dodanie do aplikacji, potem pierwszy trening. */
export function coopStart(client: Pick<Client, 'startDate' | 'createdAt'>, sessions: Pick<TrainingSession, 'date'>[]): ISODate | null {
  if (client.startDate) return client.startDate;
  if (client.createdAt) return localDay(client.createdAt);
  const first = sessions.map((s) => s.date).sort()[0];
  return first ?? null;
}

/** Data ostatnio kupionego pakietu (zwroty z ujemną liczbą sesji pomijane). */
export function packageStart(client: Pick<Client, 'payments'>): ISODate | null {
  const p = client.payments.filter((x) => x.type === 'pakiet' && (x.sessions ?? 0) > 0 && x.date).sort((a, b) => b.date.localeCompare(a.date))[0];
  return p?.date ?? null;
}

/** Początek wybranego okresu (null — brak danych, np. brak pakietu). */
export function periodFrom(kind: CoopPeriod, client: Client, sessions: TrainingSession[], today: ISODate): ISODate | null {
  if (kind === '3m') return addDays(today, -91);
  if (kind === 'pkg') return packageStart(client);
  return coopStart(client, sessions);
}

export interface LiftChange {
  name: string;
  /** Szacowany 1RM: pierwszy w okresie i najlepszy w okresie (kg, 0,1). */
  firstE1: number;
  bestE1: number;
  /** Najcięższa seria robocza: w pierwszym treningu i najlepsza w okresie (kg). */
  firstLoad?: number;
  bestLoad?: number;
  firstDate: ISODate;
  bestDate: ISODate;
  /** Ile treningów z tym ćwiczeniem w okresie. */
  count: number;
}

export type MeasureKey = 'weight' | 'waist' | 'hips' | 'chest' | 'arm' | 'thigh' | 'bf';
export const MEASURE_LABEL: Record<MeasureKey, { label: string; unit: string }> = {
  weight: { label: 'Waga', unit: 'kg' },
  waist: { label: 'Talia', unit: 'cm' },
  hips: { label: 'Biodra', unit: 'cm' },
  chest: { label: 'Klatka', unit: 'cm' },
  arm: { label: 'Ramię', unit: 'cm' },
  thigh: { label: 'Udo', unit: 'cm' },
  bf: { label: 'Tkanka tłuszczowa', unit: '%' },
};
const MEASURE_KEYS = Object.keys(MEASURE_LABEL) as MeasureKey[];

export interface MeasureChange {
  key: MeasureKey;
  label: string;
  unit: string;
  first: number;
  last: number;
  firstDate: ISODate;
  lastDate: ISODate;
}

export interface CoopSummary {
  from: ISODate;
  to: ISODate;
  /** Liczba tygodni okresu (min. 1). */
  weeks: number;
  sessions: number;
  /** Średnio treningów w tygodniu (0,1). */
  perWeek: number;
  lifts: LiftChange[];
  measures: MeasureChange[];
  /** Pierwsze i ostatnie zdjęcie tej samej pozy (gdy są co najmniej dwa różne dni). */
  photos?: { pose: ProgressPhoto['pose']; first: ProgressPhoto; last: ProgressPhoto };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

function maxWorkLoad(e: TrainingSession['exercises'][number]): number | undefined {
  const sets = (e.setsLog ?? []).filter((s) => !s.warmup && s.done !== false && !s.unit && !s.complex);
  const loads = sets.length ? sets.map((s) => num(s.load)) : [num(e.load)];
  const ok = loads.filter((v): v is number => v != null && v > 0);
  return ok.length ? Math.max(...ok) : undefined;
}

/** Główne ćwiczenia siłowe okresu (najczęściej z wiarygodnym e1RM, min. 2 treningi): pierwszy wynik → najlepszy. */
export function liftChanges(sessions: TrainingSession[], from: ISODate, to: ISODate, limit = 3): LiftChange[] {
  const asc = sessions.filter((s) => s.date >= from && s.date <= to).sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const by = new Map<string, LiftChange & { seen: Set<string> }>();
  for (const s of asc)
    for (const e of s.exercises) {
      if (e.cardio || e.timed) continue;
      const v = exerciseE1(e);
      if (v == null) continue;
      const load = maxWorkLoad(e);
      const cur = by.get(e.name);
      if (!cur) {
        by.set(e.name, { name: e.name, firstE1: r1(v), bestE1: r1(v), firstLoad: load, bestLoad: load, firstDate: s.date, bestDate: s.date, count: 1, seen: new Set([s.id]) });
        continue;
      }
      if (!cur.seen.has(s.id)) {
        cur.seen.add(s.id);
        cur.count++;
      }
      if (v > cur.bestE1) {
        cur.bestE1 = r1(v);
        cur.bestDate = s.date;
      }
      if (load != null && (cur.bestLoad == null || load > cur.bestLoad)) cur.bestLoad = load;
    }
  return [...by.values()]
    .filter((x) => x.count >= 2)
    .sort((a, b) => b.count - a.count || b.bestE1 - a.bestE1 || a.name.localeCompare(b.name, 'pl'))
    .slice(0, limit)
    .map(({ seen: _seen, ...x }) => x);
}

/** Pomiary trenera i widoczne pomiary podopiecznego, od najstarszego. */
export function allMeasurements(client: Pick<Client, 'measurements' | 'selfMeasurements'>): Measurement[] {
  return [...(client.measurements ?? []), ...(client.selfMeasurements ?? []).filter((m) => !m.hidden)].sort((a, b) => a.date.localeCompare(b.date));
}

/** Dla każdego wymiaru: pierwszy i ostatni pomiar w okresie (tylko gdy z dwóch różnych dni). */
export function measureChanges(list: Measurement[], from: ISODate, to: ISODate): MeasureChange[] {
  const inRange = list.filter((m) => m.date >= from && m.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const out: MeasureChange[] = [];
  for (const key of MEASURE_KEYS) {
    const with_ = inRange.filter((m) => typeof m[key] === 'number' && Number.isFinite(m[key]));
    if (with_.length < 2) continue;
    const a = with_[0];
    const b = with_[with_.length - 1];
    if (a.date === b.date) continue;
    out.push({ key, ...MEASURE_LABEL[key], first: a[key]!, last: b[key]!, firstDate: a.date, lastDate: b.date });
  }
  return out;
}

/** Pierwsze i ostatnie widoczne zdjęcie w okresie, w pozie z największą liczbą dni (najpierw przód). */
export function photoPair(photos: ProgressPhoto[] | undefined, from: ISODate, to: ISODate): CoopSummary['photos'] {
  const ok = (photos ?? []).filter((p) => !p.hidden && p.date >= from && p.date <= to);
  const poses: ProgressPhoto['pose'][] = ['przód', 'bok', 'tył', 'inne'];
  let pick: CoopSummary['photos'];
  let bestDays = 1;
  for (const pose of poses) {
    const list = ok.filter((p) => p.pose === pose).sort((a, b) => a.date.localeCompare(b.date) || (a.at || '').localeCompare(b.at || ''));
    const days = new Set(list.map((p) => p.date)).size;
    if (days > bestDays) {
      bestDays = days;
      pick = { pose, first: list[0], last: list[list.length - 1] };
    }
  }
  return pick;
}

export function coopSummary(client: Client, sessions: TrainingSession[], from: ISODate, today: ISODate): CoopSummary {
  const mine = sessions.filter((s) => s.clientId === client.id);
  const inRange = mine.filter((s) => s.date >= from && s.date <= today);
  const weeks = Math.max(1, Math.round(daysBetween(from, today) / 7));
  return {
    from,
    to: today,
    weeks,
    sessions: inRange.length,
    perWeek: r1(inRange.length / weeks),
    lifts: liftChanges(mine, from, today),
    measures: measureChanges(allMeasurements(client), from, today),
    photos: photoPair(client.progressPhotos, from, today),
  };
}

/* ---------- tekst do wysłania ---------- */

const n1 = (v: number) => String(r1(v)).replace('.', ',');
const dm = (iso: ISODate) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

function signed(v: number): string {
  const r = r1(v);
  if (r === 0) return 'bez zmian';
  return `${r > 0 ? '+' : '−'}${n1(Math.abs(r))}`;
}

/** Czytelny tekst podsumowania (wiadomość na czacie / do skopiowania). */
export function coopSummaryText(firstName: string, s: CoopSummary, proposal = ''): string {
  const lines: string[] = [];
  lines.push(`Cześć ${firstName}! Podsumowanie naszej współpracy od ${dm(s.from)} do ${dm(s.to)}:`);
  lines.push('');
  lines.push(`Treningi: ${s.sessions} ${plural(s.sessions, 'trening', 'treningi', 'treningów')} w ${s.weeks} ${plural(s.weeks, 'tydzień', 'tygodnie', 'tygodni')} (średnio ${n1(s.perWeek)} w tygodniu).`);
  if (s.lifts.length) {
    lines.push('');
    lines.push('Siła (szacowany maks. na 1 powtórzenie):');
    for (const l of s.lifts) {
      const load = l.firstLoad != null && l.bestLoad != null && l.bestLoad !== l.firstLoad ? `, najcięższa seria ${n1(l.firstLoad)} → ${n1(l.bestLoad)} kg` : '';
      lines.push(`- ${l.name}: ${n1(l.firstE1)} → ${n1(l.bestE1)} kg (${signed(l.bestE1 - l.firstE1)}${l.bestE1 !== l.firstE1 ? ' kg' : ''})${load}`);
    }
  }
  if (s.measures.length) {
    lines.push('');
    lines.push('Pomiary:');
    for (const m of s.measures) {
      const d = m.last - m.first;
      lines.push(`- ${m.label}: ${n1(m.first)} → ${n1(m.last)} ${m.unit} (${signed(d)}${r1(d) !== 0 ? ` ${m.unit}` : ''})`);
    }
  }
  const p = proposal.trim();
  if (p) {
    lines.push('');
    lines.push(`Propozycja kolejnego etapu: ${p}`);
  }
  lines.push('');
  lines.push('Dziękuję za wspólną pracę. Daj znać, co myślisz!');
  return lines.join('\n');
}
