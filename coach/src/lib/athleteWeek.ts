import type { Appointment, Client, ISODate, Plan, TrainingSession } from '../domain';
import { weekCount } from './adherence';
import { addDays, weekStart } from './dates';
import { dayProgress } from './habits';
import { tonnage } from './load';
import { workoutDate } from './plan';
import { records } from './strength';

/*
 * Podsumowanie tygodnia podopiecznego (karta w niedzielę na ekranie Dziś): co zrobione, rekord tygodnia,
 * jedno zdanie od trenera („Zdanie na niedzielę”, `client.weekNotes`) i to, co przed nim w kolejnym tygodniu.
 */

export interface AthleteWeek {
  from: ISODate;
  to: ISODate;
  done: number;
  goal: number;
  minutes: number;
  /** Podniesione kilogramy (suma serii roboczych). */
  kg: number;
  habits: { done: number; total: number } | null;
  record?: { name: string; load: string; reps: string };
  /** Średni wysiłek (sRPE) z treningów tygodnia. */
  effort?: number;
  note?: string;
  /** Tydzień planu, np. 6 z 8. */
  planWeek?: { n: number; total: number };
  ahead: { date: ISODate; name: string; time?: string }[];
}

const kg = (v: unknown) => String(v ?? '').replace('.', ',');
export const isSunday = (today: ISODate) => new Date(today + 'T12:00:00').getDay() === 0;
export const weekNoteOf = (c: Pick<Client, 'weekNotes'>, week: ISODate) => (c.weekNotes ?? []).find((n) => n.week === week)?.text;

/** `sessions`, `plans`, `appts` — tylko tego podopiecznego. */
export function athleteWeek(client: Client, sessions: TrainingSession[], plans: Plan[], appts: Appointment[], today: ISODate): AthleteWeek {
  const from = weekStart(today);
  const to = addDays(from, 6);
  const inWeek = sessions.filter((s) => s.date >= from && s.date <= to);
  const wc = weekCount(plans, sessions, from);
  const goal = wc.planned || client.daysPerWeek || inWeek.length;
  let hDone = 0;
  let hTotal = 0;
  for (let d = from; d <= to && d <= today; d = addDays(d, 1)) {
    const p = dayProgress(client.habits, client.habitLog, d);
    if (p.total > 0) {
      hTotal++;
      if (p.done >= p.total) hDone++;
    }
  }
  const rec = records(sessions)
    .filter((r) => r.date >= from && r.date <= to)
    .sort((a, b) => b.gain - a.gain)[0];
  const efforts = inWeek.map((s) => s.srpe).filter((x): x is number => typeof x === 'number');
  const nFrom = addDays(from, 7);
  const nTo = addDays(from, 13);
  const ahead: AthleteWeek['ahead'] = [];
  let planWeek: AthleteWeek['planWeek'];
  for (const p of plans.filter((x) => x.active && !x.template && !x.extra)) {
    p.weeks.forEach((w, wi) => {
      for (const k of w.workouts) {
        if (!k.exercises.some((e) => e.name.trim()) || k.skipped) continue;
        const d = workoutDate(p, wi, k);
        if (d && d >= from && d <= to && !p.parallel) planWeek = { n: wi + 1, total: p.weeks.length };
        if (d && d >= nFrom && d <= nTo) ahead.push({ date: d, name: k.name });
      }
    });
  }
  for (const a of appts.filter((x) => x.status === 'planned' && !x.kind && x.date >= nFrom && x.date <= nTo)) {
    const same = ahead.find((x) => x.date === a.date && !x.time);
    if (same) same.time = a.time;
    else ahead.push({ date: a.date, name: 'Trening z trenerem', time: a.time });
  }
  ahead.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  return {
    from,
    to,
    done: wc.planned ? Math.min(goal, wc.done + wc.extra) : inWeek.length,
    goal,
    minutes: inWeek.reduce((a, s) => a + (s.duration || 0), 0),
    kg: Math.round(inWeek.reduce((a, s) => a + tonnage(s), 0)),
    habits: hTotal ? { done: hDone, total: hTotal } : null,
    record: rec ? { name: rec.name, load: kg(rec.load), reps: kg(rec.reps) } : undefined,
    effort: efforts.length ? Math.round((efforts.reduce((a, b) => a + b, 0) / efforts.length) * 10) / 10 : undefined,
    note: weekNoteOf(client, from),
    planWeek,
    ahead: ahead.slice(0, 6),
  };
}

/** 171 → „2 h 51”, 45 → „45 min”. */
export const fmtGymTime = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`);
/** 21 400 → „21,4 t”, 800 → „800 kg”. */
export const fmtLifted = (kgSum: number) => (kgSum >= 1000 ? `${(Math.round(kgSum / 100) / 10).toLocaleString('pl-PL')} t` : `${kgSum} kg`);

/** Trener: skrót tygodnia osoby do listy „Zdanie na niedzielę”. */
export function weekFacts(w: AthleteWeek): string {
  return [w.record ? `rekord: ${w.record.name}` : '', w.effort != null ? `wysiłek średnio ${String(w.effort).replace('.', ',')}/10` : '', w.goal > w.done && w.goal ? `opuszczone: ${w.goal - w.done}` : ''].filter(Boolean).join(' · ');
}

/** Gotowe podpowiedzi zdania (trener może zmienić przed zapisem). */
export function noteHints(w: AthleteWeek): { label: string; text: string }[] {
  const full = w.goal > 0 && w.done >= w.goal;
  return [
    { label: 'Tak trzymaj', text: full ? 'Dobry tydzień, wszystko zrobione. Tak trzymaj.' : 'Dobra robota w tym tygodniu. Tak trzymaj.' },
    { label: 'Dokładamy ciężar', text: w.record ? `Brawo za rekord (${w.record.name}). W przyszłym tygodniu dokładamy ciężar.` : 'Idzie równo. W przyszłym tygodniu dokładamy ciężar.' },
    { label: 'Odpocznij', text: full ? 'Mocny tydzień. Odpocznij w weekend, w poniedziałek wracamy.' : 'Ten tydzień był trudniejszy. Odpocznij, w poniedziałek zaczynamy od nowa.' },
  ];
}

/** Zapis zdania trenera: jedno na tydzień, najwyżej 12 ostatnich; pusty tekst usuwa. */
export function withWeekNote(c: Pick<Client, 'weekNotes'>, week: ISODate, text: string, now = new Date()): NonNullable<Client['weekNotes']> {
  const rest = (c.weekNotes ?? []).filter((n) => n.week !== week);
  const t = text.trim().slice(0, 300);
  return (t ? [...rest, { week, text: t, at: now.toISOString() }] : rest).sort((a, b) => a.week.localeCompare(b.week)).slice(-12);
}
