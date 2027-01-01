import type { Appointment, Client, ISODate, PromiseTask, TrainerNotes } from '../domain';
import { plural } from '../format';
import { apptStart } from './appts';
import { addDays, todayISO } from './dates';

/** Godziny w tym pliku to godziny w Polsce (jak cała aplikacja): data i „GG:MM” → chwila, także w noc zmiany czasu. */
export const at = (date: ISODate, time: string): Date => apptStart({ date, time });
export const hm = (d: Date) => d.toLocaleTimeString('pl-PL', { hour: 'numeric', minute: '2-digit' });
const pad = (n: number) => String(n).padStart(2, '0');

/* ---------- 180 „Wyślij jutro rano” ---------- */

/** Serwer zagląda co 5 minut, więc godzina zawsze w krokach po 5 (w górę). */
export function round5(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const t = Math.min(23 * 60 + 55, Math.ceil((h * 60 + m) / 5) * 5);
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

/** „Rano”: jutro, a po północy (do 5:00) jeszcze ten sam dzień. */
export function morningDay(now = new Date()): ISODate {
  const today = todayISO(now);
  return now.getHours() < 5 ? today : addDays(today, 1);
}

/** „jutro, 7:30” / „dziś, 7:30” / „sob., 12 gru, 7:30”. */
export function dueLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = todayISO(d);
  const today = todayISO(now);
  const t = hm(d);
  if (day === today) return `dziś, ${t}`;
  if (day === addDays(today, 1)) return `jutro, ${t}`;
  return `${d.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' })}, ${t}`;
}

/* ---------- 182 „Odpisz później” ---------- */

export interface LaterOption {
  at: string;
  time: string;
  title: string;
  hint: string;
}

export function laterOptions(appointments: Appointment[], now = new Date()): LaterOption[] {
  const today = todayISO(now);
  const tomorrow = addDays(today, 1);
  const of = (d: ISODate) => appointments.filter((a) => a.date === d && a.status === 'planned' && /^\d{1,2}:\d{2}$/.test(a.time));
  const out: LaterOption[] = [];
  const add = (d: Date, title: string, hint: string) => {
    if (d.getTime() > now.getTime() + 5 * 60_000 && !out.some((o) => Math.abs(Date.parse(o.at) - d.getTime()) < 20 * 60_000)) out.push({ at: d.toISOString(), time: hm(d), title, hint });
  };
  const ends = of(today).map((a) => at(a.date, a.time).getTime() + (a.duration || 60) * 60_000);
  if (ends.length) {
    const end = Math.max(...ends);
    add(new Date(end + 15 * 60_000), 'Po treningach', `ostatni kończysz o ${hm(new Date(end))}`);
  }
  add(at(today, '21:30'), 'Wieczorem', 'na spokojnie');
  const first = of(tomorrow).map((a) => at(a.date, a.time).getTime()).sort((a, b) => a - b)[0];
  if (first) add(new Date(Math.max(first - 30 * 60_000, at(tomorrow, '05:00').getTime())), 'Jutro', 'przed pierwszą wizytą');
  else add(at(tomorrow, '08:00'), 'Jutro', 'rano, bez wizyt');
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** Odłożona rozmowa: czeka jeszcze („later”), pora odpisać („due”), albo już nieaktualna (trener odpisał). */
export function laterState(tn: Pick<TrainerNotes, 'replyLater'> | undefined, c: Pick<Client, 'inbox' | 'replies'>, now = Date.now()): { state: 'later' | 'due'; at: string; since: string } | null {
  const r = tn?.replyLater;
  if (!r) return null;
  if ((c.replies ?? []).some((x) => !x.auto && !x.group && x.at > r.setAt)) return null;
  const msg = (c.inbox ?? []).find((n) => n.id === r.msgId && !n.hidden);
  if (!msg) return null;
  return { state: Date.parse(r.at) <= now ? 'due' : 'later', at: r.at, since: msg.at };
}

/** „czeka 5 godzin” (od wiadomości podopiecznego). */
export function waitingLabel(since: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(since)) / 60_000));
  if (min < 60) return `czeka ${Math.max(1, min)} ${plural(Math.max(1, min), 'minutę', 'minuty', 'minut')}`;
  const h = Math.round(min / 60);
  if (h < 48) return `czeka ${h} ${plural(h, 'godzinę', 'godziny', 'godzin')}`;
  const d = Math.round(h / 24);
  return `czeka ${d} ${plural(d, 'dzień', 'dni', 'dni')}`;
}

/* ---------- 184 „Obiecane” ---------- */

/** Otwarte zadania na dziś i zaległe (zaległe na górze), najwyżej `days` dni naprzód. Zrobione dziś zostają do końca dnia. */
export function promisesFor(notes: TrainerNotes[], clients: Pick<Client, 'id' | 'name'>[], today: ISODate, days = 0): { c: Pick<Client, 'id' | 'name'>; p: PromiseTask; late: boolean }[] {
  const by = new Map(clients.map((c) => [c.id, c]));
  return notes
    .flatMap((n) => (by.has(n.clientId) ? (n.promises ?? []).map((p) => ({ c: by.get(n.clientId)!, p, late: !p.doneAt && p.due < today })) : []))
    .filter(({ p }) => (p.doneAt ? todayISO(new Date(p.doneAt)) === today : p.due <= addDays(today, days)))
    .sort((a, b) => Number(!!a.p.doneAt) - Number(!!b.p.doneAt) || a.p.due.localeCompare(b.p.due) || a.p.at.localeCompare(b.p.at));
}

/** „miało być wczoraj” / „miało być w środę” / „miało być 3 gru”. */
export function lateLabel(due: ISODate, today: ISODate): string {
  if (due === addDays(today, -1)) return 'miało być wczoraj';
  const d = new Date(`${due}T12:00:00`);
  const DOW = ['w niedzielę', 'w poniedziałek', 'we wtorek', 'w środę', 'w czwartek', 'w piątek', 'w sobotę'];
  return due > addDays(today, -7) ? `miało być ${DOW[d.getDay()]}` : `miało być ${d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}`;
}

/** Chipy terminu: Dziś, Jutro, nazwa dnia za 2 dni. */
export function taskDays(today: ISODate): { date: ISODate; label: string }[] {
  const d2 = addDays(today, 2);
  const name = new Date(`${d2}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long' });
  return [
    { date: today, label: 'Dziś' },
    { date: addDays(today, 1), label: 'Jutro' },
    { date: d2, label: name[0].toUpperCase() + name.slice(1) },
  ];
}

/** Proponowany tytuł zadania: pierwsze zdanie, bez powitania; trener może zmienić. */
export function taskTitle(text: string): string {
  const s = text.replace(/\s+/g, ' ').trim().replace(/^(hej|cześć|czesc|dzień dobry|siema)[!,. ]+/i, '');
  const first = s.split(/(?<=[.!?])\s/)[0] ?? s;
  const t = first.length > 70 ? `${first.slice(0, 69).replace(/\s\S*$/, '')}…` : first;
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
