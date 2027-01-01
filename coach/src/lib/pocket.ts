import { workoutMinutes } from '../athlete/estimate';
import type { Db } from '../data/db';
import { plansOf, sessionsOf } from '../data/ops';
import type { Appointment, Client, ISODate } from '../domain';
import { fmtDay, nEx, fnum } from '../format';
import { workoutFor } from './closeDay';
import { reliableE1 } from './strength';
import { num } from './parse';

/** Cały dzień w kieszeni (213): dzisiejsze osoby i to, co z nich trzeba na sali. Bez kontaktu do bliskich. */
export interface PocketRow {
  appt: Appointment;
  client: Client;
}

export function pocketRows(db: Db, today: ISODate): PocketRow[] {
  return db.appointments
    .filter((a) => a.date === today && a.status !== 'cancel')
    .sort((a, b) => a.time.localeCompare(b.time))
    .flatMap((appt) => {
      const client = db.clients.find((c) => c.id === appt.clientId);
      return client ? [{ appt, client }] : [];
    });
}

export interface Fact {
  label: 'Dziś' | 'Ostatnio' | 'Uważaj';
  main: string;
  sub?: string;
}

const cut = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export function personFacts(db: Db, { appt, client }: PocketRow): Fact[] {
  const out: Fact[] = [];
  const ss = sessionsOf(db, client.id);
  if (appt.kind) out.push({ label: 'Dziś', main: appt.kind });
  else {
    const w = workoutFor(db, appt);
    const plan = w?.planId ? plansOf(db, client.id).find((p) => p.id === w.planId) : undefined;
    const min = w ? workoutMinutes(w.workout, ss, client.run, plan) : null;
    out.push(w ? { label: 'Dziś', main: w.workout.name, sub: [nEx(w.workout.exercises.filter((e) => e.name.trim()).length), min ? `ok. ${min} min` : ''].filter(Boolean).join(', ') } : { label: 'Dziś', main: 'Bez treningu w planie' });
  }
  const last = ss.filter((s) => s.date < appt.date).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (last) {
    let best: { text: string; e1: number } | null = null;
    for (const e of last.exercises)
      for (const x of e.setsLog ?? []) {
        const e1 = x.warmup || x.unit ? null : reliableE1(x.load, x.reps, x.rpe);
        const load = num(x.load);
        if (e1 && load && (!best || e1 > best.e1)) best = { e1, text: `${e.name} ${fnum(load)} kg × ${x.reps}` };
      }
    out.push({ label: 'Ostatnio', main: best?.text ?? (last.workoutName || 'Trening'), sub: fmtDay(last.date) });
  }
  const warn = (client.injuryLog ?? []).filter((i) => i.status !== 'wyleczony').map((i) => ({ main: [i.name, i.side].filter(Boolean).join(', '), sub: [i.note?.trim() ? cut(i.note.trim()) : i.status, i.returnDate && i.returnDate >= appt.date ? `do ${fmtDay(i.returnDate)}` : ''].filter(Boolean).join(', ') }));
  if (!warn.length && client.injuries?.trim()) warn.push({ main: cut(client.injuries.trim()), sub: 'z karty' });
  const contra = db.trainer_notes.find((n) => n.clientId === client.id)?.health?.contraindications?.trim();
  if (contra) warn.push({ main: cut(contra), sub: 'z wywiadu zdrowotnego' });
  if (last && (last.pain ?? 0) >= 3) warn.push({ main: `Ból ${last.pain}/10 na ostatnim treningu`, sub: fmtDay(last.date) });
  if (!warn.length) out.push({ label: 'Uważaj', main: 'Nic nie zgłoszono' });
  for (const w of warn) out.push({ label: 'Uważaj', ...w });
  return out;
}

/** „6:20”, „wczoraj, 18:40”, „9 sty, 18:40”. */
export function stateLabel(at: string | null, today: ISODate, yesterday: ISODate, day: (iso: string) => ISODate): string {
  if (!at) return '';
  const d = day(at);
  const t = new Date(at).toLocaleTimeString('pl-PL', { hour: 'numeric', minute: '2-digit' });
  return d === today ? t : d === yesterday ? `wczoraj, ${t}` : `${fmtDay(d)}, ${t}`;
}
