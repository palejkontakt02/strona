/**
 * Ostrzeżenie o przeciążeniu (pulpit trenera): tydzień, w którym łączny ciężar przekracza średnią z 4 poprzednich
 * tygodni o więcej niż próg (domyślnie 25%), z gotową propozycją lżejszego tygodnia. Gdy osoba nie dźwiga
 * (bieg, treningi bez ciężaru), liczymy obciążenie: ocena trudności × minuty. To opis skoku, nie prognoza kontuzji.
 * Czyste funkcje, testy w overload.test.ts.
 */
import type { ISODate, TrainingSession } from '../domain';
import { addDays, daysBetween, weekStart } from './dates';
import { sessionLoad, tonnage } from './load';

export const OVERLOAD_DEFAULT = 0.25;
export const OVERLOAD_STEPS = [0.15, 0.25, 0.35, 0.5] as const;

export interface Overload {
  /** Poniedziałek tygodnia ze skokiem. */
  week: ISODate;
  value: number;
  /** Średnia z 4 poprzednich tygodni. */
  avg: number;
  /** 0,38 = +38%. */
  pct: number;
  unit: 'kg' | 'pkt';
  /** 4 poprzednie tygodnie i tydzień skoku (od najstarszego). */
  bars: { x: ISODate; y: number }[];
  /** Skąd skok, jednym zdaniem. */
  reason: string;
  /** Od kiedy proponowany lżejszy tydzień: poniedziałek po tygodniu skoku. */
  lighterFrom: ISODate;
  /** Liczba serii roboczych w tygodniu skoku i po −40%. */
  sets: number;
}

function weekSum(sessions: TrainingSession[], monday: ISODate, fn: (s: TrainingSession) => number): number {
  const end = addDays(monday, 6);
  return sessions.filter((s) => s.date >= monday && s.date <= end).reduce((a, s) => a + fn(s), 0);
}

function setsIn(sessions: TrainingSession[], monday: ISODate): number {
  const end = addDays(monday, 6);
  return sessions
    .filter((s) => s.date >= monday && s.date <= end)
    .reduce((a, s) => a + s.exercises.reduce((b, e) => b + (e.cardio ? 0 : e.setsLog?.length ? e.setsLog.filter((x) => !x.warmup && x.done !== false).length : Number(String(e.sets ?? '').match(/\d+/)?.[0] ?? 0)), 0), 0);
}

function checkWeek(sessions: TrainingSession[], monday: ISODate, threshold: number, fn: (s: TrainingSession) => number): { value: number; avg: number; pct: number; bars: { x: ISODate; y: number }[] } | null {
  const prev = [4, 3, 2, 1].map((i) => addDays(monday, -7 * i));
  const vals = prev.map((m) => weekSum(sessions, m, fn));
  if (vals.filter((v) => v > 0).length < 3) return null;
  // tygodnie sprzed pierwszego treningu nie zaniżają średniej
  const used = vals.slice(vals.findIndex((v) => v > 0));
  const avg = used.reduce((a, b) => a + b, 0) / used.length;
  const value = weekSum(sessions, monday, fn);
  if (!(avg > 0) || value / avg - 1 <= threshold) return null;
  return { value, avg, pct: value / avg - 1, bars: [...prev.map((x, i) => ({ x, y: vals[i] })), { x: monday, y: value }] };
}

/**
 * Skok w bieżącym tygodniu, a od poniedziałku do środy także w tygodniu właśnie zakończonym
 * (trener ma jeszcze czas ustawić lżejszy tydzień). Null, gdy skoku nie ma albo za mało historii.
 */
export function overload(sessions: TrainingSession[], today: ISODate, threshold = OVERLOAD_DEFAULT): Overload | null {
  const upTo = sessions.filter((s) => s.date && s.date <= today);
  const thisMon = weekStart(today);
  const weeks = daysBetween(thisMon, today) <= 2 ? [thisMon, addDays(thisMon, -7)] : [thisMon];
  const hasTon = upTo.some((s) => s.date >= addDays(thisMon, -35) && tonnage(s) > 0);
  const fn = hasTon ? tonnage : (s: TrainingSession) => sessionLoad(s) ?? 0;
  for (const week of weeks) {
    const r = checkWeek(upTo, week, threshold, fn);
    if (!r) continue;
    const end = addDays(week, 6);
    const inWeek = upTo.filter((s) => s.date >= week && s.date <= end);
    const prevCount = upTo.filter((s) => s.date >= addDays(week, -28) && s.date < week).length / 4;
    const bits: string[] = [];
    if (inWeek.length > Math.round(prevCount) && prevCount > 0) bits.push(`${inWeek.length} ${inWeek.length === 1 ? 'trening' : inWeek.length < 5 ? 'treningi' : 'treningów'} zamiast zwykłych ${Math.round(prevCount)}`);
    else bits.push('więcej serii albo wyższe ciężary przy tej samej liczbie treningów');
    const pain = Math.max(0, ...inWeek.flatMap((s) => [s.pain ?? 0, s.painNext?.level ?? 0]));
    if (pain >= 2) bits.push(`ból ${pain}/10`);
    const sleep = (list: TrainingSession[]) => {
      const v = list.map((s) => s.wellness?.sleep).filter((x): x is number => x != null);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const sNow = sleep(inWeek);
    const sBase = sleep(upTo.filter((s) => s.date >= addDays(week, -28) && s.date < week));
    if (sNow != null && sBase != null && sNow <= sBase - 0.5) bits.push('sen gorszy niż zwykle');
    const reason = bits.join(', ');
    return { week, ...r, unit: hasTon ? 'kg' : 'pkt', reason: reason.charAt(0).toLocaleUpperCase('pl') + reason.slice(1) + '.', lighterFrom: week === thisMon ? addDays(thisMon, 7) : thisMon, sets: setsIn(upTo, week) };
  }
  return null;
}

/** Klucz odłożonej karty („Zostaw plan”) w `client.reviewed`. */
export const overloadKey = (week: ISODate) => `overload:${week}`;

/** Szacowana objętość lżejszego tygodnia względem średniej: mniej serii (−40%), lżejszy ciężar (−15%) albo oba. */
export function lighterEstimate(avg: number, mode: 'sets' | 'load' | 'both'): number {
  const k = mode === 'sets' ? 0.6 : mode === 'load' ? 0.85 : 0.6 * 0.85;
  return Math.round((avg * k) / 100) * 100;
}
