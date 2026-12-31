import type { Appointment, Checkin, ClinicalNote, TrainingSession } from '../domain';
import { lastSummary } from './liveCoach';
import { painSummary } from './painMap';
import { WELLNESS_ITEMS } from './wellness';

/**
 * Karta „Przed treningiem” (dziesięć sekund czytania zamiast szukania po zakładkach) i gotowa wiadomość
 * do podopiecznego po treningu. Czyste funkcje (testy: preWorkout.test.ts).
 */

export interface PreWorkout {
  /** Dzisiejsze samopoczucie z porannej ankiety (skala 1–5). */
  wellness: { label: string; value: number }[];
  /** Ostatni zgłoszony ból od 3/10 (do 30 dni wstecz). */
  pain: { level: number; date: string; where: string; ex?: string } | null;
  /** Poprzednie wykonanie tego samego treningu. */
  prev: { date: string; rows: { name: string; text: string }[]; more: number } | null;
  /** Uwaga trenera z ostatniego razu (notatka po treningu albo notatki z zapisu). */
  note: { text: string; date: string } | null;
}

export function preWorkout(input: {
  clientId: string;
  checkins: Checkin[];
  sessions: TrainingSession[];
  visits?: ClinicalNote[];
  run: { planId?: string; workoutId?: string; name: string; date: string };
  today: string;
}): PreWorkout {
  const { run, today } = input;
  const mine = input.sessions.filter((s) => s.clientId === input.clientId && s.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  const check = input.checkins.find((c) => c.date === today);
  const wellness = check ? WELLNESS_ITEMS.map(([k, label]) => ({ label: label.toLowerCase(), value: check[k] })).filter((x): x is { label: string; value: number } => x.value != null) : [];
  const from = new Date(new Date(`${today}T12:00:00`).getTime() - 30 * 86400000).toISOString().slice(0, 10);
  const hurt = mine.find((s) => s.date >= from && ((s.pain ?? 0) >= 3 || s.stoppedForPain));
  const pain = hurt
    ? { level: hurt.stoppedForPain?.level ?? hurt.pain ?? 0, date: hurt.date, where: painSummary(hurt.stoppedForPain?.spots ?? hurt.painMap), ex: hurt.stoppedForPain?.exName }
    : null;
  // najświeższe wykonanie tej jednostki: to samo id, ta sama nazwa w tym planie albo ta sama nazwa treningu
  const key = norm(run.name);
  const prevS = mine.find((x) => x.date <= run.date && ((!!run.workoutId && x.workoutId === run.workoutId) || (!!key && norm(x.workoutName ?? '') === key && (!run.planId || !x.planId || x.planId === run.planId))));
  const rowsAll = (prevS?.exercises ?? []).map((e) => ({ name: e.name, text: e.setsLog?.length ? lastSummary(e.setsLog) : [e.sets && e.reps ? `${e.sets} × ${e.reps}` : '', e.load ? `${String(e.load).replace('.', ',')} kg` : ''].filter(Boolean).join(' × ') })).filter((r) => r.text);
  const prev = prevS && rowsAll.length ? { date: prevS.date, rows: rowsAll.slice(0, 4), more: Math.max(0, rowsAll.length - 4) } : null;
  // uwaga: najpierw notatka po poprzednim wykonaniu tego treningu, potem najnowsza notatka po treningu, na końcu notatki z zapisu
  const after = (input.visits ?? []).filter((v) => v.after && v.text.trim() && v.date <= today).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const own = prevS ? after.find((v) => v.sessionId === prevS.id) : undefined;
  const note = own
    ? { text: own.text.trim(), date: own.date }
    : prevS?.notes?.trim()
      ? { text: prevS.notes.trim(), date: prevS.date }
      : after[0]
        ? { text: after[0].text.trim(), date: after[0].date }
        : null;
  return { wellness, pain, prev, note };
}

/* ---------- wiadomość po treningu ---------- */

const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
const DAY_ACC = ['w niedzielę', 'w poniedziałek', 'we wtorek', 'w środę', 'w czwartek', 'w piątek', 'w sobotę'];
const MONTH_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const COUNT = ['', 'Rekord', 'Dwa rekordy', 'Trzy rekordy', 'Cztery rekordy'];

/** „w poniedziałek 28 grudnia o 17:00”. */
export function visitWhen(a: Pick<Appointment, 'date' | 'time'>, today?: string): string {
  const d = new Date(`${a.date}T12:00:00`);
  const day = today && a.date === today ? 'dziś' : `${DAY_ACC[d.getDay()]} ${d.getDate()} ${MONTH_GEN[d.getMonth()]}`;
  return `${day} o ${a.time}`;
}

const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** Gotowa wiadomość do podopiecznego: pochwała, rekordy (do trzech z nazwy) i następna wizyta. Trener może ją poprawić. */
export function coachMessage(input: { first: string; records: { name: string; text: string }[]; next?: Pick<Appointment, 'date' | 'time'>; today?: string; done?: number; total?: number }): string {
  const { first, records, next } = input;
  const out = [`Dobra robota${first ? `, ${first}` : ''}.`];
  if (records.length) {
    const names = records.slice(0, 3).map((r) => `${lower(r.name)} ${r.text}`);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} i ${names[names.length - 1]}` : names[0];
    const head = COUNT[records.length] ?? `${records.length} rekordów`;
    out.push(`${head}: ${list}${records.length > 3 ? ` i jeszcze ${records.length - 3}` : ''}.`);
  } else if (input.total && input.done != null && input.done >= input.total) out.push('Cały plan na dziś zrobiony.');
  out.push(next ? `Widzimy się ${visitWhen(next, input.today)}.` : 'Do zobaczenia na następnym treningu.');
  return out.join(' ');
}
