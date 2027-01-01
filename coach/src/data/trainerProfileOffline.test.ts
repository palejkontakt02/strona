import { beforeEach, expect, it, vi } from 'vitest';

/* Profil trenera, gdy pierwszy odczyt z chmury się nie udał: zapis z pustego ekranu nie może nadpisać bazy. */
const st = vi.hoisted(() => ({ rows: {} as Record<string, { data: Record<string, unknown> } | null>, offline: true }));
vi.mock('./config', () => ({ cloudMode: () => true }));
vi.mock('./supabase', () => ({
  supabase: {
    from: (t: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => (st.offline ? { data: null, error: { message: 'TypeError: Failed to fetch' } } : { data: st.rows[t] ?? null, error: null }) }) }),
      upsert: async (r: { data: Record<string, unknown> }) => (st.offline ? { error: { message: 'TypeError: Failed to fetch' } } : ((st.rows[t] = { data: r.data }), { error: null })),
    }),
  },
}));
import { getTrainerProfileCache, reloadTrainerProfile, saveTrainerProfile } from './trainerProfile';

const tick = () => new Promise((ok) => setTimeout(ok, 5));
beforeEach(() => {
  st.rows = { trainer_profile: { data: { name: 'Seba', phone: '600', bankName: 'Bank' } }, trainer_private: { data: {} } };
});

it('nieudany odczyt: zapis czeka na prawdziwy profil i dopisuje tylko zmienione pola', async () => {
  getTrainerProfileCache();
  await tick();
  expect((await saveTrainerProfile({ phone: '700' })).ok).toBe(false); // dalej bez sieci: nic nie udaje zapisu
  expect(st.rows.trainer_profile?.data).toEqual({ name: 'Seba', phone: '600', bankName: 'Bank' });
  st.offline = false;
  expect((await saveTrainerProfile({ phone: '700' })).ok).toBe(true);
  expect(st.rows.trainer_profile?.data).toEqual({ name: 'Seba', phone: '700', bankName: 'Bank' });
});

it('powrót do aplikacji bez zasięgu nie czyści wczytanego profilu', async () => {
  st.offline = false;
  reloadTrainerProfile();
  await tick();
  expect(getTrainerProfileCache()?.name).toBe('Seba');
  st.offline = true;
  reloadTrainerProfile();
  await tick();
  expect(getTrainerProfileCache()?.name).toBe('Seba');
});
