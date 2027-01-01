import type { LiveMine, LivePublic, MemberTicks } from '../lib/groupLive';
import { cleanCode, newScreenCode } from '../lib/groupLive';
import { cloudMode } from './config';
import { supabase } from './supabase';

/*
 * Zajęcia grupowe na żywo między urządzeniami: telefon trenera wysyła okrojony stan zajęć (stoper, stacje, imiona),
 * ekran sali czyta go po kodzie, a uczestnik dostaje do tego wyłącznie swój wycinek i może odhaczyć własną serię.
 * Chmura: funkcje z sekcji 63 (hardening.sql), krótkie odpytywanie co 2–3 s. Demo: ten sam kształt danych
 * w localStorage tej przeglądarki, a BroadcastChannel budzi inne karty od razu po zmianie.
 */

const KEY = 'fitowa-class-live:v1';
const CHANNEL = 'fitowa-class-live';
const MISSING = /does not exist|schema cache|PGRST202|PGRST205|42P01|42883/i;

interface Row {
  classId: string;
  pub: LivePublic | null;
  members: Record<string, LiveMine>;
  ticks: Record<string, MemberTicks>;
  self: boolean;
  code: string;
  token: string;
  expiresAt: number;
  endedAt?: number;
  updatedAt: number;
}

function readAll(): Record<string, Row> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Row>;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

let bc: BroadcastChannel | null = null;
function channel(): BroadcastChannel | null {
  try {
    bc ??= typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
  } catch {
    bc = null;
  }
  return bc;
}

function writeAll(rows: Record<string, Row>) {
  const now = Date.now();
  // stare zajęcia znikają same (dzień po końcu)
  for (const [id, r] of Object.entries(rows)) if (r.expiresAt + 86400000 < now) delete rows[id];
  try {
    localStorage.setItem(KEY, JSON.stringify(rows));
  } catch {
    // brak localStorage: połączenie między kartami nie zadziała
  }
  channel()?.postMessage('changed');
}

const alive = (r: Row | undefined, now = Date.now()): r is Row => !!r && !r.endedAt && r.expiresAt > now;
const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Zmiana w innej karcie (tylko demo): od razu, bez czekania na następne odpytanie. */
export function onLiveChange(fn: () => void): () => void {
  if (cloudMode()) return () => undefined;
  const ch = channel();
  const onStorage = (e: StorageEvent) => e.key === KEY && fn();
  ch?.addEventListener('message', fn);
  window.addEventListener('storage', onStorage);
  return () => {
    ch?.removeEventListener('message', fn);
    window.removeEventListener('storage', onStorage);
  };
}

/** Jak często pytać o stan (ms). */
export const livePollMs = () => (cloudMode() ? 2500 : 1000);

/** Brak funkcji w bazie (sekcja 63 jeszcze nie uruchomiona). */
export class LiveOutdated extends Error {
  constructor() {
    super('Połączenie z ekranem sali i telefonami uczestników wymaga aktualizacji bazy (sekcja 63).');
  }
}

const fail = (error: { code?: string; message?: string }) => (MISSING.test(`${error.code ?? ''} ${error.message ?? ''}`) ? new LiveOutdated() : new Error(error.message || 'Błąd połączenia'));

/** Trener otwiera połączenie zajęć: baza losuje kod ekranu sali (ważny do końca zajęć). */
export async function liveOpen(classId: string, groupId: string | undefined, minutes: number): Promise<{ code: string }> {
  if (!cloudMode()) {
    const rows = readAll();
    const cur = rows[classId] as Row | undefined;
    if (cur && alive(cur)) return { code: cur.code };
    let code = newScreenCode();
    while (Object.values(rows).some((r) => alive(r) && r.code === code)) code = newScreenCode();
    const old: Row | undefined = rows[classId];
    rows[classId] = { classId, pub: old?.pub ?? null, members: old?.members ?? {}, ticks: old?.ticks ?? {}, self: false, code, token: randomToken(), expiresAt: Date.now() + Math.max(30, minutes) * 60000, updatedAt: Date.now() };
    writeAll(rows);
    return { code };
  }
  const { data, error } = await supabase.rpc('class_live_open', { p_class_id: classId, p_group_id: groupId ?? null, p_minutes: Math.round(minutes) });
  if (error) throw fail(error);
  return { code: String((data as { code?: string } | null)?.code ?? '') };
}

/** Trener wysyła bieżący stan; w odpowiedzi dostaje to, co zapisali uczestnicy. */
export async function livePush(classId: string, body: { pub: LivePublic; members: Record<string, LiveMine>; self: boolean; ended?: boolean }): Promise<Record<string, MemberTicks>> {
  if (!cloudMode()) {
    const rows = readAll();
    const cur = rows[classId];
    if (!cur) return {};
    rows[classId] = { ...cur, pub: body.pub, members: body.members, self: body.self, updatedAt: Date.now(), ...(body.ended ? { endedAt: Date.now() } : {}) };
    writeAll(rows);
    return cur.ticks;
  }
  const { data, error } = await supabase.rpc('class_live_push', { p_class_id: classId, p_pub: body.pub, p_members: body.members, p_self: body.self, p_ended: !!body.ended });
  if (error) throw fail(error);
  const t = (data as { ticks?: Record<string, MemberTicks> } | null)?.ticks;
  return t && typeof t === 'object' ? t : {};
}

/** Demo: odhaczenia uczestników odczytane od razu po zmianie w innej karcie (w chmurze przychodzą z `livePush`). */
export const liveTicksLocal = (classId: string): Record<string, MemberTicks> | null => (cloudMode() ? null : (readAll()[classId]?.ticks ?? null));

export interface LiveRead {
  classId: string;
  pub: LivePublic;
  mine: LiveMine;
  self: boolean;
  ticks: MemberTicks;
  /** Ile ms temu trener wysłał ten stan (liczone po stronie serwera, więc zegary urządzeń nie muszą się zgadzać). */
  age: number;
}

/** Uczestnik: trwające zajęcia, w których jest na liście (stoper, jego stacja); null, gdy takich nie ma. */
export async function liveMe(clientId: string): Promise<LiveRead | null> {
  if (!cloudMode()) {
    const rows = readAll();
    const now = Date.now();
    const r = Object.values(rows).find((x) => alive(x, now) && x.pub && x.members[clientId]);
    if (!r?.pub) return null;
    // znacznik „telefon połączony” (bez budzenia innych kart: to nie jest zmiana stanu zajęć)
    r.ticks = { ...r.ticks, [clientId]: { ...r.ticks[clientId], seen: new Date(now).toISOString() } };
    try {
      localStorage.setItem(KEY, JSON.stringify(rows));
    } catch {
      // bez znacznika
    }
    return { classId: r.classId, pub: r.pub, mine: r.members[clientId], self: r.self, ticks: r.ticks[clientId] ?? {}, age: now - r.updatedAt };
  }
  const { data, error } = await supabase.rpc('class_live_me', { p_client_id: clientId });
  if (error) {
    if (MISSING.test(`${error.code ?? ''} ${error.message ?? ''}`)) return null;
    throw new Error(error.message);
  }
  const d = data as (Omit<LiveRead, 'age'> & { age?: number }) | null;
  return d?.pub && d.mine ? { ...d, ticks: d.ticks ?? {}, age: Number(d.age) || 0 } : null;
}

/** Uczestnik odhacza WŁASNĄ serię (tylko tę, którą trener teraz otworzył), prosi o pomoc albo zgłasza „za ciężko”. */
export async function liveTick(clientId: string, classId: string, patch: { key?: string; on?: boolean; help?: boolean; hard?: boolean }): Promise<boolean> {
  if (!cloudMode()) {
    const rows = readAll();
    const r = rows[classId];
    const mine = r?.members[clientId];
    if (!alive(r) || !mine || mine.left) return false;
    const at = new Date().toISOString();
    const t: MemberTicks = { ...r.ticks[clientId], seen: at };
    if (patch.key != null) {
      if (!r.self) return false;
      const done = { ...t.done };
      if (patch.on === false) delete done[patch.key];
      else if (mine.open.includes(patch.key)) done[patch.key] = at;
      else return false;
      t.done = done;
    }
    if (patch.help != null) t.help = patch.help ? at : null;
    if (patch.hard != null) t.hard = patch.hard ? at : null;
    r.ticks = { ...r.ticks, [clientId]: t };
    writeAll(rows);
    return true;
  }
  const { error } = await supabase.rpc('class_live_tick', { p_client_id: clientId, p_class_id: classId, p_key: patch.key ?? null, p_on: patch.on ?? true, p_help: patch.help ?? null, p_hard: patch.hard ?? null });
  if (error) throw new Error(error.message);
  return true;
}

/** Ekran sali: kod z telefonu trenera → klucz połączenia; `bad` — zły albo nieważny kod, `busy` — za dużo prób. */
export async function liveJoin(raw: string): Promise<{ token: string } | 'bad' | 'busy'> {
  const code = cleanCode(raw);
  if (code.length !== 6) return 'bad';
  if (!cloudMode()) {
    const r = Object.values(readAll()).find((x) => alive(x) && x.code === code);
    return r ? { token: r.token } : 'bad';
  }
  const { data, error } = await supabase.rpc('class_live_join', { p_code: code });
  if (error) {
    if (/Za dużo prób/.test(error.message ?? '')) return 'busy';
    throw fail(error);
  }
  const token = (data as { token?: string } | null)?.token;
  return token ? { token } : 'bad';
}

/** Ekran sali: stan zajęć po kluczu; null, gdy zajęcia się skończyły albo klucz jest nieważny. */
export async function liveScreen(token: string): Promise<{ pub: LivePublic; age: number } | null> {
  if (!cloudMode()) {
    const now = Date.now();
    const r = Object.values(readAll()).find((x) => x.token === token && x.expiresAt > now);
    return r?.pub ? { pub: r.endedAt ? { ...r.pub, ended: true } : r.pub, age: now - r.updatedAt } : null;
  }
  const { data, error } = await supabase.rpc('class_live_screen', { p_token: token });
  if (error) throw fail(error);
  const d = data as { pub?: LivePublic; age?: number } | null;
  return d?.pub ? { pub: d.pub, age: Number(d.age) || 0 } : null;
}

/** Adres ekranu sali do wpisania na telewizorze. */
export const screenUrl = () => `${location.origin}/app/?ekran`;
