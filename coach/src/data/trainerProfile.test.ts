import { beforeEach, describe, expect, it, vi } from 'vitest';

/* Zapis profilu w chmurze: cele miesiąca i dojazdy idą do trainer_private (tylko trener), reszta do trainer_profile. */

type Row = { data: Record<string, unknown> } | null;
const state = vi.hoisted(() => ({
  rows: { trainer_profile: null, trainer_private: null } as Record<string, { data: Record<string, unknown> } | null>,
  /** Błąd zwracany dla tabeli (np. brak tabeli). */
  fail: {} as Record<string, { message: string; code?: string } | undefined>,
  upserts: [] as { table: string; data: Record<string, unknown> }[],
}));

vi.mock('./supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => (state.fail[table] ? { data: null, error: state.fail[table] } : { data: state.rows[table], error: null }) }) }),
      upsert: async (row: { data: Record<string, unknown> }) => {
        if (state.fail[table]) return { error: state.fail[table] };
        state.upserts.push({ table, data: row.data });
        state.rows[table] = { data: row.data };
        return { error: null };
      },
    }),
  },
}));

import { loadProfileCloud, resetPrivateStateForTests, saveProfileCloud } from './trainerProfile';

const goals = { month: '2026-12', revenue: 9000, visits: 60 };
const travel = { 'a|b': 20 };
const MISSING = { message: 'Could not find the table public.trainer_private in the schema cache', code: 'PGRST205' };
const set = (profile: Row, priv: Row) => {
  state.rows.trainer_profile = profile;
  state.rows.trainer_private = priv;
};

beforeEach(() => {
  set(null, null);
  state.fail = {};
  state.upserts = [];
  resetPrivateStateForTests();
});

describe('profil trenera w chmurze: część prywatna', () => {
  it('odczyt skleja profil z celami i dojazdami z tabeli prywatnej', async () => {
    set({ data: { name: 'Seba' } }, { data: { monthGoals: goals, travel } });
    expect(await loadProfileCloud()).toEqual({ name: 'Seba', monthGoals: goals, travel });
  });

  it('wiersz prywatny wygrywa ze starymi wartościami w profilu', async () => {
    set({ data: { name: 'Seba', monthGoals: { month: '2026-11', revenue: 1 }, travel: { 'x|y': 5 } } }, { data: { monthGoals: goals } });
    expect(await loadProfileCloud()).toEqual({ name: 'Seba', monthGoals: goals });
  });

  it('zapis: cele i dojazdy nie trafiają do trainer_profile', async () => {
    set({ data: { name: 'Seba' } }, { data: {} });
    const prev = await loadProfileCloud();
    await saveProfileCloud({ ...prev, monthGoals: goals, travel }, prev);
    expect(state.rows.trainer_private?.data).toEqual({ monthGoals: goals, travel });
    expect(state.upserts.filter((u) => u.table === 'trainer_profile')).toEqual([]); // część widoczna bez zmian
    await saveProfileCloud({ ...prev, name: 'Sebastian', monthGoals: goals, travel }, { ...prev, monthGoals: goals, travel });
    expect(state.rows.trainer_profile?.data).toEqual({ name: 'Sebastian' });
    expect(state.upserts.filter((u) => u.table === 'trainer_private')).toHaveLength(1); // bez drugiego zapisu
    expect(JSON.stringify(state.rows.trainer_profile)).not.toMatch(/monthGoals|travel|9000/);
  });

  it('przed migracją: stare wartości z profilu są widoczne, a pierwszy zapis przenosi je do tabeli prywatnej', async () => {
    set({ data: { name: 'Seba', monthGoals: goals, travel } }, null);
    const prev = await loadProfileCloud();
    expect(prev.monthGoals).toEqual(goals);
    await saveProfileCloud({ ...prev, phone: '600' }, prev);
    expect(state.rows.trainer_private?.data).toEqual({ monthGoals: goals, travel });
    expect(state.rows.trainer_profile?.data).toEqual({ name: 'Seba', phone: '600' });
  });

  it('brak tabeli prywatnej: aplikacja działa, zapis zostaje po staremu w profilu', async () => {
    state.fail.trainer_private = MISSING;
    set({ data: { name: 'Seba', monthGoals: goals } }, null);
    const prev = await loadProfileCloud();
    expect(prev).toEqual({ name: 'Seba', monthGoals: goals });
    await saveProfileCloud({ ...prev, travel }, prev);
    expect(state.rows.trainer_profile?.data).toEqual({ name: 'Seba', monthGoals: goals, travel });
    // tabela pojawia się (sekcja 53 uruchomiona): kolejny odczyt i zapis idą już w nowe miejsce
    state.fail = {};
    set({ data: { name: 'Seba' } }, { data: { monthGoals: goals, travel } });
    const again = await loadProfileCloud();
    await saveProfileCloud({ ...again, monthGoals: { ...goals, revenue: 10000 } }, again);
    expect(state.rows.trainer_private?.data.monthGoals).toEqual({ ...goals, revenue: 10000 });
    expect(state.rows.trainer_profile?.data).toEqual({ name: 'Seba' });
  });

  it('błąd odczytu tabeli prywatnej (np. sieć) nie wysypuje odczytu profilu', async () => {
    state.fail.trainer_private = { message: 'Failed to fetch' };
    set({ data: { name: 'Seba' } }, null);
    expect(await loadProfileCloud()).toEqual({ name: 'Seba' });
    // zapis celów przy trwającym błędzie nie udaje, że się udał, i nie wpisuje celów do profilu
    await expect(saveProfileCloud({ name: 'Seba', monthGoals: goals }, { name: 'Seba' })).rejects.toBeTruthy();
    expect(state.upserts).toEqual([]);
  });

  it('zapis po chwilowym błędzie odczytu nie kasuje celów ani dojazdów z bazy', async () => {
    set({ data: { name: 'Seba' } }, { data: { monthGoals: goals, travel } });
    state.fail.trainer_private = { message: 'Failed to fetch' };
    const prev = await loadProfileCloud();
    expect(prev.monthGoals).toBeUndefined();
    state.fail = {};
    await saveProfileCloud({ ...prev, phone: '600' }, prev);
    expect(state.rows.trainer_private?.data).toEqual({ monthGoals: goals, travel });
    expect(state.rows.trainer_profile?.data).toEqual({ name: 'Seba', phone: '600' });
  });

  it('usunięcie celów czyści wiersz prywatny', async () => {
    set({ data: { name: 'Seba' } }, { data: { monthGoals: goals } });
    const prev = await loadProfileCloud();
    await saveProfileCloud({ name: 'Seba' }, prev);
    expect(state.rows.trainer_private?.data).toEqual({});
  });
});
