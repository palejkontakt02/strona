import type { Group, GroupClass, ISODate } from '../domain';
import { classEnd, hm, myStatus, roster, setSignup } from './groups';
import { fmtDay, fmtWeekday } from '../format';

/*
 * Zajęcia jednorazowe bez stałej grupy (36): jeden termin z nazwą, limitem miejsc i zapisami. To zwykły rekord
 * GroupClass bez `groupId`, więc zapisy, rezerwa, obecność i prowadzenie na żywo działają tak samo jak w grupie.
 * Oraz poziom zajęć u podopiecznego (104): zajęcia na innym poziomie niż jego grupa najpierw uzgadnia z trenerem.
 */

export interface OneOffForm {
  name: string;
  date: ISODate;
  time: string;
  duration: number;
  locationId?: string;
  level?: string;
  capacity: number;
  /** Zapisy otwarte: zajęcia widzą wszyscy podopieczni. Bez tego tylko osoby dopisane przez trenera. */
  open: boolean;
  /** Osoby z miejscem na liście. */
  ids: string[];
  note?: string;
}

/** Co jest nie tak w formularzu (null = można zapisać). */
export function oneOffProblem(f: OneOffForm): string | null {
  if (!f.name.trim()) return 'Wpisz nazwę zajęć.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return 'Wybierz datę zajęć.';
  if (!/^\d{2}:\d{2}$/.test(f.time)) return 'Wpisz godzinę zajęć.';
  if (!(f.capacity >= 1 && f.capacity <= 200)) return 'Limit miejsc to liczba od 1 do 200.';
  if (f.ids.length > f.capacity) return `Na liście jest ${f.ids.length} osób, a limit miejsc to ${f.capacity}. Zwiększ limit albo odznacz kogoś.`;
  return null;
}

/** Zajęcia z formularza: nowe (`base` puste) albo po edycji. Zapisy osób, których trener nie ruszał, zostają bez zmian. */
export function oneOffClass(f: OneOffForm, id: string, base?: GroupClass, now = new Date()): GroupClass {
  const at = now.toISOString();
  let next: GroupClass = {
    ...(base ?? { id, signups: [] }),
    name: f.name.trim().slice(0, 60),
    date: f.date,
    time: f.time,
    duration: f.duration,
    locationId: f.locationId || undefined,
    level: f.level || undefined,
    capacity: f.capacity,
    open: f.open || undefined,
    note: f.note?.trim().slice(0, 300) || undefined,
  };
  delete next.groupId;
  const before = roster(next).in;
  for (const x of f.ids) if (!before.includes(x)) next = { ...next, signups: [...next.signups.filter((s) => s.clientId !== x), { clientId: x, status: 'in', at, by: 'trainer' }] };
  for (const x of before) if (!f.ids.includes(x)) next = setSignup(next, undefined, x, false, now, 'trainer');
  // większy limit: wolne miejsca dostają osoby z listy rezerwowej, w kolejności zapisu
  for (let r = roster(next); r.in.length < f.capacity && r.wait.length; r = roster(next)) {
    const w = r.wait[0];
    next = { ...next, signups: next.signups.map((s) => (s.clientId === w ? { ...s, status: 'in' as const, at } : s)) };
  }
  return next;
}

/** Zajęcia jednorazowe: nadchodzące (od najbliższych) i zakończone (od najnowszych). */
export function splitOneOff(classes: readonly GroupClass[], now = new Date()): { upcoming: GroupClass[]; past: GroupClass[] } {
  const all = classes.filter((c) => !c.groupId).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const over = (c: GroupClass) => classEnd(c).getTime() <= now.getTime();
  return { upcoming: all.filter((c) => !over(c)), past: all.filter(over).reverse() };
}

/* ---------- inny poziom (104) ---------- */

const ANY = 'każdy poziom';
const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/** Poziomy grup, do których należy podopieczny (bez „każdy poziom” i grup bez poziomu). */
export const levelsOf = (groups: readonly Group[], clientId: string): string[] => [
  ...new Set(groups.filter((g) => !g.archived && (g.view ? g.view.member : g.memberIds.includes(clientId))).map((g) => norm(g.level)).filter((l) => l && l !== ANY)),
];

/**
 * Zajęcia na innym poziomie niż grupa podopiecznego: zwraca poziom zajęć, a null, gdy można się zapisać.
 * Nie dotyczy własnej grupy, zajęć bez poziomu i „każdy poziom”, osób bez grupy z poziomem ani tych,
 * których zapis już był na liście (np. dopisał trener). To samo sprawdza baza (sekcja 65 w hardening.sql).
 */
export function otherLevel(cls: GroupClass, group: Group | undefined, mine: readonly string[], clientId: string): string | null {
  const level = (cls.level ?? group?.level ?? '').trim();
  if (!level || norm(level) === ANY || !mine.length || mine.includes(norm(level))) return null;
  return myStatus(cls, group, clientId) === 'none' ? level : null;
}

export const OTHER_LEVEL_ERROR = 'To zajęcia na innym poziomie. Zapytaj trenera';

/** Gotowe pytanie do trenera o zajęcia na innym poziomie. */
export const askLevelText = (cls: Pick<GroupClass, 'name' | 'date' | 'time'>, level: string, mine: readonly string[]) =>
  `Czy mogę przyjść na zajęcia „${cls.name}”, ${fmtWeekday(cls.date)} ${fmtDay(cls.date)} o ${hm(cls.time)}? Ich poziom to: ${level}${mine.length ? `, a moja grupa: ${mine.join(', ')}` : ''}.`;
