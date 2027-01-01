import type { Appointment, Client, ISODate, Plan, TrainingSession } from '../domain';
import { fmtZl } from './athletePay';
import { addDays, localDay } from './dates';
import { CONFIRM_PREFIX } from './payConfirm';
import { activePin } from './pin';

/*
 * Centrum powiadomień podopiecznego: jedna lista z tego, co już jest w danych (wiadomości, plan, wizyty, płatności,
 * ocena treningu, materiały). Nic nie jest wysyłane ani zapisywane w bazie; „przeczytane” pamięta ten telefon.
 */

export type NotifGroup = 'trener' | 'terminy' | 'inne';
export type NotifGo = 'trainer' | 'plan' | 'progress' | 'today';

export interface Notif {
  id: string;
  group: NotifGroup;
  title: string;
  text?: string;
  /** Kiedy (ISO z godziną). */
  at: string;
  go: NotifGo;
}

const DAYS_BACK = 21;
const dayAt = (d: ISODate, time = '08:00') => `${d}T${time}:00`;
const cut = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const fmtDay = (d: ISODate) => new Date(d + 'T12:00:00').toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'short' });

interface Input {
  plans: Plan[];
  sessions: TrainingSession[];
  appointments: Appointment[];
  trainerName?: string;
}

/** Lista powiadomień, od najnowszych. `data` — tylko dane tego podopiecznego. */
export function athleteNotifs(client: Client, data: Input, today: ISODate): Notif[] {
  const since = addDays(today, -DAYS_BACK);
  const who = data.trainerName?.trim().split(/\s+/)[0] || 'trenera';
  const out: Notif[] = [];
  for (const r of client.replies ?? []) {
    if (!r.at || localDay(r.at) < since) continue;
    const pay = r.text.startsWith(CONFIRM_PREFIX);
    out.push({ id: `msg:${r.id}`, group: 'trener', title: pay ? 'Potwierdzenie wpłaty' : `Wiadomość od ${who}`, text: cut(r.textAuto ? 'Załącznik w rozmowie' : r.text), at: r.at, go: 'trainer' });
  }
  const pin = activePin(client, today);
  if (pin && localDay(pin.at) >= since) out.push({ id: `pin:${pin.id}`, group: 'trener', title: 'Przypięta informacja od trenera', text: cut(pin.text), at: pin.at, go: 'trainer' });
  for (const p of data.plans) {
    if (!p.active || p.template || p.extra || !p.updatedAt || localDay(p.updatedAt) < since) continue;
    out.push({ id: `plan:${p.id}:${p.updatedAt.slice(0, 16)}`, group: 'trener', title: `Plan: ${p.name}`, text: `${p.weeks.length} tyg.${p.startDate ? `, start ${p.startDate.slice(8, 10)}.${p.startDate.slice(5, 7)}` : ''}. Zmieniony przez trenera.`, at: p.updatedAt, go: 'plan' });
  }
  for (const a of data.appointments) {
    if (a.status === 'planned' && a.date >= today && a.date <= addDays(today, 7))
      out.push({ id: `visit:${a.id}:${a.date}:${a.time}`, group: 'terminy', title: a.kind ? `${a.kind}: ${fmtDay(a.date)}` : `Wizyta z trenerem: ${fmtDay(a.date)}`, text: `Godzina ${a.time.replace(/^0/, '')}`, at: dayAt(a.date < addDays(today, 2) ? today : addDays(a.date, -2), '07:00'), go: 'trainer' });
    else if (a.status === 'cancel' && a.reply?.kind !== 'cancel' && a.date >= today && a.date <= addDays(today, 14))
      out.push({ id: `cancel:${a.id}`, group: 'terminy', title: 'Wizyta odwołana', text: `${fmtDay(a.date)}, ${a.time.replace(/^0/, '')}`, at: dayAt(today, '07:30'), go: 'trainer' });
  }
  for (const p of client.payments ?? []) {
    if (p.status !== 'due') continue;
    out.push({ id: `pay:${p.id}`, group: 'inne', title: `Do zapłaty: ${fmtZl(p.amount)}`, text: p.dueDate ? `Termin ${p.dueDate.slice(8, 10)}.${p.dueDate.slice(5, 7)}` : undefined, at: dayAt(p.date > today ? today : p.date < since ? since : p.date, '09:00'), go: 'trainer' });
  }
  for (const s of data.sessions) {
    if (!s.reviewedAt || localDay(s.reviewedAt) < since || !(s.coachNote?.trim() || s.coachReact)) continue;
    out.push({ id: `rev:${s.id}:${s.reviewedAt.slice(0, 16)}`, group: 'trener', title: 'Trener obejrzał Twój trening', text: cut(s.coachNote?.trim() || `${s.workoutName || 'Trening'} z ${s.date.slice(8, 10)}.${s.date.slice(5, 7)}`), at: s.reviewedAt, go: 'plan' });
  }
  for (const s of data.sessions)
    for (const e of s.exercises)
      for (const x of e.setsLog ?? []) {
        const n = x.coachNote;
        if (!n?.img || localDay(n.at) < since) continue;
        out.push({ id: `draw:${s.id}:${n.at.slice(0, 19)}`, group: 'trener', title: `Uwaga do nagrania: ${e.name}`, text: cut(n.text), at: n.at, go: 'plan' });
      }
  for (const m of client.materials ?? []) {
    if (!m.at || localDay(m.at) < since) continue;
    out.push({ id: `mat:${m.id}`, group: 'trener', title: 'Nowy materiał od trenera', text: cut(m.title), at: m.at, go: 'trainer' });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export const NOTIF_SEEN_KEY = (clientId: string) => `fitowa-notif-seen:${clientId}`;

/** Zapis „przeczytanych” na telefonie: chwila „oznacz wszystkie” i pojedynczo otwarte pozycje. */
export interface NotifSeen {
  all?: string;
  ids?: string[];
}
export function parseSeen(raw: string | null | undefined): NotifSeen {
  try {
    const v = JSON.parse(raw ?? '') as NotifSeen;
    return { all: typeof v.all === 'string' ? v.all : undefined, ids: Array.isArray(v.ids) ? v.ids.filter((x) => typeof x === 'string').slice(-200) : [] };
  } catch {
    return { ids: [] };
  }
}
export const isUnread = (n: Notif, seen: NotifSeen) => !(seen.all && n.at <= seen.all) && !(seen.ids ?? []).includes(n.id);
export const unreadCount = (list: Notif[], seen: NotifSeen) => list.filter((n) => isUnread(n, seen)).length;
export const markSeen = (seen: NotifSeen, id: string): NotifSeen => ({ ...seen, ids: [...new Set([...(seen.ids ?? []), id])].slice(-200) });

/** Podział listy: „Dziś” i „Wcześniej”. */
export function splitByDay(list: Notif[], today: ISODate): { today: Notif[]; earlier: Notif[] } {
  return { today: list.filter((n) => localDay(n.at) >= today), earlier: list.filter((n) => localDay(n.at) < today) };
}

/** „9:12” dla dzisiejszych, „wt.” dla ostatniego tygodnia, „21 gru” dla starszych. */
export function notifWhen(at: string, today: ISODate): string {
  const d = localDay(at);
  const dt = new Date(at.length > 10 ? at : d + 'T12:00:00');
  if (d >= today) return dt.toLocaleTimeString('pl-PL', { hour: 'numeric', minute: '2-digit' });
  if (d > addDays(today, -7)) return dt.toLocaleDateString('pl-PL', { weekday: 'short' });
  return dt.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
}
