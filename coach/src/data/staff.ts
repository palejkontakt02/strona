/**
 * Współpracownicy, zgody podopiecznych na dostęp specjalisty, notatki, dziennik zmian i tydzień próbny.
 * W chmurze: tabele i funkcje z sekcji 49 (hardening.sql). Lokalnie (demo): localStorage, ta sama logika (lib/staffPerms.ts).
 */
import { isShowcase } from '../lib/showcaseBoot';
import { cloudMode } from './config';
import { supabase } from './supabase';
import { uid } from '../format';
import type { Db } from './db';
import { normalizePerms, ROLE_PRESET, requestAreas, type AccessStatus, type ClientAccess, type StaffArea, type StaffLogEntry, type StaffMember, type StaffNote } from '../lib/staffPerms';
import { cleanTrialWorkout, newTrialCode, normalizeTrialCode, trialExpiry, trialState, withTrialMessage, type TrialMessage, type TrialPass, type TrialWorkout } from '../lib/trial';

/** Demo: id współpracownika, którego oczami pokazujemy panel (AuthGate, Ustawienia → Współpracownicy). */
export const DEMO_AS_KEY = 'fitowa-demo-as';

/* ---------- tryb demo: localStorage ---------- */

const KEY = 'fitowa-staff:v1';
interface LocalStaff {
  staff: StaffMember[];
  access: ClientAccess[];
  notes: StaffNote[];
  log: StaffLogEntry[];
  trials: TrialPass[];
  seeded?: boolean;
}
const empty = (): LocalStaff => ({ staff: [], access: [], notes: [], log: [], trials: [] });
function readLocal(): LocalStaff {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...empty(), ...(JSON.parse(raw) as Partial<LocalStaff>) };
  } catch {
    // brak localStorage albo uszkodzony zapis
  }
  return empty();
}
function writeLocal(s: LocalStaff) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // brak localStorage — zmiany tylko w tej karcie
  }
  listeners.forEach((l) => l());
}
const listeners = new Set<() => void>();
/** Odświeżenie list po zmianie (tryb demo i chmura). */
export function onStaffChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
export const notifyStaffChange = () => listeners.forEach((l) => l());

/** Przykładowi współpracownicy w demo (do zrzutów): asystentka i fizjoterapeutka ze zgodą Kacpra. */
export function ensureDemoStaff(db: Db) {
  // tryb pokazowy: bez przykładowych współpracowników (mają notatki o zdrowiu)
  if (cloudMode() || isShowcase()) return;
  const s = readLocal();
  if (s.seeded) return;
  const kacper = db.clients.find((c) => c.name.startsWith('Kacper'));
  const other = db.clients.find((c) => c !== kacper && c.status === 'aktywny');
  const now = Date.now();
  const iso = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const marta: StaffMember = { id: 'demo-asystent', email: 'marta.asystent@example.com', name: 'Marta Kowalska', role: 'asystent', perms: { ...ROLE_PRESET.asystent, payments: 'edit', messages: 'view' }, status: 'aktywny', createdAt: iso(24 * 20) };
  const anna: StaffMember = { id: 'demo-specjalista', email: 'anna.fizjo@example.com', name: 'Anna Wiśniewska', role: 'specjalista', specialty: 'Fizjoterapeutka', perms: { body: 'view', nutrition: 'none', plans: 'view', health: 'view' }, status: 'aktywny', createdAt: iso(24 * 9) };
  s.staff = [marta, anna];
  s.access = [
    ...(kacper ? [{ staffId: anna.id, clientId: kacper.id, areas: requestAreas(anna), status: 'zgoda' as AccessStatus, requestedAt: iso(24 * 8), decidedAt: iso(24 * 7) }] : []),
    ...(other ? [{ staffId: anna.id, clientId: other.id, areas: requestAreas(anna), status: 'oczekuje' as AccessStatus, requestedAt: iso(20) }] : []),
  ];
  s.notes = kacper ? [{ id: uid(), staffId: anna.id, author: 'Anna Wiśniewska · Fizjoterapeutka', clientId: kacper.id, text: 'Kolano bez obrzęku, zakres pełny. Można wrócić do przysiadu do 90 stopni, wyskoki jeszcze 2 tygodnie poza planem.', at: iso(30) }] : [];
  const appt = db.appointments.filter((a) => a.status === 'planned').slice(0, 2);
  s.log = [
    ...appt.map((a, i): StaffLogEntry => ({ id: uid(), staffId: marta.id, at: iso(2 + i * 5), action: i ? 'dodanie' : 'zmiana', kind: 'wizyta', clientId: a.clientId, label: `${a.date} ${a.time}` })),
    ...(kacper ? [{ id: uid(), staffId: marta.id, at: iso(26), action: 'zmiana' as const, kind: 'płatności' as const, clientId: kacper.id }] : []),
  ];
  s.seeded = true;
  writeLocal(s);
}

/* ---------- trener: współpracownicy ---------- */

type StaffRow = { id: string; email: string; name: string; role: StaffMember['role']; specialty: string | null; perms: unknown; status: StaffMember['status']; created_at: string };
const fromRow = (r: StaffRow): StaffMember => ({ id: r.id, email: r.email, name: r.name, role: r.role, specialty: r.specialty ?? undefined, perms: normalizePerms(r.role, r.perms), status: r.status, createdAt: r.created_at });
const missing = (e: { code?: string; message?: string } | null) => !!e && /does not exist|schema cache|PGRST20[25]|42P01|42883/i.test(`${e.code ?? ''} ${e.message ?? ''}`);
export class DbOutdated extends Error {
  constructor() {
    super('Baza wymaga aktualizacji: uruchom sekcję 49 z hardening.sql w Supabase.');
  }
}

export interface StaffState {
  staff: StaffMember[];
  access: ClientAccess[];
  notes: StaffNote[];
  log: StaffLogEntry[];
}

export async function loadStaffState(): Promise<StaffState> {
  if (!cloudMode()) {
    const s = readLocal();
    return { staff: s.staff, access: s.access, notes: s.notes, log: s.log };
  }
  const [st, ac, no, lg] = await Promise.all([
    supabase.from('staff').select('*').order('created_at'),
    supabase.from('staff_client_access').select('*'),
    supabase.from('staff_notes').select('*').order('created_at', { ascending: false }).limit(300),
    supabase.from('staff_log').select('*').order('at', { ascending: false }).limit(300),
  ]);
  for (const r of [st, ac, no, lg]) {
    if (missing(r.error)) throw new DbOutdated();
    if (r.error) throw r.error;
  }
  return {
    staff: ((st.data ?? []) as StaffRow[]).map(fromRow),
    access: ((ac.data ?? []) as { staff_id: string; client_id: string; areas: StaffArea[]; status: AccessStatus; requested_at: string; decided_at: string | null }[]).map((r) => ({
      staffId: r.staff_id,
      clientId: r.client_id,
      areas: r.areas ?? [],
      status: r.status,
      requestedAt: r.requested_at,
      decidedAt: r.decided_at ?? undefined,
    })),
    notes: ((no.data ?? []) as { id: string; staff_id: string | null; author: string; client_id: string; text: string; created_at: string }[]).map((r) => ({ id: r.id, staffId: r.staff_id, author: r.author, clientId: r.client_id, text: r.text, at: r.created_at })),
    log: ((lg.data ?? []) as { id: number; staff_id: string; at: string; action: StaffLogEntry['action']; kind: StaffLogEntry['kind']; client_id: string | null; label: string | null }[]).map((r) => ({
      id: String(r.id),
      staffId: r.staff_id,
      at: r.at,
      action: r.action,
      kind: r.kind,
      clientId: r.client_id ?? undefined,
      label: r.label ?? undefined,
    })),
  };
}

/** Nowy albo zmieniony współpracownik (uprawnienia, wstrzymanie). E-mail po utworzeniu się nie zmienia (pilnuje też baza). */
export async function saveStaff(m: StaffMember): Promise<void> {
  const clean: StaffMember = { ...m, email: m.email.trim().toLowerCase(), name: m.name.trim().slice(0, 80), specialty: m.specialty?.trim().slice(0, 60) || undefined, perms: normalizePerms(m.role, m.perms) };
  if (!cloudMode()) {
    const s = readLocal();
    const old = s.staff.find((x) => x.id === m.id);
    if (old && old.role !== clean.role) s.access = s.access.filter((a) => a.staffId !== m.id);
    s.staff = old ? s.staff.map((x) => (x.id === m.id ? { ...clean, email: old.email } : x)) : [...s.staff, clean];
    return writeLocal(s);
  }
  const row = { id: clean.id, email: clean.email, name: clean.name, role: clean.role, specialty: clean.specialty ?? null, perms: clean.perms, status: clean.status };
  const { error } = await supabase.from('staff').upsert(row);
  if (missing(error)) throw new DbOutdated();
  if (error) throw error;
  notifyStaffChange();
}

export async function deleteStaff(id: string): Promise<void> {
  if (!cloudMode()) {
    const s = readLocal();
    s.staff = s.staff.filter((x) => x.id !== id);
    s.access = s.access.filter((a) => a.staffId !== id);
    s.log = s.log.filter((l) => l.staffId !== id);
    s.notes = s.notes.map((n) => (n.staffId === id ? { ...n, staffId: null } : n));
    return writeLocal(s);
  }
  const { error } = await supabase.from('staff').delete().eq('id', id);
  if (error) throw error;
  notifyStaffChange();
}

/** Trener prosi podopiecznego o zgodę na dostęp specjalisty (zakres = obecne obszary specjalisty). */
export async function requestAccess(staffId: string, clientId: string): Promise<void> {
  if (!cloudMode()) {
    const s = readLocal();
    const m = s.staff.find((x) => x.id === staffId);
    if (!m || m.role !== 'specjalista') throw new Error('To nie jest specjalista.');
    const areas = requestAreas(m);
    if (!areas.length) throw new Error('Specjalista nie ma żadnego obszaru do podglądu.');
    s.access = [...s.access.filter((a) => !(a.staffId === staffId && a.clientId === clientId)), { staffId, clientId, areas, status: 'oczekuje', requestedAt: new Date().toISOString() }];
    return writeLocal(s);
  }
  const { error } = await supabase.rpc('staff_request_access', { p_staff_id: staffId, p_client_id: clientId });
  if (missing(error)) throw new DbOutdated();
  if (error) throw error;
  notifyStaffChange();
}

/** Trener odbiera specjaliście dostęp do podopiecznego (usuwa prośbę albo zgodę). */
export async function revokeAccess(staffId: string, clientId: string): Promise<void> {
  if (!cloudMode()) {
    const s = readLocal();
    s.access = s.access.filter((a) => !(a.staffId === staffId && a.clientId === clientId));
    return writeLocal(s);
  }
  const { error } = await supabase.from('staff_client_access').delete().eq('staff_id', staffId).eq('client_id', clientId);
  if (error) throw error;
  notifyStaffChange();
}

export async function deleteStaffNote(id: string): Promise<void> {
  if (!cloudMode()) {
    const s = readLocal();
    s.notes = s.notes.filter((n) => n.id !== id);
    return writeLocal(s);
  }
  const { error } = await supabase.from('staff_notes').delete().eq('id', id);
  if (error) throw error;
  notifyStaffChange();
}

/* ---------- współpracownik ---------- */

/** Notatka współpracownika dla trenera (autora i czas ustawia baza). */
export async function addStaffNote(me: StaffMember, clientId: string, text: string): Promise<void> {
  const t = text.trim().slice(0, 4000);
  if (!t) throw new Error('Pusta notatka.');
  if (!cloudMode()) {
    const s = readLocal();
    s.notes = [{ id: uid(), staffId: me.id, author: [me.name || me.email, me.specialty].filter(Boolean).join(' · '), clientId, text: t, at: new Date().toISOString() }, ...s.notes].slice(0, 300);
    s.log = [{ id: uid(), staffId: me.id, at: new Date().toISOString(), action: 'dodanie' as const, kind: 'notatka' as const, clientId, label: t.slice(0, 60) }, ...s.log].slice(0, 500);
    return writeLocal(s);
  }
  const { error } = await supabase.from('staff_notes').insert({ client_id: clientId, text: t });
  if (error) throw error;
  notifyStaffChange();
}

/** Dziennik zmian w demo (w chmurze pisze go baza). */
export function logLocal(e: Omit<StaffLogEntry, 'id' | 'at'>) {
  const s = readLocal();
  s.log = [{ ...e, id: uid(), at: new Date().toISOString() }, ...s.log].slice(0, 500);
  writeLocal(s);
}

/** Demo: współpracownik o tym id (podgląd „jako asystent”). */
export const localStaffMember = (id: string) => readLocal().staff.find((s) => s.id === id) ?? null;
export const localAccess = () => readLocal().access;
export const localNotes = () => readLocal().notes;

/* ---------- podopieczny: prośby specjalistów ---------- */

export interface StaffRequest {
  staffId: string;
  clientId: string;
  name: string;
  specialty?: string;
  areas: StaffArea[];
  status: AccessStatus;
  requestedAt: string;
  decidedAt?: string;
  paused?: boolean;
}

export async function loadMyRequests(clientId: string): Promise<StaffRequest[] | null> {
  if (!cloudMode()) {
    const s = readLocal();
    return s.access
      .filter((a) => a.clientId === clientId)
      .map((a) => {
        const m = s.staff.find((x) => x.id === a.staffId);
        return { ...a, name: m?.name ?? 'Specjalista', specialty: m?.specialty, paused: m?.status !== 'aktywny' };
      });
  }
  const { data, error } = await supabase.rpc('client_staff_requests');
  if (missing(error)) return null; // sekcja 49 jeszcze nie uruchomiona — karta się nie pokazuje
  if (error) throw error;
  return (data ?? []) as StaffRequest[];
}

/** Zgoda (tylko na oczekującą prośbę) albo odmowa / cofnięcie zgody. Tylko sam podopieczny. */
export async function decideRequest(staffId: string, clientId: string, accept: boolean): Promise<AccessStatus> {
  if (!cloudMode()) {
    const s = readLocal();
    const a = s.access.find((x) => x.staffId === staffId && x.clientId === clientId);
    if (!a || (accept && a.status !== 'oczekuje') || (!accept && a.status !== 'oczekuje' && a.status !== 'zgoda')) throw new Error('Brak takiej prośby.');
    const status: AccessStatus = accept ? 'zgoda' : a.status === 'zgoda' ? 'cofnieta' : 'odrzucona';
    s.access = s.access.map((x) => (x === a ? { ...x, status, decidedAt: new Date().toISOString() } : x));
    writeLocal(s);
    return status;
  }
  const { data, error } = await supabase.rpc('client_staff_decide', { p_staff_id: staffId, p_accept: accept });
  if (error) throw error;
  return data as AccessStatus;
}

/* ---------- tydzień próbny ---------- */

type TrialRow = { id: string; lead_id: string | null; name: string; email: string | null; workout: TrialWorkout; messages: TrialMessage[]; created_at: string; expires_at: string; opened_at: string | null; joined_at: string | null; closed_at: string | null };
const trialFromRow = (r: TrialRow): TrialPass => ({
  id: r.id,
  leadId: r.lead_id ?? undefined,
  name: r.name,
  email: r.email ?? undefined,
  workout: r.workout,
  messages: Array.isArray(r.messages) ? r.messages : [],
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  openedAt: r.opened_at ?? undefined,
  joinedAt: r.joined_at ?? undefined,
  closedAt: r.closed_at ?? undefined,
});

export async function loadTrials(): Promise<TrialPass[] | null> {
  if (!cloudMode()) return readLocal().trials;
  const { data, error } = await supabase.from('trial_passes').select('id, lead_id, name, email, workout, messages, created_at, expires_at, opened_at, joined_at, closed_at').order('created_at', { ascending: false }).limit(200);
  if (missing(error)) return null;
  if (error) throw error;
  return ((data ?? []) as TrialRow[]).map(trialFromRow);
}

/** Trener tworzy dostęp próbny; zwraca dostęp z kodem (kod widać tylko teraz — w chmurze baza trzyma jego skrót). */
export async function createTrial(input: { name: string; email?: string; leadId?: string; workout: TrialWorkout }): Promise<TrialPass> {
  const workout = cleanTrialWorkout(input.workout);
  if (!workout.exercises.length) throw new Error('Dodaj choć jedno ćwiczenie.');
  if (!cloudMode()) {
    const now = new Date();
    const p: TrialPass = { id: uid(), code: newTrialCode(), leadId: input.leadId, name: input.name.trim().slice(0, 120), email: input.email?.trim() || undefined, createdAt: now.toISOString(), expiresAt: trialExpiry(now), workout, messages: [] };
    const s = readLocal();
    s.trials = [p, ...s.trials];
    writeLocal(s);
    return p;
  }
  // lead_id: tylko identyfikator zgłoszenia z tabeli leads (uuid); wpisy demo mają inne id
  const lead = input.leadId && /^[0-9a-f-]{36}$/i.test(input.leadId) ? input.leadId : null;
  const { data, error } = await supabase.rpc('trial_create', { p_name: input.name, p_email: input.email ?? null, p_lead_id: lead, p_workout: workout, p_days: 7 });
  if (missing(error)) throw new DbOutdated();
  if (error) throw error;
  const r = data as { id: string; code: string; createdAt: string; expiresAt: string; workout: TrialWorkout };
  notifyStaffChange();
  return { id: r.id, code: r.code, leadId: input.leadId, name: input.name, email: input.email, createdAt: r.createdAt, expiresAt: r.expiresAt, workout: r.workout, messages: [] };
}

export async function replyTrial(id: string, text: string): Promise<TrialMessage[]> {
  if (!cloudMode()) {
    const s = readLocal();
    let out: TrialMessage[] = [];
    s.trials = s.trials.map((p) => (p.id === id ? { ...p, messages: (out = withTrialMessage(p.messages, { id: uid(), at: new Date().toISOString(), from: 'trainer', text: text.trim().slice(0, 1000) })) } : p));
    writeLocal(s);
    return out;
  }
  const { data, error } = await supabase.rpc('trial_reply', { p_id: id, p_text: text });
  if (error) throw error;
  notifyStaffChange();
  return data as TrialMessage[];
}

/** Trener zamyka dostęp przed terminem. */
export async function closeTrial(id: string): Promise<void> {
  const at = new Date().toISOString();
  if (!cloudMode()) {
    const s = readLocal();
    s.trials = s.trials.map((p) => (p.id === id ? { ...p, closedAt: at } : p));
    return writeLocal(s);
  }
  const { error } = await supabase.from('trial_passes').update({ closed_at: at }).eq('id', id);
  if (error) throw error;
  notifyStaffChange();
}

/** Widok gościa (bez logowania). null = zły kod. */
export interface GuestTrial {
  status: 'active' | 'expired';
  name: string;
  workout?: TrialWorkout;
  messages?: TrialMessage[];
  createdAt?: string;
  expiresAt: string;
  joinedAt?: string;
  trainer?: string;
}

export async function openTrial(code: string): Promise<GuestTrial | null> {
  if (!cloudMode()) {
    const p = readLocal().trials.find((t) => t.code && normalizeTrialCode(t.code) === normalizeTrialCode(code));
    if (!p) return null;
    if (trialState(p, new Date()) !== 'active') return { status: 'expired', name: p.name, expiresAt: p.expiresAt };
    return { status: 'active', name: p.name, workout: p.workout, messages: p.messages, createdAt: p.createdAt, expiresAt: p.expiresAt, joinedAt: p.joinedAt };
  }
  const { data, error } = await supabase.rpc('trial_open', { p_code: code });
  if (error) throw error;
  return (data as GuestTrial | null) ?? null;
}

export async function postTrial(code: string, text: string, join: boolean): Promise<{ messages: TrialMessage[]; joinedAt?: string }> {
  if (!cloudMode()) {
    const s = readLocal();
    const p = s.trials.find((t) => t.code && normalizeTrialCode(t.code) === normalizeTrialCode(code));
    if (!p || trialState(p, new Date()) !== 'active') throw new Error('Tydzień próbny minął.');
    const next: TrialPass = { ...p, messages: withTrialMessage(p.messages, { id: uid(), at: new Date().toISOString(), from: 'guest', text: text.trim().slice(0, 1000) }), joinedAt: join ? (p.joinedAt ?? new Date().toISOString()) : p.joinedAt };
    s.trials = s.trials.map((t) => (t.id === p.id ? next : t));
    writeLocal(s);
    return { messages: next.messages, joinedAt: next.joinedAt };
  }
  const { data, error } = await supabase.rpc(join ? 'trial_join' : 'trial_send', { p_code: code, p_text: text });
  if (error) throw error;
  return data as { messages: TrialMessage[]; joinedAt?: string };
}
