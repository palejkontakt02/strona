/**
 * Kosz: usunięty plan, wizyta, wpłata, trening albo podopieczny z całą historią czeka 30 dni i można go przywrócić.
 * Wpisy trzyma tylko trener: wiersze techniczne w tabeli trainer_notes (id „__trash__:<id>”), bez nowej tabeli.
 */
import type { Appointment, Client, ISODate, Payment, Plan, TrainerNotes, TrainingSession } from '../domain';
import { del, put, type Change, type Collection, type Db } from '../data/db';
import { plural, uid } from '../format';
import { daysBetween, localDay } from './dates';
import type { StandingSlot } from './standing';

export type TrashKind = 'plan' | 'appointment' | 'payment' | 'client' | 'session';

export interface TrashEntry {
  id: string;
  kind: TrashKind;
  title: string;
  /** Kogo dotyczy / co to jest („plan · Kacper Nowak”). */
  sub?: string;
  /** Kiedy usunięto (ISO). */
  at: string;
  /** Usunięte rekordy w całości. */
  items: { col: Collection; item: { id: string } & Record<string, unknown> }[];
  /** Usunięte wpłaty (są częścią rekordu podopiecznego). */
  payments?: { clientId: string; payment: Payment }[];
  /** Usunięty trening: wizyta, która była z nim połączona (po przywróceniu wraca do „odbyła się”); null: nie było żadnej. */
  apptId?: string | null;
  /** Stały termin zakończony razem z usunięciem „tej i kolejnych”: wraca do karty podopiecznego. */
  standing?: { clientId: string; slots: StandingSlot[] }[];
}

export const TRASH_CLIENT = '__trash__';
export const TRASH_DAYS = 30;
const rowId = (id: string) => `${TRASH_CLIENT}:${id}`;

/**
 * Usunięcie z odłożeniem do Kosza: do zmian `changes` (takich, jakie robiła aplikacja do tej pory) dokłada wpis
 * z kopią każdego usuwanego rekordu. `payments` — wpłaty wycięte z rekordu podopiecznego.
 */
export function moveToTrash(db: Db, meta: { kind: TrashKind; title: string; sub?: string; apptId?: string | null }, changes: Change[], payments?: { clientId: string; payment: Payment }[], now = new Date().toISOString()): { changes: Change[]; entry: TrashEntry } {
  const items: TrashEntry['items'] = [];
  for (const ch of changes) {
    if (ch.op !== 'del') continue;
    const item = (db[ch.col] as unknown as ({ id: string } & Record<string, unknown>)[]).find((x) => x.id === ch.id);
    if (item) items.push({ col: ch.col, item: structuredClone(item) });
  }
  const standing = changes.flatMap((ch) => {
    if (ch.op !== 'put' || ch.col !== 'clients') return [];
    const next = ch.item as Client;
    const slots = (db.clients.find((c) => c.id === next.id)?.standing ?? []).filter((s) => !(next.standing ?? []).some((x) => x.id === s.id));
    return slots.length ? [{ clientId: next.id, slots: structuredClone(slots) }] : [];
  });
  const entry: TrashEntry = { id: uid(), kind: meta.kind, title: meta.title, sub: meta.sub, at: now, items, ...(payments?.length ? { payments: structuredClone(payments) } : {}), ...(meta.apptId !== undefined ? { apptId: meta.apptId } : {}), ...(standing.length ? { standing } : {}) };
  if (!items.length && !payments?.length) return { changes, entry };
  return { changes: [...changes, put('trainer_notes', { id: rowId(entry.id), clientId: TRASH_CLIENT, trash: entry })], entry };
}

export interface TrashView extends TrashEntry {
  /** Ile dni zostało do usunięcia na stałe. */
  daysLeft: number;
}

const rows = (db: Pick<Db, 'trainer_notes'>): TrainerNotes[] => db.trainer_notes.filter((n) => n.clientId === TRASH_CLIENT && n.trash && Array.isArray(n.trash.items));
const left = (e: TrashEntry, today: ISODate) => TRASH_DAYS - Math.max(0, daysBetween(localDay(e.at), today));

/** Zawartość Kosza od ostatnio usuniętych (bez wpisów po terminie). */
export function trashEntries(db: Pick<Db, 'trainer_notes'>, today: ISODate): TrashView[] {
  return rows(db)
    .map((n) => ({ ...n.trash!, daysLeft: left(n.trash!, today) }))
    .filter((e) => e.daysLeft > 0)
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** Usunięcie na stałe: wpis Kosza i historia zmian usuniętych planów. */
function dropEntry(db: Pick<Db, 'trainer_notes'>, e: TrashEntry): Change[] {
  const hist = e.items.filter((i) => i.col === 'plans').map((i) => `__planhist__:${i.item.id}`).filter((id) => db.trainer_notes.some((n) => n.id === id));
  return [del('trainer_notes', rowId(e.id)), ...hist.map((id) => del('trainer_notes', id))];
}

/** Wpisy starsze niż 30 dni: zmiany usuwające je na stałe. */
export function purgeChanges(db: Pick<Db, 'trainer_notes'>, today: ISODate): Change[] {
  return rows(db).filter((n) => left(n.trash!, today) <= 0).flatMap((n) => dropEntry(db, n.trash!));
}

/** Wpisy, które `purgeChanges` usunie na stałe (po terminie). */
export const expiredEntries = (db: Pick<Db, 'trainer_notes'>, today: ISODate): TrashEntry[] => rows(db).filter((n) => left(n.trash!, today) <= 0).map((n) => n.trash!);
/** Wszystkie wpisy Kosza (także po terminie). */
export const allTrashEntries = (db: Pick<Db, 'trainer_notes'>): TrashEntry[] => rows(db).map((n) => n.trash!);

/** Nagrania serii z usuniętych treningów: pliki kasujemy dopiero, gdy trening znika z Kosza na stałe. */
export function trashVideoRefs(entries: TrashEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries)
    for (const i of e.items) {
      if (i.col !== 'sessions') continue;
      for (const ex of (i.item as unknown as TrainingSession).exercises ?? []) for (const x of ex.setsLog ?? []) if (x.video) out.push(x.video);
    }
  return [...new Set(out)];
}

/** „Opróżnij Kosz teraz”. */
export const emptyChanges = (db: Pick<Db, 'trainer_notes'>): Change[] => rows(db).flatMap((n) => dropEntry(db, n.trash!));

/** Dlaczego nie da się przywrócić (np. podopieczny też jest w Koszu); null — można. */
export function restoreProblem(db: Db, e: TrashEntry): string | null {
  const need = new Set<string>();
  for (const i of e.items) if (i.col !== 'clients' && i.col !== 'library' && i.col !== 'locations' && typeof i.item.clientId === 'string' && !String(i.item.clientId).startsWith('__')) need.add(i.item.clientId as string);
  for (const p of e.payments ?? []) need.add(p.clientId);
  const here = new Set([...db.clients.map((c) => c.id), ...e.items.filter((i) => i.col === 'clients').map((i) => i.item.id)]);
  const missing = [...need].filter((id) => !here.has(id));
  if (!missing.length) return null;
  const inTrash = rows(db).flatMap((n) => n.trash!.items.filter((i) => i.col === 'clients' && missing.includes(i.item.id)).map((i) => String(i.item.name ?? '')));
  return inTrash.length ? `Najpierw przywróć podopiecznego: ${inTrash[0]}.` : 'Podopieczny, do którego to należało, został usunięty na stałe.';
}

/**
 * Przywrócenie: rekordy wracają w to samo miejsce (rekord, który już istnieje pod tym id, zostaje bez zmian),
 * wpłaty wracają do podopiecznego. Plan, który był aktywny, wraca jako nieaktywny, gdy w międzyczasie aktywny jest inny.
 */
export function restoreChanges(db: Db, e: TrashEntry): Change[] {
  const out: Change[] = [];
  const restoredClients = new Map<string, Client>();
  for (const i of e.items) {
    if ((db[i.col] as { id: string }[]).some((x) => x.id === i.item.id)) continue;
    let item = i.item;
    if (i.col === 'plans') {
      const p = item as unknown as Plan;
      if (p.active && !p.extra && !p.parallel && db.plans.some((x) => x.clientId === p.clientId && x.active && !x.extra && !x.parallel)) item = { ...item, active: false };
    }
    if (i.col === 'clients') restoredClients.set(item.id, item as unknown as Client);
    out.push({ op: 'put', col: i.col, item } as unknown as Change);
  }
  const byClient = new Map<string, Payment[]>();
  for (const p of e.payments ?? []) byClient.set(p.clientId, [...(byClient.get(p.clientId) ?? []), p.payment]);
  for (const [cid, pays] of byClient) {
    const c = restoredClients.get(cid) ?? db.clients.find((x) => x.id === cid);
    if (!c) continue;
    const add = pays.filter((p) => !c.payments.some((x) => x.id === p.id));
    if (!add.length) continue;
    const next = { ...c, payments: [...c.payments, ...add] };
    const i = out.findIndex((ch) => ch.op === 'put' && ch.col === 'clients' && ch.item.id === cid);
    if (i >= 0) out[i] = put('clients', next);
    else out.push(put('clients', next));
  }
  for (const st of e.standing ?? []) {
    const c = db.clients.find((x) => x.id === st.clientId);
    const add = st.slots.filter((s) => !c?.standing?.some((x) => x.id === s.id));
    if (c && add.length) out.push(put('clients', { ...c, standing: [...(c.standing ?? []), ...add] }));
  }
  // trening usunięty razem z płatnością: wizyta wraca do „odbyła się”
  for (const i of e.items) {
    if (i.col !== 'sessions') continue;
    const s = i.item as unknown as TrainingSession;
    // wpis z zapamiętaną wizytą: dokładnie ta wizyta (albo żadna); starszy wpis: wizyta tego dnia
    const a = db.appointments.find((x: Appointment) => (e.apptId !== undefined ? x.id === e.apptId : x.clientId === s.clientId && x.date === s.date) && !x.sessionId && x.status === 'planned');
    if (a && e.kind === 'session') out.push(put('appointments', { ...a, status: 'done', sessionId: s.id }));
  }
  out.push(del('trainer_notes', rowId(e.id)));
  return out;
}

/** „30 dni”, „1 dzień”. */
export const daysLeftText = (n: number) => `${n} ${plural(n, 'dzień', 'dni', 'dni')}`;

/** Opis wpisu do listy: „plan · Kacper Nowak”. */
export function trashSub(e: TrashEntry): string {
  const what: Record<TrashKind, string> = { plan: 'plan', appointment: 'wizyta', payment: 'wpłata', client: 'podopieczny z historią', session: 'trening' };
  return [what[e.kind], e.sub].filter(Boolean).join(' · ');
}
