/**
 * Odznaki za kamienie milowe (Postępy → Odznaki i ekran po treningu): liczba treningów, okrągły ciężar
 * w głównych ćwiczeniach, tygodnie bez przerwy. Zdobyte są pełne, kolejne pokazują, ile brakuje.
 * Progi treningów i serii tygodni: lib/progress.ts (`milestones`). Testy w badges.test.ts.
 */
import type { Absence, ISODate, TrainingSession } from '../domain';
import { plural } from '../format';
import { absentWeek } from './absence';
import { nextRound, roundCrossings } from './journey';
import { milestones } from './progress';
import { kgPl, liftDays, mainLifts } from './progressBase';

export interface Badge {
  id: string;
  /** Duża liczba na medalu i jednostka pod nią. */
  big: string;
  unit: 'tren.' | 'kg' | 'tyg.';
  title: string;
  /** Zdobyta: kiedy. */
  earned?: ISODate;
  /** Następna: „masz 53”, „brakuje 12,5 kg”, „jeszcze 14 tyg.”. */
  left?: string;
  /** Następna: 0–1, ile drogi za nami. */
  frac?: number;
  value?: number;
  target?: number;
}

export interface Badges {
  /** Od najnowszej. */
  earned: Badge[];
  next: Badge[];
  total: number;
  /** Następna, do której jest najbliżej. */
  nearest: Badge | null;
}

const streakTitle = (n: number) => (n === 26 ? 'Pół roku bez przerwy' : n === 52 ? 'Rok bez przerwy' : n === 104 ? 'Dwa lata bez przerwy' : `${n} ${plural(n, 'tydzień', 'tygodnie', 'tygodni')} bez przerwy`);
const sessTitle = (n: number) => `${n} ${plural(n, 'trening', 'treningi', 'treningów')}`;

export function badges(sessions: TrainingSession[], today: ISODate, absences?: Absence[]): Badges {
  const upTo = sessions.filter((s) => s.date && s.date <= today);
  const m = milestones(upTo, today, absences?.length ? absentWeek(absences) : undefined);
  const earned: Badge[] = [];
  const next: Badge[] = [];
  for (const a of m.achieved) {
    if (a.kind === 'sessions') earned.push({ id: `s${a.target}`, big: String(a.target), unit: 'tren.', title: sessTitle(a.target), earned: a.date });
    if (a.kind === 'streak') earned.push({ id: `w${a.target}`, big: String(a.target), unit: 'tyg.', title: streakTitle(a.target), earned: a.date });
  }
  for (const n of m.next) {
    if (n.kind === 'sessions') next.push({ id: `s${n.target}`, big: String(n.target), unit: 'tren.', title: sessTitle(n.target), left: `masz ${Math.floor(n.value)}`, frac: Math.min(1, n.value / n.target), value: Math.floor(n.value), target: n.target });
    if (n.kind === 'streak') next.push({ id: `w${n.target}`, big: String(n.target), unit: 'tyg.', title: streakTitle(n.target), left: `jeszcze ${n.target - n.value} tyg.`, frac: Math.min(1, n.value / n.target), value: n.value, target: n.target });
  }
  for (const name of mainLifts(upTo, today, 3)) {
    const days = liftDays(upTo, name);
    const key = name.toLocaleLowerCase('pl');
    // zdobyte: dwa najwyższe progi z każdego ćwiczenia
    for (const c of roundCrossings(days).slice(-2)) earned.push({ id: `l:${key}:${c.target}`, big: String(c.target), unit: 'kg', title: `${name} ${c.target} kg`, earned: c.date });
    const max = days.reduce((a, d) => Math.max(a, d.load), 0);
    const first = days[0]?.load ?? 0;
    const t = nextRound(max);
    if (t && max > 0) next.push({ id: `l:${key}:${t}`, big: String(t), unit: 'kg', title: `${name} ${t} kg`, left: `brakuje ${kgPl(Math.round((t - max) * 100) / 100)} kg`, frac: t > first ? Math.max(0, Math.min(1, (max - first) / (t - first))) : 0, value: max, target: t });
  }
  earned.sort((a, b) => b.earned!.localeCompare(a.earned!) || a.id.localeCompare(b.id));
  const nearest = next.length ? [...next].sort((a, b) => (b.frac ?? 0) - (a.frac ?? 0))[0] : null;
  return { earned, next, total: earned.length + next.length, nearest };
}

/** Odznaki zdobyte dzięki treningowi `sessionId` (nie było ich bez niego). */
export function newBadges(sessions: TrainingSession[], sessionId: string, today: ISODate, absences?: Absence[]): Badge[] {
  const s = sessions.find((x) => x.id === sessionId);
  if (!s) return [];
  const before = new Set(badges(sessions.filter((x) => x.id !== sessionId), today, absences).earned.map((b) => b.id));
  return badges(sessions, today, absences).earned.filter((b) => !before.has(b.id) && b.earned === s.date);
}
