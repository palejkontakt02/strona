import { fillName } from './broadcast';
import type { AnnSeen, Client, ClassSignup, CoachReply, Group, GroupAnnouncement, GroupClass, GroupSlot, ISODate } from '../domain';
import { apptStart } from './appts';
import { addDays, toMinutes, weekStart } from './dates';
import { isFemale } from './gender';
import { planForMember } from './groupPlan';

/*
 * Stałe grupy i zajęcia grupowe: terminy, zapisy z limitem miejsc i listą rezerwową, frekwencja, ogłoszenia
 * oraz wersja danych dla podopiecznego (bez nazwisk, cudzych ciężarów i wyjątków). Opis: budowa/GRUPY-model.md.
 * Te same reguły ma baza (sekcja 62 w hardening.sql): tu liczy tryb demo i ekran, tam chmura.
 */

export const DEFAULT_CAPACITY = 8;
export const GROUP_LEVELS = ['początkująca', 'średnio zaawansowana', 'zaawansowana', 'każdy poziom'] as const;
export const DAY_SHORT = ['pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'] as const;
const DAY_IN = ['poniedziałki', 'wtorki', 'środy', 'czwartki', 'piątki', 'soboty', 'niedziele'] as const;
const DAY_NOM = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'] as const;

/** Termin zajęć: zapisane zajęcia po `id` albo termin stałej grupy (grupa, dzień, godzina). */
export interface ClassRef {
  id?: string;
  groupId?: string;
  date: ISODate;
  time: string;
}

/** Stałe id zajęć stałej grupy w danym terminie (to samo liczy baza). */
export const classId = (groupId: string, date: ISODate, time: string) => `gc-${groupId}-${date}-${time.replace(':', '')}`;

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || '';
/** Dzień tygodnia daty: 1 = pon … 7 = nd. */
export const dowOf = (iso: ISODate) => new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;
/** „07:00” → „7:00”. */
export const hm = (time: string) => time.replace(/^0(\d)/, '$1');
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} i ${xs[xs.length - 1]}`);

export const sortSlots = (slots: GroupSlot[]) => [...slots].sort((a, b) => a.day - b.day || toMinutes(a.time) - toMinutes(b.time));

/** „pon i śr · 7:00” (ta sama godzina) albo „pon 7:00, sob 10:00”. */
export function slotsLabel(slots: GroupSlot[], withEnd = false): string {
  const s = sortSlots(slots);
  if (!s.length) return 'bez stałych terminów';
  const end = (x: GroupSlot) => {
    const m = toMinutes(x.time) + (x.duration ?? 60);
    return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`;
  };
  const t = (x: GroupSlot) => (withEnd ? `${hm(x.time)}–${end(x)}` : hm(x.time));
  if (s.every((x) => t(x) === t(s[0]))) return `${list(s.map((x) => DAY_SHORT[x.day - 1]))} · ${t(s[0])}`;
  return s.map((x) => `${DAY_SHORT[x.day - 1]} ${t(x)}`).join(', ');
}

export const capacityOf = (cls: Pick<GroupClass, 'capacity'> | undefined, group?: Pick<Group, 'capacity'>) => cls?.capacity ?? group?.capacity ?? DEFAULT_CAPACITY;

/** Czy osoba należała do grupy w dniu `date` (dołączenie później się nie liczy). */
export const isMemberOn = (group: Group | undefined, clientId: string, date: ISODate) => !!group && group.memberIds.includes(clientId) && (group.joined?.[clientId] ?? '') <= date;

/** Zajęcia wyliczone ze stałego terminu grupy (jeszcze bez rekordu w bazie). */
export function classFromSlot(group: Group, date: ISODate, slot: GroupSlot): GroupClass {
  return {
    id: classId(group.id, date, slot.time),
    groupId: group.id,
    name: group.name,
    date,
    time: slot.time,
    ...(slot.duration ? { duration: slot.duration } : {}),
    ...(group.locationId ? { locationId: group.locationId } : {}),
    ...(group.level ? { level: group.level } : {}),
    signups: [],
  };
}

export interface Occurrence {
  cls: GroupClass;
  group?: Group;
  /** Jest rekord w bazie (ktoś się zapisał, jest lista obecności albo własny układ). */
  stored: boolean;
}

/** Terminy zajęć od `from` do `to` (włącznie): stałe terminy grup + zapisane zajęcia, od najwcześniejszych. */
export function occurrences(groups: Group[], classes: GroupClass[], from: ISODate, to: ISODate): Occurrence[] {
  const byId = new Map(classes.map((c) => [c.id, c]));
  const gById = new Map(groups.map((g) => [g.id, g]));
  const out = new Map<string, Occurrence>();
  for (const g of groups) {
    if (g.archived) continue;
    for (let d = from > (g.since ?? '') ? from : g.since!; d <= to; d = addDays(d, 1)) {
      for (const s of g.slots) {
        if (s.day !== dowOf(d)) continue;
        const id = classId(g.id, d, s.time);
        const stored = byId.get(id);
        out.set(id, { cls: stored ?? classFromSlot(g, d, s), group: g, stored: !!stored });
      }
    }
  }
  for (const c of classes) if (c.date >= from && c.date <= to && !out.has(c.id)) out.set(c.id, { cls: c, group: c.groupId ? gById.get(c.groupId) : undefined, stored: true });
  return [...out.values()].sort((a, b) => a.cls.date.localeCompare(b.cls.date) || toMinutes(a.cls.time) - toMinutes(b.cls.time) || a.cls.name.localeCompare(b.cls.name, 'pl'));
}

/** Najbliższy termin grupy od `today` (w ciągu 14 dni). */
export function nextOccurrence(group: Group, classes: GroupClass[], today: ISODate, now = new Date()): Occurrence | undefined {
  return occurrences([group], classes.filter((c) => c.groupId === group.id), today, addDays(today, 14)).find((o) => !o.cls.cancelled && classEnd(o.cls).getTime() > now.getTime());
}

/** Zajęcia o danym id: termin stałej grupy (także wyliczony) albo zajęcia jednorazowe (bez `group`). */
export function findClass(group: Group | undefined, classes: GroupClass[], id: string, today: ISODate): GroupClass | undefined {
  if (!group) return classes.find((c) => c.id === id && !c.groupId);
  return occurrences([group], classes.filter((c) => c.groupId === group.id), addDays(today, -400), addDays(today, 60)).find((o) => o.cls.id === id)?.cls;
}

export const classStart = (cls: Pick<GroupClass, 'date' | 'time'>) => apptStart(cls);
export const classEnd = (cls: Pick<GroupClass, 'date' | 'time' | 'duration'>) => new Date(apptStart(cls).getTime() + (cls.duration ?? 60) * 60000);

/** Zapisy z dwóch źródeł (rekord trenera i zapisy z aplikacji podopiecznych): na osobę wygrywa nowszy wpis. */
export function mergeSignups(a: ClassSignup[] = [], b: ClassSignup[] = []): ClassSignup[] {
  const m = new Map<string, ClassSignup>();
  for (const s of [...a, ...b]) {
    const cur = m.get(s.clientId);
    if (!cur || (s.at || '') > (cur.at || '')) m.set(s.clientId, s);
  }
  return [...m.values()].sort((x, y) => (x.at || '').localeCompare(y.at || ''));
}

/**
 * Zapisane przyszłe zajęcia stałej grupy, których po zmianie terminów (albo archiwizacji: `slots` puste) już nie ma.
 * `drop` — bez zapisów spoza grupy i bez własnego układu, można usunąć; `keep` — ktoś na nie czeka, decyduje trener.
 */
export function staleClasses(group: Group, slots: GroupSlot[], classes: GroupClass[], now = new Date()): { drop: GroupClass[]; keep: GroupClass[] } {
  const ids = (d: ISODate) => slots.filter((s) => s.day === dowOf(d)).map((s) => classId(group.id, d, s.time));
  const stale = classes.filter((c) => c.groupId === group.id && classStart(c).getTime() > now.getTime() && !c.attendance && !c.summary && !ids(c.date).includes(c.id));
  const busy = (c: GroupClass) => !c.cancelled && (!!c.blocks || c.signups.some((s) => s.status !== 'out' && !group.memberIds.includes(s.clientId)));
  return { drop: stale.filter((c) => !busy(c)), keep: stale.filter(busy) };
}

export interface Roster {
  /** Mają miejsce: członkowie grupy (bez wypisanych) i zapisani spoza grupy. */
  in: string[];
  /** Lista rezerwowa, w kolejności zapisu. */
  wait: string[];
  /** Wypisani (z datą wypisania). */
  out: ClassSignup[];
}

/** Lista zajęć z pełnych danych (trener, tryb demo). */
export function roster(cls: GroupClass, group?: Group): Roster {
  const members = group && cls.groupId === group.id ? group.memberIds.filter((id) => isMemberOn(group, id, cls.date)) : [];
  const by = new Map(cls.signups.map((s) => [s.clientId, s]));
  const guests = cls.signups.filter((s) => !members.includes(s.clientId)).sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  return {
    in: [...members.filter((id) => by.get(id)?.status !== 'out'), ...guests.filter((s) => s.status === 'in').map((s) => s.clientId)],
    wait: guests.filter((s) => s.status === 'wait').map((s) => s.clientId),
    out: cls.signups.filter((s) => s.status === 'out'),
  };
}

export interface Counts {
  taken: number;
  waiting: number;
  free: number;
  capacity: number;
}

/** Zajęte i wolne miejsca. U podopiecznego liczby przychodzą z bazy (`view`), u trenera liczone z listy. */
export function counts(cls: GroupClass, group?: Group): Counts {
  const capacity = capacityOf(cls, group);
  let taken: number;
  let waiting = 0;
  if (cls.view) ({ taken, waiting } = cls.view);
  // termin stałej grupy bez rekordu, widziany przez podopiecznego: zajęte miejsca = skład grupy
  else if (group?.view) taken = group.view.count;
  else {
    const r = roster(cls, group);
    taken = r.in.length;
    waiting = r.wait.length;
  }
  return { taken, waiting, free: Math.max(0, capacity - taken), capacity };
}

export type MyStatus = 'in' | 'wait' | 'out' | 'none';

/** Czy ta osoba ma miejsce, czeka w rezerwie, wypisała się, czy nie jest zapisana. */
export function myStatus(cls: GroupClass, group: Group | undefined, clientId: string): MyStatus {
  const s = cls.signups.find((x) => x.clientId === clientId);
  const member = isMemberOn(group, clientId, cls.date) && cls.groupId === group?.id;
  if (member) return s?.status === 'out' ? 'out' : 'in';
  return s ? s.status : 'none';
}

/**
 * Zapis (`on`) albo wypisanie jednej osoby. Zapis ponad limit trafia na listę rezerwową; po wypisaniu wolne miejsce
 * dostaje pierwsza osoba z rezerwy. Członek stałej grupy ma miejsce zawsze (wraca po wypisaniu bez kolejki).
 */
export function setSignup(cls: GroupClass, group: Group | undefined, clientId: string, on: boolean, now = new Date(), by: ClassSignup['by'] = 'client'): GroupClass {
  const at = now.toISOString();
  const member = isMemberOn(group, clientId, cls.date) && cls.groupId === group?.id;
  const cur = myStatus(cls, group, clientId);
  const others = cls.signups.filter((s) => s.clientId !== clientId);
  const cap = capacityOf(cls, group);
  if (on) {
    if (cur === 'in' || cur === 'wait') return cls;
    const taken = member ? 0 : roster({ ...cls, signups: others }, group).in.length;
    return { ...cls, signups: [...others, { clientId, status: member || taken < cap ? 'in' : 'wait', at, by }] };
  }
  if (cur === 'out' || cur === 'none') return cls;
  let next: GroupClass = { ...cls, signups: [...others, { clientId, status: 'out', at, by }] };
  // zwolnione miejsce: pierwsza osoba z rezerwy wchodzi na listę
  for (let r = roster(next, group); r.in.length < cap && r.wait.length; r = roster(next, group)) {
    const id = r.wait[0];
    next = { ...next, signups: next.signups.map((s) => (s.clientId === id ? { ...s, status: 'in' as const, at } : s)) };
  }
  return next;
}

/** Zapis i wypisanie tylko przed początkiem zajęć (i nie na odwołane). */
export const canChange = (cls: Pick<GroupClass, 'date' | 'time' | 'cancelled'>, now = new Date()) => !cls.cancelled && classStart(cls).getTime() > now.getTime();

/** Zajęcia wskazane przez `ref`: zapisane albo wyliczone ze stałego terminu grupy; null — nie ma takiego terminu. */
export function resolveClass(groups: Group[], classes: GroupClass[], ref: ClassRef): Occurrence | null {
  const gid = ref.groupId;
  const id = ref.id ?? (gid ? classId(gid, ref.date, ref.time) : '');
  const stored = classes.find((c) => c.id === id);
  if (stored) return { cls: stored, group: stored.groupId ? groups.find((g) => g.id === stored.groupId) : undefined, stored: true };
  const g = gid ? groups.find((x) => x.id === gid && !x.archived) : undefined;
  const slot = g?.slots.find((s) => s.day === dowOf(ref.date) && s.time === ref.time);
  if (!g || !slot || (g.since ?? '') > ref.date) return null;
  return { cls: classFromSlot(g, ref.date, slot), group: g, stored: false };
}

/* ---------- lista obecności i frekwencja ---------- */

/**
 * Lista obecności zapisana przez trenera: osoby z listy zajęć. Przy poprawianiu starej listy zostają wpisy osób, które
 * od tamtej pory odeszły z grupy (nie ma ich już na liście, ale na zajęciach były); wypisani z tych zajęć wypadają.
 */
export function withAttendance(cls: GroupClass, group: Group | undefined, present: string[], now = new Date()): GroupClass {
  const r = roster(cls, group);
  const gone = Object.entries(cls.attendance ?? {}).filter(([id]) => !r.in.includes(id) && !r.wait.includes(id) && !r.out.some((s) => s.clientId === id));
  return { ...cls, attendance: Object.fromEntries([...gone, ...r.in.map((id): [string, boolean] => [id, present.includes(id)])]), attendanceAt: now.toISOString() };
}

/** `yes` — był, `no` — nieobecność, `makeup` — odrobione w innej grupie w tym samym tygodniu, `none` — jeszcze nie w grupie. */
export type Cell = 'yes' | 'no' | 'makeup' | 'none';

export interface AttRow {
  clientId: string;
  cells: Cell[];
  was: number;
  of: number;
}

export interface Attendance {
  /** Zajęcia z zapisaną listą obecności, od najstarszych. */
  classes: GroupClass[];
  rows: AttRow[];
  /** Średnia frekwencja w % (null — brak zajęć z listą). */
  avg: number | null;
}

/**
 * Frekwencja grupy: osoby w wierszach, zajęcia z ostatnich `weeks` tygodni (z zapisaną listą obecności) w kolumnach.
 * `groups` (wszystkie grupy): obecność w innej grupie, w której osoba i tak jest w stałym składzie, nie jest odrobieniem.
 */
export function attendance(group: Group, classes: GroupClass[], today: ISODate, weeks = 8, groups: Group[] = []): Attendance {
  const from = addDays(today, -weeks * 7 + 1);
  const mine = classes
    .filter((c) => c.groupId === group.id && !c.cancelled && c.attendance && c.date >= from && c.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || toMinutes(a.time) - toMinutes(b.time));
  const elsewhere = classes.filter((c) => c.groupId !== group.id && c.attendance && c.date >= addDays(from, -7));
  const rows = group.memberIds.map((id): AttRow => {
    // odrobienia: obecność na zajęciach innej grupy, jedno odrobienie na jedną nieobecność w tym samym tygodniu
    const spare = new Map<ISODate, number>();
    for (const c of elsewhere) if (c.attendance![id] && !groups.find((g) => g.id === c.groupId)?.memberIds.includes(id)) spare.set(weekStart(c.date), (spare.get(weekStart(c.date)) ?? 0) + 1);
    const cells = mine.map((c): Cell => {
      if (!isMemberOn(group, id, c.date)) return 'none';
      if (c.attendance![id]) return 'yes';
      const w = weekStart(c.date);
      if ((spare.get(w) ?? 0) > 0) {
        spare.set(w, spare.get(w)! - 1);
        return 'makeup';
      }
      return 'no';
    });
    return { clientId: id, cells, was: cells.filter((x) => x === 'yes' || x === 'makeup').length, of: cells.filter((x) => x !== 'none').length };
  });
  const of = rows.reduce((a, r) => a + r.of, 0);
  return { classes: mine, rows, avg: of ? Math.round((rows.reduce((a, r) => a + r.was, 0) / of) * 100) : null };
}

export interface AttInsight {
  clientId: string;
  /** `streak` — kilka nieobecności z rzędu, `pattern` — przychodzi tylko w jeden dzień tygodnia. */
  kind: 'streak' | 'pattern';
  title: string;
  text: string;
}

const dayMonth = (iso: ISODate) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });

/** Kto wypada z rytmu: 3+ nieobecności z rzędu albo stale omijany jeden z dni tygodnia. */
export function attendanceInsights(att: Attendance, clients: Pick<Client, 'id' | 'name'>[]): AttInsight[] {
  const out: AttInsight[] = [];
  for (const r of att.rows) {
    const c = clients.find((x) => x.id === r.clientId);
    if (!c) continue;
    const fem = isFemale(c);
    const idx = r.cells.map((x, i) => (x === 'none' ? -1 : i)).filter((i) => i >= 0);
    let streak = 0;
    for (let k = idx.length - 1; k >= 0 && r.cells[idx[k]] === 'no'; k--) streak++;
    if (streak >= 3) {
      const before = idx.slice(0, idx.length - streak);
      const lastYes = [...before].reverse().find((i) => r.cells[i] !== 'no');
      const missed = before.filter((i) => r.cells[i] === 'no').length;
      out.push({
        clientId: r.clientId,
        kind: 'streak',
        title: `${streak} z rzędu`,
        text: [lastYes != null ? `Ostatni raz ${fem ? 'była' : 'był'} ${dayMonth(att.classes[lastYes].date)}.` : `W tym okresie nie ${fem ? 'była' : 'był'} ani razu.`, before.length ? `Wcześniej ${fem ? 'opuściła' : 'opuścił'} ${missed} z ${before.length} zajęć.` : ''].filter(Boolean).join(' '),
      });
      continue;
    }
    // stale omijany dzień: w jednym dniu tygodnia prawie zawsze jest, w innym prawie nigdy (ostatnie 4+ zajęć każdego dnia)
    const byDay = new Map<number, boolean[]>();
    for (const i of idx) {
      const d = dowOf(att.classes[i].date);
      byDay.set(d, [...(byDay.get(d) ?? []), r.cells[i] !== 'no']);
    }
    // liczą się cztery ostatnie zajęcia każdego dnia tygodnia
    const days = [...byDay.entries()].filter(([, l]) => l.length >= 4).map(([d, l]): [number, { was: number; of: number }] => [d, { was: l.slice(-4).filter(Boolean).length, of: 4 }]);
    const good = days.find(([, e]) => e.was / e.of >= 0.75);
    const bad = days.find(([, e]) => e.was / e.of <= 0.25);
    if (good && bad) {
      const n = Math.max(1, Math.round(bad[1].of));
      out.push({
        clientId: r.clientId,
        kind: 'pattern',
        title: 'co drugie zajęcia',
        text: `Od ${n} tygodni przychodzi tylko w ${DAY_IN[good[0] - 1]}. Może ${DAY_NOM[bad[0] - 1]} ${fem ? 'jej' : 'mu'} nie pasuje.`,
      });
    }
  }
  return out;
}

/** „15 z 16” do karty grupy. */
export const attendanceOf = (att: Attendance, clientId: string) => att.rows.find((r) => r.clientId === clientId);

/* ---------- ogłoszenia do grupy ---------- */

/**
 * Ogłoszenie do całej grupy: wpis w grupie (kto dostał) i ta sama wiadomość w prywatnej rozmowie każdej osoby
 * (oznaczona `group`, żeby podopieczny widział nazwę grupy). Zwraca grupę i zmienionych podopiecznych do zapisu.
 */
export function announce(group: Group, clients: Client[], text: string, now = new Date(), annId = `ann-${now.getTime().toString(36)}`): { group: Group; clients: Client[] } | null {
  const body = text.trim().slice(0, 2000);
  const to = clients.filter((c) => group.memberIds.includes(c.id) && c.status !== 'zakończony');
  if (!body || !to.length) return null;
  const at = now.toISOString();
  const ann: GroupAnnouncement = { id: annId, at, text: body, to: to.map((c) => c.id) };
  return {
    group: { ...group, announcements: [...(group.announcements ?? []), ann].slice(-50) },
    clients: to.map((c) => {
      const r: CoachReply = { id: `${annId}-${c.id}`, at, text: fillName(body, c), group: { id: group.id, name: group.name, ann: annId } };
      return { ...c, replies: [...(c.replies ?? []), r].slice(-200) };
    }),
  };
}

export interface AnnRow {
  clientId: string;
  name: string;
  state: 'replied' | 'seen' | 'unseen';
  reply?: string;
  fem: boolean;
}

/** Kto przeczytał ogłoszenie i kto odpisał (odpowiedzi na górze, na końcu osoby, które nie otworzyły). */
export function annStatus(a: GroupAnnouncement, clients: Pick<Client, 'id' | 'name'>[]): { rows: AnnRow[]; seen: number; replies: number; total: number } {
  const order = { replied: 1, seen: 0, unseen: 2 } as const;
  const rows = a.to
    .map((id): AnnRow | null => {
      const c = clients.find((x) => x.id === id);
      if (!c) return null;
      const s = a.seen?.[id];
      return { clientId: id, name: c.name, state: s?.reply ? 'replied' : s ? 'seen' : 'unseen', ...(s?.reply ? { reply: s.reply } : {}), fem: isFemale(c) };
    })
    .filter((x): x is AnnRow => !!x)
    .sort((x, y) => order[x.state] - order[y.state] || x.name.localeCompare(y.name, 'pl'));
  return { rows, seen: rows.filter((r) => r.state !== 'unseen').length, replies: rows.filter((r) => r.state === 'replied').length, total: rows.length };
}

/** Podopieczny otworzył ogłoszenie (i ewentualnie odpisał: skrót odpowiedzi do 300 znaków). */
export function withAnnSeen(group: Group, annId: string, clientId: string, now = new Date(), reply?: string): Group {
  const at = now.toISOString();
  return {
    ...group,
    announcements: (group.announcements ?? []).map((a) => {
      if (a.id !== annId || !a.to.includes(clientId)) return a;
      const cur = a.seen?.[clientId];
      const r = reply?.trim().slice(0, 300);
      return { ...a, seen: { ...a.seen, [clientId]: { at: cur?.at ?? at, ...(cur?.reply ? { reply: cur.reply, replyAt: cur.replyAt } : {}), ...(r ? { reply: r, replyAt: at } : {}) } } };
    }),
  };
}

/** Znaczniki „przeczytane” zapisane przez podopiecznych (osobna kolumna w bazie) dołożone do ogłoszeń grupy. */
export function mergeSeen(group: Group, seen: Record<string, Record<string, AnnSeen>> | null | undefined): Group {
  if (!seen || !group.announcements?.length) return group;
  return { ...group, announcements: group.announcements.map((a) => (seen[a.id] ? { ...a, seen: { ...a.seen, ...seen[a.id] } } : a)) };
}

/** Przypomnienie osobom, które nie otworzyły ogłoszenia: krótka wiadomość w ich rozmowach. */
export function remindUnseen(group: Group, annId: string, clients: Client[], now = new Date()): { group: Group; clients: Client[] } | null {
  const a = group.announcements?.find((x) => x.id === annId);
  if (!a) return null;
  const to = clients.filter((c) => a.to.includes(c.id) && !a.seen?.[c.id] && c.status !== 'zakończony');
  if (!to.length) return null;
  const at = now.toISOString();
  return {
    group: { ...group, announcements: group.announcements!.map((x) => (x.id === annId ? { ...x, remindedAt: at } : x)) },
    clients: to.map((c) => {
      const r: CoachReply = { id: `${annId}-r${now.getTime().toString(36)}-${c.id}`, at, text: fillName(`Przypomnienie: ${a.text}`, c).slice(0, 2000), group: { id: group.id, name: group.name, ann: annId } };
      return { ...c, replies: [...(c.replies ?? []), r].slice(-200) };
    }),
  };
}

/** Ostatnie ogłoszenie grupy, na które podopieczny jeszcze nie odpisał (do szybkich odpowiedzi w rozmowie). */
export const lastOpenAnn = (group: Group | undefined, clientId: string) => [...(group?.announcements ?? [])].reverse().find((a) => a.to.includes(clientId));

/* ---------- skład ---------- */

/** Dodanie / usunięcie osoby ze składu (data dołączenia do frekwencji; ciężary i wyjątki usuniętej osoby znikają z planu). */
export function setMembers(group: Group, ids: string[], today: ISODate): Group {
  const uniq = [...new Set(ids)];
  const joined = Object.fromEntries(uniq.map((id) => [id, group.joined?.[id] ?? (group.memberIds.includes(id) ? '' : today)]).filter(([, d]) => d));
  const gone = group.memberIds.filter((id) => !uniq.includes(id));
  const plan = group.plan && gone.length
    ? {
        ...group.plan,
        workouts: group.plan.workouts.map((w) => ({ ...w, exercises: w.exercises.map((e) => (e.loads ? { ...e, loads: Object.fromEntries(Object.entries(e.loads).filter(([id]) => !gone.includes(id))) } : e)) })),
        exceptions: (group.plan.exceptions ?? []).filter((x) => !gone.includes(x.clientId)),
      }
    : group.plan;
  return { ...group, memberIds: uniq, joined: Object.keys(joined).length ? joined : undefined, ...(plan ? { plan } : {}) };
}

/* ---------- wersja dla podopiecznego ---------- */

/**
 * Grupa tak, jak ma ją widzieć podopieczny: tylko gdy należy (pełna karta: imiona bez nazwisk, swój ciężar i swoje
 * wyjątki, ogłoszenia do niego) albo gdy grupa ma otwarte zapisy (sam grafik i liczba miejsc). Inaczej null.
 * Dane już okrojone przez bazę (`view`) przechodzą bez zmian.
 */
export function groupForMember(g: Group, clientId: string, clients: Pick<Client, 'id' | 'name' | 'status'>[]): Group | null {
  if (g.view) return g;
  const member = g.memberIds.includes(clientId);
  if (g.archived || (!member && !g.open)) return null;
  const people = g.memberIds.map((id) => clients.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c);
  const base: Group = {
    id: g.id,
    name: g.name,
    memberIds: member ? [clientId] : [],
    slots: g.slots,
    ...(g.locationId ? { locationId: g.locationId } : {}),
    ...(g.level ? { level: g.level } : {}),
    ...(g.capacity ? { capacity: g.capacity } : {}),
    ...(g.open ? { open: true } : {}),
    ...(g.since ? { since: g.since } : {}),
    view: { member, names: member ? people.map((c) => firstName(c.name)) : [], count: g.memberIds.length },
  };
  if (!member) return base;
  return {
    ...base,
    ...(g.joined?.[clientId] ? { joined: { [clientId]: g.joined[clientId] } } : {}),
    ...(g.plan ? { plan: planForMember(g.plan, clientId) } : {}),
    ...(g.blocks ? { blocks: g.blocks.map(({ needs: _n, ...b }) => b) } : {}),
    announcements: (g.announcements ?? []).filter((a) => a.to.includes(clientId)).map((a) => ({ id: a.id, at: a.at, text: a.text, to: [clientId], ...(a.seen?.[clientId] ? { seen: { [clientId]: a.seen[clientId] } } : {}) })),
  };
}

/** Zajęcia tak, jak ma je widzieć podopieczny: liczby miejsc, tylko własny zapis i własna obecność; imiona, gdy sam jest na liście. */
export function classForMember(cls: GroupClass, group: Group | undefined, clientId: string, clients: Pick<Client, 'id' | 'name' | 'status'>[]): GroupClass | null {
  if (cls.view) return cls;
  const mine = cls.signups.find((s) => s.clientId === clientId);
  const member = !!group && group.memberIds.includes(clientId);
  if (cls.groupId ? !group || !(member || (group.open && !group.archived) || mine) : !(cls.open || mine)) return null;
  const r = roster(cls, group);
  const me = myStatus(cls, group, clientId);
  return {
    id: cls.id,
    ...(cls.groupId ? { groupId: cls.groupId } : {}),
    name: cls.name,
    date: cls.date,
    time: cls.time,
    ...(cls.duration ? { duration: cls.duration } : {}),
    ...(cls.locationId ? { locationId: cls.locationId } : {}),
    ...(cls.level ? { level: cls.level } : {}),
    ...(cls.capacity ? { capacity: cls.capacity } : {}),
    ...(cls.open ? { open: true } : {}),
    ...(cls.cancelled ? { cancelled: true } : {}),
    ...(cls.note ? { note: cls.note } : {}),
    ...(cls.workoutId ? { workoutId: cls.workoutId } : {}),
    ...(cls.blocks ? { blocks: cls.blocks.map(({ needs: _n, ...b }) => b) } : {}),
    signups: mine ? [mine] : [],
    ...(cls.attendance && clientId in cls.attendance ? { attendance: { [clientId]: cls.attendance[clientId] }, attendanceAt: cls.attendanceAt } : {}),
    view: { taken: r.in.length, waiting: r.wait.length, ...(me === 'in' ? { names: r.in.map((id) => firstName(clients.find((c) => c.id === id)?.name ?? '')).filter(Boolean) } : {}) },
  };
}

/** Grupy i zajęcia podopiecznego w wersji okrojonej (tryb demo liczy ją tu, w chmurze przychodzi gotowa z bazy). */
export function memberData(db: { groups?: Group[]; group_classes?: GroupClass[]; clients: Pick<Client, 'id' | 'name' | 'status'>[] }, clientId: string): { groups: Group[]; classes: GroupClass[] } {
  const all = db.groups ?? [];
  const groups = all.map((g) => groupForMember(g, clientId, db.clients)).filter((g): g is Group => !!g);
  const classes = (db.group_classes ?? []).map((c) => classForMember(c, c.groupId ? all.find((g) => g.id === c.groupId) : undefined, clientId, db.clients)).filter((c): c is GroupClass => !!c);
  return { groups, classes };
}

/** Grupy, do których należy podopieczny (z danych okrojonych albo pełnych). */
export const myGroups = (groups: Group[], clientId: string) => groups.filter((g) => !g.archived && (g.view ? g.view.member : g.memberIds.includes(clientId)));
