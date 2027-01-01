import { readSnapshot, saveSnapshot } from './snapshot';
import { isNetworkError } from './outbox';
import type { LiveMark } from '../domain';
import type { Appointment, Checkin, ClientNote, Measurement } from '../domain';
import type { Intake } from '../lib/intake';
import { normalizeDb, type Change, type Collection, type Db, type Repository } from './db';
import { supabase } from './supabase';
import { SUPABASE_URL } from './config';
import { loadProfileCloud, saveProfileCloud } from './trainerProfile';
import { leadToRow, normalizeLeads } from '../lib/leads';
import { mergeSeen, mergeSignups } from '../lib/groups';
import type { AnnSeen, ClassSignup, Group, GroupClass } from '../domain';

const TABLES: Collection[] = ['clients', 'plans', 'sessions', 'appointments', 'library', 'locations', 'trainer_notes', 'groups', 'group_classes'];
/** Tabele dodane później (SQL może nie być jeszcze uruchomiony) — brak tabeli nie blokuje aplikacji. */
const OPTIONAL: Collection[] = ['trainer_notes', 'groups', 'group_classes'];
const PAGE = 1000;

type Row = { id: string; data: unknown; client_id?: string; email?: string | null; updated_at?: string };

function toRow(col: Collection, item: { id: string } & Record<string, unknown>): Row {
  const row: Row = { id: item.id, data: item, updated_at: new Date().toISOString() };
  if (col === 'clients') row.email = typeof item.email === 'string' && item.email ? item.email.trim().toLowerCase() : null;
  if (col === 'plans' || col === 'sessions' || col === 'appointments' || col === 'trainer_notes') row.client_id = String(item.clientId);
  // zajęcia grupowe: grupa i data w kolumnach (reguły dostępu i indeks w bazie, sekcja 62)
  if (col === 'group_classes') Object.assign(row, { group_id: typeof item.groupId === 'string' ? item.groupId : null, date: item.date });
  return row;
}

async function selectAll(table: Collection): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    // stała kolejność — bez niej strony po 1000 wierszy mogą pominąć albo zdublować wiersze
    const { data, error } = await supabase.from(table).select('data').order('id').range(from, from + PAGE - 1);
    // tylko BRAK tabeli (SQL jeszcze nie uruchomiony) — chwilowy błąd sieci nie może udawać pustej listy notatek
    if (error && OPTIONAL.includes(table) && /does not exist|schema cache|relation|PGRST205|42P01/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) return out;
    if (error) throw error;
    out.push(...(data ?? []).map((r) => (r as { data: unknown }).data));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const MISSING = /does not exist|schema cache|relation|PGRST202|PGRST205|42P01|42883/i;

/**
 * Grupy i zajęcia grupowe (sekcja 62). Trener czyta tabele: `data` + osobna kolumna z wpisami podopiecznych
 * (groups.seen — kto otworzył ogłoszenie, group_classes.rpc — zapisy z aplikacji), łączone tutaj; zapis trenera
 * nie nadpisuje tych kolumn. Podopieczny dostaje wersję okrojoną z funkcji client_groups / client_group_classes.
 * Brak tabel albo funkcji (SQL jeszcze nie uruchomiony) = pusta lista.
 */
async function selectGroups(table: 'groups' | 'group_classes', role: 'trainer' | 'client'): Promise<unknown[]> {
  if (role === 'client') {
    const { data, error } = await supabase.rpc(table === 'groups' ? 'client_groups' : 'client_group_classes');
    if (error && MISSING.test(`${error.code ?? ''} ${error.message ?? ''}`)) return [];
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }
  const extra = table === 'groups' ? 'seen' : 'rpc';
  const out: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select(`data, ${extra}`).order('id').range(from, from + PAGE - 1);
    if (error && MISSING.test(`${error.code ?? ''} ${error.message ?? ''}`)) return out;
    if (error) throw error;
    for (const r of (data ?? []) as unknown as { data: unknown; seen?: unknown; rpc?: unknown }[]) {
      if (!r.data || typeof r.data !== 'object') continue;
      if (table === 'groups') out.push(mergeSeen(r.data as Group, r.seen as Record<string, Record<string, AnnSeen>> | null));
      else out.push({ ...(r.data as GroupClass), signups: mergeSignups((r.data as GroupClass).signups, Array.isArray(r.rpc) ? (r.rpc as ClassSignup[]) : []) });
    }
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/** Miejsca dla podopiecznego: nazwa, adres, kolor — bez stawki klubu i wypłat trenera. */
async function selectClientLocations(): Promise<unknown[]> {
  const { data, error } = await supabase.rpc('client_locations');
  if (error) {
    // funkcji jeszcze nie ma (SQL nie uruchomiony) — odczyt jak dotąd
    if (/does not exist|schema cache|PGRST202|42883/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) return selectAll('locations');
    throw error;
  }
  return Array.isArray(data) ? data : [];
}

/**
 * Dane w Supabase: każda kolekcja to tabela (id, data jsonb). Reguły RLS decydują,
 * co widzi trener (wszystko), a co klient (tylko swoje).
 * `role` = 'client': klient zapisuje tylko treningi, a check-iny przez funkcję.
 */
export function createSupabaseRepository(role: 'trainer' | 'client'): Repository {
  const repo: Repository = {
    async outboxScope() {
      // konto z sesji zapisanej w przeglądarce — bez sieci i bez odświeżania tokenu (kolejka offline jest per konto)
      let id: string | undefined;
      try {
        const raw = localStorage.getItem(`sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`);
        id = raw ? (JSON.parse(raw) as { user?: { id?: string } }).user?.id : undefined;
      } catch {
        // brak localStorage
      }
      if (!id) id = (await supabase.auth.getSession().catch(() => null))?.data.session?.user.id;
      return `${role}:${id ?? 'anon'}`;
    },

    async loadCached() {
      const snap = await readSnapshot(`snap:${await repo.outboxScope!()}`).catch(() => null);
      return snap?.db ? normalizeDb(snap.db) : null;
    },

    async saveCached(db: Db) {
      await saveSnapshot(`snap:${await repo.outboxScope!()}`, db);
    },

    async load() {
      const scope = `snap:${await repo.outboxScope!()}`;
      try {
        // podopieczny: miejsca bez stawek klubu i wypłat (funkcja client_locations, sekcja 56); starsza baza — zwykły odczyt
        const lists = await Promise.all(TABLES.map((t) => (t === 'groups' || t === 'group_classes' ? selectGroups(t, role) : role === 'client' && t === 'locations' ? selectClientLocations() : selectAll(t))));
        const db = normalizeDb(Object.fromEntries(TABLES.map((t, i) => [t, lists[i]])) as Partial<Db>);
        void saveSnapshot(scope, db);
        repo.stale = false;
        return db;
      } catch (e) {
        // bez internetu: ostatnie dane z tego urządzenia (zapisy idą do kolejki i wyślą się po powrocie sieci)
        const snap = isNetworkError(e) ? await readSnapshot(scope) : null;
        if (snap) {
          repo.stale = true;
          return normalizeDb(snap.db);
        }
        throw e;
      }
    },

    async apply(changes: Change[], signal?: AbortSignal) {
      const sig = <T extends { abortSignal(s: AbortSignal): T }>(q: T): T => (signal ? q.abortSignal(signal) : q);
      for (const ch of changes) {
        if (ch.op === 'del') {
          const { data, error } = await sig(supabase.from(ch.col).delete().eq('id', ch.id).select('id'));
          if (error) throw error;
          // podopieczny: baza po cichu nie usunęła (brak uprawnień) — błąd zamiast udawanego sukcesu;
          // wiersza już nie ma (ponowiona wysyłka z kolejki po zgubionej odpowiedzi) — usunięcie się udało
          if (role === 'client' && !data?.length) {
            const still = await supabase.from(ch.col).select('id').eq('id', ch.id).maybeSingle();
            if (still.error) throw still.error;
            if (still.data) throw Object.assign(new Error('Nie udało się usunąć. Zapytaj trenera.'), { code: '42501' });
          }
          continue;
        }
        const row = toRow(ch.col, ch.item as unknown as { id: string } & Record<string, unknown>);
        // Klient zapisuje tylko swoje treningi (rozliczenie pilnuje baza: hardening.sql); wizyt nie zmienia.
        if (role === 'client' && ch.col !== 'sessions') continue;
        const { error } = await sig(supabase.from(ch.col).upsert(row));
        if (error && (ch.col === 'groups' || ch.col === 'group_classes') && /does not exist|schema cache|relation/i.test(error.message)) throw new Error('Brak tabel grup. Uruchom w Supabase sekcję 62 z hardening.sql.');
        if (error && OPTIONAL.includes(ch.col) && /does not exist|schema cache|relation/i.test(error.message)) throw new Error('Brak tabeli trainer_notes. Uruchom w Supabase sekcję 15 z hardening.sql.');
        if (error) throw error;
      }
    },

    async replaceAll(next: Db) {
      for (const t of TABLES) {
        // najpierw nowe wiersze, potem usunięcie zbędnych: przerwane połączenie nie zostawia pustej tabeli
        const old: string[] = [];
        let missing = false;
        for (let from = 0; ; from += PAGE) {
          const { data, error } = await supabase.from(t).select('id').order('id').range(from, from + PAGE - 1);
          // tylko BRAK tabeli: chwilowy błąd sieci nie może po cichu pominąć grup albo notatek przy wczytywaniu kopii
          if (error && OPTIONAL.includes(t) && MISSING.test(`${error.code ?? ''} ${error.message ?? ''}`)) {
            missing = true;
            break;
          }
          if (error) throw error;
          old.push(...(data ?? []).map((r) => (r as { id: string }).id));
          if (!data || data.length < PAGE) break;
        }
        if (missing) continue;
        const rows = ((next[t] ?? []) as unknown as ({ id: string } & Record<string, unknown>)[]).map((item) => toRow(t, item));
        for (let i = 0; i < rows.length; i += 500) {
          const { error: e2 } = await supabase.from(t).upsert(rows.slice(i, i + 500));
          if (e2) throw e2;
        }
        const keepIds = new Set(rows.map((r) => r.id as string));
        const gone = old.filter((id) => !keepIds.has(id));
        for (let i = 0; i < gone.length; i += 100) {
          const { error: e3 } = await supabase.from(t).delete().in('id', gone.slice(i, i + 100));
          if (e3) throw e3;
        }
      }
    },

    async saveHabitDay(clientId: string, date: string, done: string[]) {
      const { error } = await supabase.rpc('save_habit_day', { p_client_id: clientId, p_date: date, p_done: done });
      if (error) throw error;
      // kontrola: stara wersja funkcji w bazie bywa cofana przez strażnika profilu — wtedy zapis „znika”
      const { data } = await supabase.from('clients').select('data').eq('id', clientId).maybeSingle();
      const log = ((data as { data?: { habitLog?: { date: string; done: string[] }[] } } | null)?.data?.habitLog ?? []).find((d) => d.date === date)?.done ?? [];
      if (data && (log.length !== done.length || done.some((x) => !log.includes(x)))) throw new Error('DB_OUTDATED');
    },

    async addClientNote(clientId: string, note: ClientNote) {
      const { error } = await supabase.rpc('add_client_note', { p_client_id: clientId, p_note: note });
      if (error) throw error;
    },

    async chatOp(clientId, op) {
      const { error } =
        op.t === 'edit'
          ? await supabase.rpc('edit_message', { p_client_id: clientId, p_id: op.id, p_text: op.text })
          : op.t === 'talk'
            ? await supabase.rpc('talk_save', { p_client_id: clientId, p_op: op.op, p_id: op.id, p_text: op.text ?? null })
            : await supabase.rpc('save_bad_day', { p_client_id: clientId, p_plan: op.plan });
      if (error && /schema cache|does not exist|PGRST202/i.test(`${error.code ?? ''} ${error.message}`)) throw new Error('DB_OUTDATED');
      if (error) throw error;
    },

    loadTrainerProfile: loadProfileCloud,

    // zainteresowani: tabela leads (sekcja 43), tylko trener — podopieczny nie ma tych metod
    ...(role === 'trainer'
      ? {
          async loadLeads() {
            const { data, error } = await supabase.from('leads').select('*').order('created_at', { ascending: false }).limit(1000);
            // brak tabeli (SQL jeszcze nie uruchomiony) — zakładka się nie pokazuje
            if (error && /does not exist|schema cache|relation|PGRST205|42P01/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) return null;
            if (error) throw error;
            return normalizeLeads(data);
          },
          async saveLead(lead) {
            const { error } = await supabase.from('leads').upsert(leadToRow(lead));
            if (error) throw error;
          },
          async deleteLead(id) {
            const { error } = await supabase.from('leads').delete().eq('id', id);
            if (error) throw error;
          },
        } satisfies Pick<Repository, 'loadLeads' | 'saveLead' | 'deleteLead'>
      : {}),
    saveTrainerProfile: saveProfileCloud,

    async pollLive() {
      const { data, error } = await supabase.from('clients').select('id, liveBy:data->liveBy, athleteLive:data->athleteLive');
      if (error) throw error;
      return ((data ?? []) as { id: string; liveBy?: LiveMark | null; athleteLive?: LiveMark | null }[]).map((r) => ({
        id: r.id,
        liveBy: r.liveBy ?? undefined,
        athleteLive: r.athleteLive ?? undefined,
      }));
    },

    async movePlanWorkout(planId, workoutId, date, from) {
      const { error } = await supabase.rpc('move_plan_workout', { p_plan_id: planId, p_workout_id: workoutId, p_date: date, p_from: from ?? null });
      if (error && /function|schema cache|does not exist/i.test(error.message)) throw new Error('DB_OUTDATED');
      if (error) throw error;
    },
    async skipPlanWorkout(planId, workoutId, reason, undo) {
      const { error } = await supabase.rpc('skip_plan_workout', { p_plan_id: planId, p_workout_id: workoutId, p_reason: reason ?? null, p_undo: undo });
      if (error && /function|schema cache|does not exist/i.test(error.message)) throw new Error('DB_OUTDATED');
      if (error) throw error;
    },
    async setAthleteLive(clientId, mark) {
      const { error } = await supabase.rpc('set_athlete_live', { p_client_id: clientId, p_mark: mark });
      if (error && /function|schema cache|does not exist/i.test(error.message)) throw new Error('DB_OUTDATED');
      if (error) throw error;
    },

    // zajęcia grupowe (sekcja 62): podopieczny zapisuje / wypisuje tylko siebie; baza pilnuje limitu miejsc i listy rezerwowej
    async classSignup(clientId, ref, on) {
      const { data, error } = await supabase.rpc('client_class_signup', { p_client_id: clientId, p_class_id: ref.id ?? null, p_group_id: ref.groupId ?? null, p_date: ref.date, p_time: ref.time, p_on: on });
      if (error && /function|schema cache|does not exist/i.test(error.message)) throw new Error('DB_OUTDATED');
      if (error) throw error;
      if (!data) throw new Error('Nie ma takich zajęć');
      return data as GroupClass;
    },
    async markAnn(clientId, groupId, annId, reply) {
      const { error } = await supabase.rpc('client_group_ann_seen', { p_client_id: clientId, p_group_id: groupId, p_ann_id: annId, p_reply: reply ?? null });
      if (error && /function|schema cache|does not exist/i.test(error.message)) throw new Error('DB_OUTDATED');
      if (error) throw error;
    },

    async myReferrals(clientId) {
      const { data, error } = await supabase.rpc('client_referrals', { p_client_id: clientId });
      if (error) throw error;
      return ((data ?? []) as { name: string; state: string }[]).map((x) => ({ name: x.name, state: x.state === 'trenuje' ? 'trenuje' : 'zgłoszenie' }));
    },

    async respondAppointment(id, kind, reason) {
      // funkcja w bazie: sekcja 23 w hardening.sql (podopieczny nie zapisuje wizyt bezpośrednio)
      const { data, error } = await supabase.rpc('client_respond_appointment', { p_id: id, p_kind: kind, p_reason: reason ?? null });
      if (error && /function|schema cache|does not exist/i.test(error.message)) throw new Error('DB_OUTDATED');
      if (error) throw error;
      return (data as Appointment | null) ?? null;
    },

    async saveIntake(clientId: string, intake: Intake) {
      const { error } = await supabase.rpc('save_intake', { p_client_id: clientId, p_intake: intake });
      if (error) throw error;
      // stara wersja save_intake (przed sekcją 18) gubi listę plików — sprawdzamy, czy się zapisała
      if (intake.files?.length) {
        const { data } = await supabase.from('clients').select('data').eq('id', clientId).maybeSingle();
        const saved = (data as { data?: { intake?: { files?: unknown[] } } } | null)?.data?.intake?.files;
        if (data && (saved?.length ?? 0) !== intake.files.length) throw new Error('DB_OUTDATED');
      }
    },

    async addMeasurement(clientId: string, m: Measurement) {
      const { error } = await supabase.rpc('add_measurement', { p_client_id: clientId, p_meas: m });
      if (error) throw error;
    },

    async saveClientEntry(clientId, kind, entry) {
      // funkcja w bazie: sekcja 19 w hardening.sql (raporty tygodniowe, zdjęcia sylwetki, makro i kroki)
      // zgody RODO i prośba o usunięcie konta — osobna funkcja (sekcja 24), tylko sam podopieczny
      const { error } = await supabase.rpc(kind === 'consents' ? 'save_consent' : kind === 'dayExtra' ? 'save_day_extra' : kind === 'uiPrefs' ? 'save_client_ui' : kind === 'prefs' ? 'save_athlete_pref' : 'save_client_entry', { p_client_id: clientId, p_kind: kind, p_entry: entry });
      if (error && /function|schema cache|does not exist|Nieznany rodzaj wpisu/i.test(error.message)) throw new Error('DB_OUTDATED');
      if (error) throw error;
      // tłuszcze, węglowodany i zrzut w dayLog — sekcja 22; starsza wersja funkcji po cichu je pomija
      const d = entry as { date?: string; fat?: number; carbs?: number; shot?: string };
      if (kind === 'dayLog' && (d.fat != null || d.carbs != null || d.shot)) {
        const { data } = await supabase.from('clients').select('data').eq('id', clientId).maybeSingle();
        const row = ((data as { data?: { dayLog?: typeof d[] } } | null)?.data?.dayLog ?? []).find((x) => x.date === d.date);
        if (data && (!row || (d.fat != null && row.fat == null) || (d.carbs != null && row.carbs == null) || (!!d.shot && !row.shot))) throw new Error('DB_OUTDATED_22');
      }
    },

    async saveDayTags(clientId, entry) {
      // osobna tabela (sekcja 74): zapis i odczyt tylko sam podopieczny
      const row = { client_id: clientId, date: entry.date, tags: entry.tags, share: entry.share, share_alcohol: entry.shareAlcohol, updated_at: new Date().toISOString() };
      const { error } = entry.tags.length
        ? await supabase.from('client_day_tags').upsert(row)
        : await supabase.from('client_day_tags').delete().eq('client_id', clientId).eq('date', entry.date);
      if (error && /does not exist|schema cache|relation/i.test(error.message)) throw new Error('DB_OUTDATED');
      if (error) throw error;
    },

    async saveCheckin(clientId: string, checkin: Checkin) {
      const { error } = await supabase.rpc('save_checkin', { p_client_id: clientId, p_checkin: checkin });
      if (error) throw error;
      const { data } = await supabase.from('clients').select('data').eq('id', clientId).maybeSingle();
      const saved = ((data as { data?: { checkins?: { date: string }[] } } | null)?.data?.checkins ?? []).some((c) => c.date === checkin.date);
      if (data && !saved) throw new Error('DB_OUTDATED');
    },
  };
  return repo;
}
