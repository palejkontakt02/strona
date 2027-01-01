/**
 * Współpracownicy trenera: asystent i specjalista (fizjoterapeuta, dietetyk). Jeden wspólny model uprawnień:
 * rola + poziom dostępu do obszarów (brak / podgląd / edycja) + (specjalista) lista podopiecznych, którzy się zgodzili.
 *
 * Ta sama logika jest w bazie (hardening.sql, sekcja 49: staff_norm_perms, has_staff_perm, staff_snapshot).
 * Tu liczymy ją dla trybu demo i dla wyglądu panelu (ukryte zakładki); w chmurze rozstrzyga baza.
 * Listy pól (STAFF_FIELDS) są sprawdzane testem z treścią sekcji 49, żeby obie strony się nie rozjechały.
 */
import type { Change, Db } from '../data/db';
import type { Client, Location, TrainerNotes, TrainingSession } from '../domain';
import type { ClientTab, Section } from '../nav';
import { HISTORY_CLIENT } from './planHistory';
import { TRASH_CLIENT } from './trash';

export type StaffRole = 'asystent' | 'specjalista';
export type StaffArea = 'calendar' | 'payments' | 'messages' | 'plans' | 'health' | 'body' | 'nutrition';
export type StaffLevel = 'none' | 'view' | 'edit';
export type StaffPerms = Partial<Record<StaffArea, StaffLevel>>;
export type StaffStatus = 'aktywny' | 'wstrzymany';

export const STAFF_AREAS: readonly StaffArea[] = ['calendar', 'payments', 'messages', 'plans', 'health', 'body', 'nutrition'];

export interface StaffMember {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  /** Specjalizacja (np. „Fizjoterapeuta”, „Dietetyk”) — tylko opis. */
  specialty?: string;
  perms: StaffPerms;
  status: StaffStatus;
  createdAt: string;
}

/** Zgoda podopiecznego na dostęp specjalisty: zakres z chwili prośby (areas), decyzję podejmuje tylko podopieczny. */
export type AccessStatus = 'oczekuje' | 'zgoda' | 'odrzucona' | 'cofnieta';
export interface ClientAccess {
  staffId: string;
  clientId: string;
  areas: StaffArea[];
  status: AccessStatus;
  requestedAt: string;
  decidedAt?: string;
}

/** Notatka współpracownika do podopiecznego — widzi ją trener (i autor). */
export interface StaffNote {
  id: string;
  staffId: string | null;
  author: string;
  clientId: string;
  text: string;
  at: string;
}

export type StaffLogKind = 'wizyta' | 'plan' | 'płatności' | 'ćwiczenie' | 'notatka';
export type StaffLogAction = 'dodanie' | 'zmiana' | 'usunięcie';
/** „Ostatnie zmiany” współpracownika (w chmurze zapisuje je baza, nie aplikacja). */
export interface StaffLogEntry {
  id: string;
  staffId: string;
  at: string;
  action: StaffLogAction;
  kind: StaffLogKind;
  clientId?: string;
  label?: string;
}

export const ROLE_LABEL: Record<StaffRole, string> = { asystent: 'Asystent', specjalista: 'Specjalista' };
export const LEVEL_LABEL: Record<StaffLevel, string> = { none: 'Brak', view: 'Podgląd', edit: 'Edycja' };
export const AREA_LABEL: Record<StaffArea, string> = {
  calendar: 'Kalendarz i zapisy',
  payments: 'Płatności',
  messages: 'Wiadomości',
  plans: 'Plany treningowe',
  health: 'Zdrowie i notatki',
  body: 'Waga i obwody',
  nutrition: 'Żywienie i zdjęcia posiłków',
};
/** Opis obszaru (u specjalisty: tak samo widzi go podopieczny przy zgodzie). */
export const AREA_HINT: Record<StaffArea, string> = {
  calendar: 'Wizyty, terminy, nieobecności',
  payments: 'Pakiety, wpłaty, zaległości',
  messages: 'Rozmowy z podopiecznymi (tylko czytanie)',
  plans: 'Plany, wykonane treningi, biblioteka ćwiczeń',
  health: 'Urazy, ból, samopoczucie, ankieta',
  body: 'Pomiary, testy, zdjęcia sylwetki',
  nutrition: 'Dziennik żywienia, makro, zdjęcia posiłków',
};

/** Najwyższy poziom, jaki rola może dostać w obszarze (asystent: wiadomości i zdrowie tylko podgląd; specjalista: tylko podgląd). */
export const AREA_MAX: Record<StaffRole, Record<StaffArea, StaffLevel>> = {
  asystent: { calendar: 'edit', payments: 'edit', messages: 'view', plans: 'edit', health: 'view', body: 'view', nutrition: 'view' },
  specjalista: { calendar: 'none', payments: 'none', messages: 'none', plans: 'view', health: 'view', body: 'view', nutrition: 'view' },
};
/** Obszary ustawiane w oknie uprawnień (u asystenta pomiary i żywienie idą razem z planami). */
export const ROLE_AREAS: Record<StaffRole, readonly StaffArea[]> = {
  asystent: ['calendar', 'payments', 'messages', 'plans', 'health'],
  specjalista: ['body', 'nutrition', 'plans', 'health'],
};
/** Uprawnienia na start (nowe zaproszenie). */
export const ROLE_PRESET: Record<StaffRole, StaffPerms> = {
  asystent: { calendar: 'edit', payments: 'view', messages: 'none', plans: 'view', health: 'none' },
  specjalista: { body: 'view', nutrition: 'none', plans: 'view', health: 'view' },
};

const RANK: Record<StaffLevel, number> = { none: 0, view: 1, edit: 2 };
const minLevel = (a: StaffLevel, b: StaffLevel): StaffLevel => (RANK[a] <= RANK[b] ? a : b);
const isLevel = (x: unknown): x is StaffLevel => x === 'none' || x === 'view' || x === 'edit';

/**
 * Uprawnienia po przycięciu do roli (to samo robi baza przy zapisie: staff_norm_perms).
 * Nieznane obszary i wartości odpadają; asystent: pomiary i żywienie = podgląd, gdy ma choć podgląd planów.
 */
export function normalizePerms(role: StaffRole, perms: unknown): Record<StaffArea, StaffLevel> {
  const src = perms && typeof perms === 'object' && !Array.isArray(perms) ? (perms as Record<string, unknown>) : {};
  const out = {} as Record<StaffArea, StaffLevel>;
  for (const a of STAFF_AREAS) out[a] = minLevel(isLevel(src[a]) ? src[a] : 'none', AREA_MAX[role][a]);
  if (role === 'asystent') {
    const p: StaffLevel = out.plans === 'none' ? 'none' : 'view';
    out.body = p;
    out.nutrition = p;
  }
  return out;
}

/** Poziom współpracownika w obszarze (wstrzymany dostęp = brak wszędzie). */
export function levelOf(m: Pick<StaffMember, 'role' | 'perms' | 'status'>, area: StaffArea): StaffLevel {
  if (m.status !== 'aktywny') return 'none';
  return normalizePerms(m.role, m.perms)[area];
}

/** Zgoda podopiecznego obejmuje ten obszar (specjalista). */
export function consentCovers(access: readonly ClientAccess[], staffId: string, clientId: string, area: StaffArea): boolean {
  return access.some((a) => a.staffId === staffId && a.clientId === clientId && a.status === 'zgoda' && a.areas.includes(area));
}

/**
 * Czy współpracownik ma dany poziom w obszarze u podopiecznego (odpowiednik has_staff_perm w bazie).
 * Asystent: wszyscy podopieczni. Specjalista: tylko podgląd i tylko podopieczni, którzy zgodzili się na ten obszar.
 * Bez clientId (np. czy pokazać zakładkę): specjalista — gdy choć jeden podopieczny dał zgodę na obszar.
 */
export function hasStaffPerm(m: StaffMember, area: StaffArea, level: Exclude<StaffLevel, 'none'>, clientId: string | null, access: readonly ClientAccess[]): boolean {
  if (RANK[levelOf(m, area)] < RANK[level]) return false;
  if (m.role === 'asystent') return true;
  if (level !== 'view') return false;
  if (clientId == null) return access.some((a) => a.staffId === m.id && a.status === 'zgoda' && a.areas.includes(area));
  return consentCovers(access, m.id, clientId, area);
}

/** Podopieczni widoczni dla współpracownika: 'all' (asystent) albo lista id ze zgodą (specjalista). */
export function staffClientIds(m: StaffMember, access: readonly ClientAccess[]): 'all' | string[] {
  if (m.status !== 'aktywny') return [];
  if (m.role === 'asystent') return 'all';
  return [...new Set(access.filter((a) => a.staffId === m.id && a.status === 'zgoda' && a.areas.length > 0).map((a) => a.clientId))];
}

/** Obszary, o które specjalista prosi podopiecznego (podgląd w ustawieniach trenera). */
export function requestAreas(m: Pick<StaffMember, 'role' | 'perms'>): StaffArea[] {
  if (m.role !== 'specjalista') return [];
  const p = normalizePerms('specjalista', m.perms);
  return ROLE_AREAS.specjalista.filter((a) => p[a] !== 'none');
}

/** Zgoda sprzed poszerzenia uprawnień nie obejmuje nowych obszarów — trener prosi ponownie. */
export function accessOutdated(m: StaffMember, a: ClientAccess): boolean {
  return requestAreas(m).some((x) => !a.areas.includes(x));
}

/* ---------- panel: zakładki ---------- */

/** Sekcje panelu dla współpracownika (Pulpit i Podopieczni zawsze). */
export function staffSections(m: StaffMember, access: readonly ClientAccess[]): Section[] {
  const v = (a: StaffArea) => hasStaffPerm(m, a, 'view', null, access);
  const out: Section[] = ['Pulpit'];
  if (v('calendar')) out.push('Kalendarz');
  out.push('Klienci');
  if (v('payments')) out.push('Płatności');
  if (v('plans') && m.role === 'asystent') out.push('Ćwiczenia');
  if (v('messages')) out.push('Wiadomości');
  return out;
}

/** Zakładki karty podopiecznego dla współpracownika. „Profil” (konto, zaproszenia, usuwanie) — tylko trener. */
export function staffClientTabs(m: StaffMember, clientId: string, access: readonly ClientAccess[]): ClientTab[] {
  const v = (a: StaffArea) => hasStaffPerm(m, a, 'view', clientId, access);
  const out: ClientTab[] = ['Przegląd'];
  if (v('plans')) out.push('Plan', 'Treningi');
  if (v('plans') || v('health')) out.push('Monitoring');
  if (v('nutrition')) out.push('Nawyki i żywienie');
  if (v('body')) out.push('Pomiary i testy');
  if (v('payments')) out.push('Płatności');
  return out;
}

/* ---------- dane: co widzi współpracownik ---------- */

/**
 * Pola profilu podopiecznego według obszaru. Te same listy są w sekcji 49 (staff_client_view) — test pilnuje zgodności.
 * Pola spoza list (np. ustawienia arkuszy Google, kolejka przeglądu, zgody RODO) widzi tylko trener.
 */
export const STAFF_FIELDS: Record<'base' | StaffArea, readonly string[]> = {
  base: ['id', 'name', 'status', 'goal', 'level', 'sport', 'position', 'height', 'dominant', 'experience', 'daysPerWeek', 'targetDate', 'startDate', 'createdAt', 'locationId'],
  calendar: ['phone', 'email', 'absences'],
  payments: ['billing', 'singleRate', 'pairRate', 'subRate', 'pkgSize', 'pkgPrice', 'payments', 'noShowCharges', 'source', 'endedAt'],
  messages: ['inbox', 'replies'],
  plans: ['habits', 'habitLog', 'exNotes', 'comeback', 'run', 'monitoring', 'materials', 'weeklyReport', 'reportQuestions', 'checkinDaily', 'absences'],
  health: ['injuries', 'injuryLog', 'checkins', 'intake'],
  body: ['measurements', 'selfMeasurements', 'tests', 'progressPhotos', 'weeklyReports'],
  nutrition: ['dayLog', 'targets'],
};
/** Notatki trenera (trainer_notes) dostępne w obszarze „Zdrowie i notatki”: asystent — wywiad i notatki, specjalista — tylko wywiad zdrowotny. */
export const STAFF_NOTE_FIELDS: Record<StaffRole, readonly string[]> = {
  asystent: ['id', 'clientId', 'health', 'notes', 'visits'],
  specjalista: ['id', 'clientId', 'health'],
};
/** Pola treningu (sessions) z rozliczeniem — tylko z obszarem „Płatności”. */
export const SESSION_MONEY_FIELDS: readonly string[] = ['clubRate', 'paymentId'];

const pick = (o: Record<string, unknown>, keys: readonly string[]) => {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
};

/** Profil podopiecznego okrojony do obszarów współpracownika (wymagane listy zostają puste). */
export function staffClientView(c: Client, m: StaffMember, access: readonly ClientAccess[]): Client {
  const src = c as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { ...pick(src, STAFF_FIELDS.base), payments: [], measurements: [], tests: [], injuryLog: [], checkins: [] };
  for (const a of STAFF_AREAS) if (hasStaffPerm(m, a, 'view', c.id, access)) Object.assign(out, pick(src, STAFF_FIELDS[a]));
  return out as unknown as Client;
}

/**
 * Cała baza widziana oczami współpracownika (odpowiednik staff_snapshot w bazie): tylko jego podopieczni i obszary.
 * Wizyty: kalendarz. Plany, treningi, biblioteka: plany (specjalista bez szablonów). Miejsca: bez wypłat klubów,
 * chyba że ma płatności. Notatki trenera: zdrowie (specjalista tylko wywiad zdrowotny).
 */
export function staffDbView(db: Db, m: StaffMember, access: readonly ClientAccess[]): Db {
  const ids = staffClientIds(m, access);
  const sees = (cid: string) => ids === 'all' || ids.includes(cid);
  const v = (a: StaffArea, cid: string | null) => hasStaffPerm(m, a, 'view', cid, access);
  const money = v('payments', null);
  const clients = db.clients.filter((c) => sees(c.id)).map((c) => staffClientView(c, m, access));
  const sessions: TrainingSession[] = db.sessions
    .filter((s) => sees(s.clientId) && (v('plans', s.clientId) || v('calendar', s.clientId)))
    .map((s) => (v('payments', s.clientId) ? s : (Object.fromEntries(Object.entries(s).filter(([k]) => !SESSION_MONEY_FIELDS.includes(k))) as unknown as TrainingSession)))
    // trening przerwany przez „Źle się czuję” mówi o zdrowiu: bez podglądu zdrowia znacznika nie ma
    .map((s) => (s.stopped && !v('health', s.clientId) ? { ...s, stopped: undefined } : s));
  return {
    clients,
    // asystent: wszystkie plany (także szablony); specjalista: tylko plany podopiecznych ze zgodą
    plans: db.plans.filter((p) => (m.role === 'asystent' ? v('plans', null) : sees(p.clientId) && v('plans', p.clientId))),
    sessions,
    appointments: db.appointments.filter((a) => sees(a.clientId) && v('calendar', a.clientId)),
    library: v('plans', null) ? db.library : [],
    locations: db.locations.map((l): Location => (money ? l : { ...l, clubRate: undefined, payouts: [] })),
    trainer_notes: db.trainer_notes
      .filter((n) => sees(n.clientId) && v('health', n.clientId))
      .map((n) => pick(n as unknown as Record<string, unknown>, STAFF_NOTE_FIELDS[m.role]) as unknown as TrainerNotes),
  };
}

/* ---------- zapisy ---------- */

/** Klucze profilu, które różnią się między wersjami (płytko, porównanie przez JSON). */
export function changedKeys(before: object | undefined, after: object): string[] {
  const a = (before ?? {}) as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** `silent` — zapis bez zmian w polach widocznych dla współpracownika (nic się nie zapisuje i nie trafia do dziennika). */
export type StaffWrite = { ok: true; kind: StaffLogKind; action: StaffLogAction; clientId?: string; label?: string; silent?: boolean } | { ok: false; reason: string };

/**
 * Czy współpracownik może zapisać zmianę (`db` = jego okrojony widok, staffDbView; tryb demo; w chmurze to samo pilnują reguły RLS i funkcja staff_save_payments).
 * Wizyty: kalendarz (edycja). Plany i nowe ćwiczenia: plany (edycja; ćwiczeń nie usuwa). Profil: tylko płatności (edycja).
 * Treningi, miejsca, notatki trenera — nigdy.
 */
export function staffCanWrite(m: StaffMember, ch: Change, db: Db, access: readonly ClientAccess[]): StaffWrite {
  const no = (reason: string): StaffWrite => ({ ok: false, reason });
  if (m.status !== 'aktywny') return no('Dostęp wstrzymany przez trenera.');
  const action: StaffLogAction = ch.op === 'del' ? 'usunięcie' : (db[ch.col] as { id: string }[]).some((x) => x.id === ch.item.id) ? 'zmiana' : 'dodanie';
  const prev = (db[ch.col] as { id: string }[]).find((x) => x.id === (ch.op === 'del' ? ch.id : ch.item.id)) as Record<string, unknown> | undefined;
  const item = (ch.op === 'put' ? ch.item : prev) as Record<string, unknown> | undefined;
  const cid = (item?.clientId as string | undefined) ?? undefined;
  switch (ch.col) {
    case 'appointments': {
      // zmiana podopiecznego w wizycie: uprawnienie do obu
      if (!cid || !hasStaffPerm(m, 'calendar', 'edit', cid, access) || (prev && !hasStaffPerm(m, 'calendar', 'edit', prev.clientId as string, access))) return no('Brak uprawnień do kalendarza.');
      return { ok: true, kind: 'wizyta', action, clientId: cid, label: [item?.date, item?.time].filter(Boolean).join(' ') };
    }
    case 'plans':
      if (!hasStaffPerm(m, 'plans', 'edit', cid ?? null, access)) return no('Brak uprawnień do planów.');
      return { ok: true, kind: 'plan', action, clientId: cid, label: item?.name as string | undefined };
    case 'library':
      if (ch.op === 'del') return no('Ćwiczenia z biblioteki usuwa tylko trener.');
      if (!hasStaffPerm(m, 'plans', 'edit', null, access)) return no('Brak uprawnień do planów.');
      return { ok: true, kind: 'ćwiczenie', action, label: item?.name as string | undefined };
    case 'clients': {
      if (ch.op === 'del' || !prev) return no('Podopiecznych dodaje i usuwa tylko trener.');
      const keys = changedKeys(prev, ch.item);
      // zmiana tylko pól, których współpracownik i tak nie widzi (okrojony widok) — to nie jest jego zmiana
      if (keys.length === 0) return { ok: true, kind: 'płatności', action: 'zmiana', clientId: ch.item.id, silent: true };
      if (keys.some((k) => k !== 'payments')) return no('Zmiany w profilu podopiecznego zapisuje tylko trener.');
      if (!hasStaffPerm(m, 'payments', 'edit', ch.item.id, access)) return no('Brak uprawnień do płatności.');
      return { ok: true, kind: 'płatności', action: 'zmiana', clientId: ch.item.id, label: undefined };
    }
    case 'trainer_notes':
      // historia zmian planu i Kosz to wiersze techniczne trenera: współpracownik ich nie widzi i nie zapisuje,
      // ale nie mogą blokować jego zmiany w planie ani usunięcia wizyty (te mają osobną kontrolę uprawnień)
      if (ch.op === 'put' && cid === HISTORY_CLIENT) return { ok: true, kind: 'plan', action, silent: true };
      if (ch.op === 'put' ? cid === TRASH_CLIENT : ch.id.startsWith(`${TRASH_CLIENT}:`)) return { ok: true, kind: 'wizyta', action, silent: true };
      return no('Ten zapis może zrobić tylko trener.');
    default:
      return no('Ten zapis może zrobić tylko trener.');
  }
}

/* ---------- zaproszenie ---------- */

/**
 * Identyfikator nowego współpracownika. Kolumna `staff.id` w bazie ma typ uuid, więc krótki losowy
 * identyfikator z `uid()` kończył się błędem zapisu zaproszenia w chmurze.
 */
export function newStaffId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0'));
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10).join('')}`;
}


export const STAFF_LIMITS = { name: 80, email: 200, specialty: 60, note: 4000 } as const;

/** Sprawdza zaproszenie; zwraca komunikat błędu albo null. */
export function inviteProblem(email: string, ctx: { trainerEmail?: string; staffEmails: readonly string[]; clientEmails: readonly string[] }): string | null {
  const e = email.trim().toLowerCase();
  if (!e) return 'Wpisz adres e-mail.';
  if (e.length > STAFF_LIMITS.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return 'Sprawdź adres e-mail.';
  if (ctx.trainerEmail && e === ctx.trainerEmail.trim().toLowerCase()) return 'To Twój adres. Współpracownik musi mieć własne konto.';
  if (ctx.staffEmails.some((x) => x.trim().toLowerCase() === e)) return 'Ta osoba jest już na liście współpracowników.';
  if (ctx.clientEmails.some((x) => x.trim().toLowerCase() === e)) return 'Ten adres ma podopieczny. Współpracownik potrzebuje innego adresu.';
  return null;
}

/** Krótki opis uprawnień na liście („Kalendarz: edycja · Płatności: podgląd”). */
export function permsSummary(m: Pick<StaffMember, 'role' | 'perms'>): string {
  const p = normalizePerms(m.role, m.perms);
  const parts = ROLE_AREAS[m.role].filter((a) => p[a] !== 'none').map((a) => `${AREA_LABEL[a]}: ${LEVEL_LABEL[p[a]].toLowerCase()}`);
  return parts.length ? parts.join(' · ') : 'Bez dostępu do danych';
}

const ACTION_LABEL: Record<StaffLogAction, string> = { dodanie: 'Dodano', zmiana: 'Zmieniono', usunięcie: 'Usunięto' };
const KIND_LABEL: Record<StaffLogKind, string> = { wizyta: 'wizytę', plan: 'plan', płatności: 'płatności', ćwiczenie: 'ćwiczenie', notatka: 'notatkę' };
/** Wiersz dziennika „Ostatnie zmiany”, np. „Zmieniono wizytę 2026-12-28 10:00 · Kacper Nowak”. */
export function logLine(e: StaffLogEntry, clientName?: string): string {
  return [`${ACTION_LABEL[e.action] ?? e.action} ${KIND_LABEL[e.kind] ?? e.kind}${e.label ? ` ${e.label}` : ''}`, clientName].filter(Boolean).join(' · ');
}
