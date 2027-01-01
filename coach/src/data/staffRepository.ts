/**
 * Dane panelu dla współpracownika (asystent / specjalista).
 * Chmura: odczyt jednym wywołaniem staff_snapshot (baza sama okraja dane), zapis tylko tam, gdzie pozwalają reguły
 * z sekcji 49 (wizyty, plany, ćwiczenia, lista płatności). Demo: ta sama logika na danych lokalnych (lib/staffPerms.ts).
 */
import { applyChanges, normalizeDb, type Change, type Db, type Repository } from './db';
import { supabase } from './supabase';
import { loadProfileCloud } from './trainerProfile';
import { staffCanWrite, staffDbView, type ClientAccess, type StaffMember } from '../lib/staffPerms';
import { localAccess, localStaffMember, logLocal } from './staff';

/** Błąd uprawnień z czytelną wiadomością (sklep pokazuje ją zamiast „sprawdź internet”). */
export const permError = (message: string) => Object.assign(new Error(message), { code: '42501', permission: true });
const onlyTrainer = async () => {
  throw permError('To może zrobić tylko trener albo sam podopieczny.');
};

/** Wspólne: metody, których współpracownik nie używa. */
const readOnlyParts = {
  replaceAll: onlyTrainer,
  saveCheckin: onlyTrainer,
  saveHabitDay: onlyTrainer,
  addClientNote: onlyTrainer,
  addMeasurement: onlyTrainer,
  saveIntake: onlyTrainer,
  saveClientEntry: onlyTrainer,
  saveDayTags: onlyTrainer,
} satisfies Partial<Repository>;

export interface StaffSnapshot {
  me: StaffMember;
  access: ClientAccess[];
  db: Db;
}

/** Odczyt z bazy (sekcja 49). */
export async function fetchStaffSnapshot(): Promise<StaffSnapshot> {
  const { data, error } = await supabase.rpc('staff_snapshot');
  if (error) throw error;
  const s = data as Partial<Db> & { me: StaffMember; access: ClientAccess[] };
  return { me: s.me, access: s.access ?? [], db: normalizeDb(s) };
}

export function createStaffCloudRepository(first?: StaffSnapshot): Repository {
  let last: Db | null = first?.db ?? null;
  let me = first?.me ?? null;
  let access = first?.access ?? [];
  let useFirst = !!first;
  return {
    ...readOnlyParts,
    async outboxScope() {
      const id = (await supabase.auth.getSession().catch(() => null))?.data.session?.user.id;
      return `staff:${id ?? 'anon'}`;
    },
    async load() {
      if (useFirst && last) {
        useFirst = false;
        return last;
      }
      const s = await fetchStaffSnapshot();
      last = s.db;
      me = s.me;
      access = s.access;
      return s.db;
    },
    async apply(changes: Change[], signal?: AbortSignal) {
      if (!me || !last) throw permError('Brak dostępu. Odśwież aplikację.');
      const sig = <T extends { abortSignal(s: AbortSignal): T }>(q: T): T => (signal ? q.abortSignal(signal) : q);
      for (const ch of changes) {
        const w = staffCanWrite(me, ch, last, access);
        if (!w.ok) throw permError(w.reason);
        if (w.ok && w.silent) continue;
        if (ch.col === 'clients' && ch.op === 'put') {
          // tylko lista płatności (pozostałe pola i tak odrzuci baza)
          const { error } = await supabase.rpc('staff_save_payments', { p_client_id: ch.item.id, p_payments: ch.item.payments });
          if (error) throw error;
        } else if (ch.op === 'del') {
          const { error } = await sig(supabase.from(ch.col).delete().eq('id', ch.id));
          if (error) throw error;
        } else {
          const item = ch.item as unknown as { id: string; clientId?: string };
          const row: Record<string, unknown> = { id: item.id, data: item, updated_at: new Date().toISOString() };
          if (ch.col !== 'library') row.client_id = String(item.clientId);
          const { error } = await sig(supabase.from(ch.col).upsert(row));
          if (error) throw error;
        }
        last = applyChanges(last, [ch]);
      }
    },
    loadTrainerProfile: loadProfileCloud,
  };
}

/**
 * Demo: panel „jako asystent / specjalista” na danych lokalnych. Widok okrojony jak w bazie, zapis tylko dozwolonych
 * zmian; przy profilu podopiecznego przenosimy wyłącznie listę płatności (reszta prawdziwego profilu zostaje).
 */
export function createStaffDemoRepository(base: Repository, memberId: string): Repository {
  const who = () => {
    const me = localStaffMember(memberId);
    if (!me) throw permError('Nie ma takiego współpracownika.');
    return { me, access: localAccess() };
  };
  let full: Db | null = null;
  return {
    ...readOnlyParts,
    async load() {
      full = await base.load();
      const { me, access } = who();
      return staffDbView(full, me, access);
    },
    async apply(changes: Change[]) {
      full = full ?? (await base.load());
      const { me, access } = who();
      const view = staffDbView(full, me, access);
      const real: Change[] = [];
      for (const ch of changes) {
        const w = staffCanWrite(me, ch, view, access);
        if (!w.ok) throw permError(w.reason);
        if (w.silent) continue;
        if (ch.col === 'clients' && ch.op === 'put') {
          const cur = full.clients.find((c) => c.id === ch.item.id);
          if (!cur || JSON.stringify(cur.payments) === JSON.stringify(ch.item.payments)) continue;
          real.push({ op: 'put', col: 'clients', item: { ...cur, payments: ch.item.payments } });
        } else real.push(ch);
        logLocal({ staffId: me.id, action: w.action, kind: w.kind, clientId: w.clientId, label: w.label });
      }
      if (real.length) {
        await base.apply(real);
        full = applyChanges(full, real);
      }
    },
    loadTrainerProfile: base.loadTrainerProfile,
  };
}
