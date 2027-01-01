/**
 * 155. Dwa nagrania tego samego ćwiczenia obok siebie. Początek ruchu w każdym filmie trener ustawia ręcznie,
 * a jeden suwak przewija oba od tego miejsca. Czyste funkcje, testy w nagrania.test.ts.
 */
import type { ISODate, SetLog, TrainingSession } from '../domain';
import { liftKey } from './progressBase';
import { workNo } from './setComments';

export interface PairClip {
  /** Odnośnik do nagrania jak w SetLog.video. */
  ref: string;
  date: ISODate;
  /** „70 kg, seria 3”. */
  label: string;
  /** Początek ruchu w sekundach. */
  start: number;
}
export interface VideoPair {
  ex: string;
  a: PairClip;
  b: PairClip;
  /** Wysokość przerywanej linii przez oba filmy (0 góra, 1 dół); brak = bez linii. */
  line?: number;
}

const kg = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
function label(sets: SetLog[], i: number): string {
  const n = workNo(sets, i);
  const x = sets[i];
  return [x.load != null && x.load > 0 ? `${kg(x.load)} kg` : '', n == null ? 'rozgrzewka' : `seria ${n}`].filter(Boolean).join(', ');
}
/** Nagrania ćwiczenia od najstarszego. */
export function clipsOf(sessions: TrainingSession[], name: string): PairClip[] {
  const key = liftKey(name);
  return [...sessions]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
    .flatMap((s) => s.exercises.filter((e) => liftKey(e.name) === key).flatMap((e) => (e.setsLog ?? []).flatMap((x, i) => (x.video ? [{ ref: x.video, date: s.date, label: label(e.setsLog!, i), start: 0 }] : []))));
}
/** Domyślna para: oglądane nagranie i najstarsze z innego dnia (a gdy go nie ma, dowolne inne). */
export function defaultPair(clips: PairClip[], current?: string): [PairClip, PairClip] | null {
  if (clips.length < 2) return null;
  const b = clips.find((c) => c.ref === current) ?? clips[clips.length - 1];
  const a = clips.find((c) => c.date !== b.date) ?? clips.find((c) => c.ref !== b.ref);
  if (!a) return null;
  return a.date <= b.date ? [a, b] : [b, a];
}
/** Wspólny odcinek: tyle sekund, ile od początku ruchu mają oba filmy. */
export function sharedLength(durA: number, startA: number, durB: number, startB: number): number {
  const v = Math.min(durA - startA, durB - startB);
  return Number.isFinite(v) ? Math.max(0, Math.round(v * 100) / 100) : 0;
}
export const clampStart = (v: number, dur: number) => Math.round(Math.min(Math.max(0, v), Math.max(0, (Number.isFinite(dur) ? dur : 0) - 0.2)) * 10) / 10;
export const fmtSec = (v: number) => `${v.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
export const pairText = (p: VideoPair) => `Porównanie nagrań: ${p.ex}, ${dm(p.a.date)} i ${dm(p.b.date)}.`;
const dm = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
/** „Kacper” → „Kacprowi”: tylko pewne odmiany, w innych razach „Wyślij: Imię”. */
export function sendTo(firstName: string): string {
  const n = firstName.trim();
  const fix: Record<string, string> = { Kacper: 'Kacprowi', Paweł: 'Pawłowi', Marek: 'Markowi', Tomek: 'Tomkowi', Jacek: 'Jackowi' };
  if (fix[n]) return `Wyślij ${fix[n]}`;
  if (/[iy]a$/.test(n) || /[^aeiouyąęó]a$/i.test(n)) {
    const soft: [RegExp, string][] = [[/ta$/, 'cie'], [/da$/, 'dzie'], [/ra$/, 'rze'], [/ła$/, 'le'], [/na$/, 'nie'], [/wa$/, 'wie'], [/ka$/, 'ce'], [/ga$/, 'dze'], [/la$/, 'li'], [/sia$/, 'si'], [/ia$/, 'ii'], [/ja$/, 'i']];
    const s = soft.find(([re]) => re.test(n));
    if (s) return `Wyślij ${n.replace(s[0], s[1])}`;
  }
  return /[bcdfghjklłmnprstwzżśćń]$/.test(n) && !/(ek|ec|eł)$/.test(n) ? `Wyślij ${n}owi` : `Wyślij: ${n}`;
}
