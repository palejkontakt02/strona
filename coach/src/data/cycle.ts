import { useCallback, useEffect, useState } from 'react';
import { normalizeCycle, type CycleData } from '../lib/cycle';
import { cloudMode } from './config';
import { supabase } from './supabase';

/**
 * Cykl menstruacyjny podopiecznej — dane o zdrowiu (art. 9 RODO), dlatego OSOBNO od danych klienta:
 * w chmurze tabela `client_cycle` (sekcja 50 w hardening.sql): zapis i odczyt tylko sama podopieczna,
 * trener nie czyta tabeli: funkcja cycle_for_trainer oddaje mu same daty początku, tylko gdy `share = true`
 * (reguła w bazie, nie w aplikacji); objawy widzi tylko podopieczna. Wyłączenie śledzenia
 * usuwa wiersz. Lokalnie (tryb demo): localStorage; podgląd trenera widzi dane tylko po zgodzie, jak w chmurze.
 * Logika: lib/cycle.ts.
 */
const LOCAL_KEY = (clientId: string) => `fitowa-cycle:${clientId}`;

async function load(clientId: string, asTrainer: boolean): Promise<CycleData | null> {
  if (cloudMode() && asTrainer) {
    // trener: tylko daty początku (do fazy), i tylko gdy podopieczna udostępniła; objawy nie wychodzą z bazy
    const { data, error } = await supabase.rpc('cycle_for_trainer', { p_client_id: clientId });
    if (error) return null;
    return data ? normalizeCycle(data) : null;
  }
  if (!cloudMode()) {
    try {
      const raw = localStorage.getItem(LOCAL_KEY(clientId));
      return raw ? normalizeCycle(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }
  const { data, error } = await supabase.from('client_cycle').select('data, share').eq('client_id', clientId).maybeSingle();
  if (error && /does not exist|schema cache|relation/i.test(error.message)) return null;
  if (error) throw error;
  if (!data) return null;
  const row = data as { data?: unknown; share?: boolean };
  return normalizeCycle({ ...(row.data as object), share: row.share === true });
}

async function save(clientId: string, d: CycleData | null): Promise<void> {
  if (!cloudMode()) {
    if (d) localStorage.setItem(LOCAL_KEY(clientId), JSON.stringify(d));
    else localStorage.removeItem(LOCAL_KEY(clientId));
    return;
  }
  if (!d) {
    const { error } = await supabase.from('client_cycle').delete().eq('client_id', clientId);
    if (error) throw error;
    return;
  }
  const { share, ...rest } = d;
  const { error } = await supabase.from('client_cycle').upsert({ client_id: clientId, data: rest, share, updated_at: new Date().toISOString() });
  if (error && /does not exist|schema cache|relation/i.test(error.message)) throw new Error('DB_OUTDATED_50');
  if (error) throw error;
}

// osobna pamięć dla widoku podopiecznej i trenera (trener dostaje okrojone dane)
const cache = new Map<string, CycleData | null>();
const subs = new Map<string, Set<(d: CycleData | null) => void>>();
const emit = (id: string, d: CycleData | null) => {
  cache.set(id, d);
  subs.get(id)?.forEach((f) => f(d));
};

/**
 * Cykl podopiecznej. `asTrainer` — podgląd trenera: bez zgody „Pokaż trenerowi” nic nie widać i nie da się zapisać.
 * `data` null = śledzenie wyłączone (albo niewidoczne dla trenera).
 */
export function useCycle(clientId: string, asTrainer = false): { data: CycleData | null; loaded: boolean; save(d: CycleData | null): Promise<string | null> } {
  const key = `${asTrainer ? 't' : 'c'}:${clientId}`;
  // trener (także w trybie lokalnym): tylko po zgodzie i bez objawów
  const pick = (d: CycleData | null | undefined) => (!d ? null : !asTrainer ? d : d.share ? { ...d, symptoms: [] } : null);
  const [data, setData] = useState<CycleData | null>(() => pick(cache.get(key)));
  const [loaded, setLoaded] = useState(cache.has(key));
  useEffect(() => {
    const f = (d: CycleData | null) => {
      setData(pick(d));
      setLoaded(true);
    };
    const set = subs.get(key) ?? new Set();
    subs.set(key, set);
    set.add(f);
    if (cache.has(key)) f(cache.get(key) ?? null);
    else
      load(clientId, asTrainer)
        .then((d) => emit(key, d))
        .catch(() => f(null));
    return () => void set.delete(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, asTrainer]);
  const saveFn = useCallback(
    async (d: CycleData | null): Promise<string | null> => {
      if (asTrainer) return 'Te dane zapisuje tylko podopieczna.';
      // pierwszy odczyt się nie udał: na ekranie jest pusto, ale w bazie mogą być daty. Najpierw odczyt, dopiero potem zapis
      if (!cache.has(key)) {
        const stored = await load(clientId, false).catch(() => undefined);
        if (stored === undefined) return 'Nie udało się zapisać. Sprawdź połączenie.';
        emit(key, stored);
        if (stored) return 'Twoje zapisane dni dopiero się wczytały. Sprawdź je i zapisz jeszcze raz.';
      }
      const prev = cache.get(key) ?? null;
      const next = d ? normalizeCycle(d) : null;
      emit(key, next);
      // widok trenera (podgląd na tym urządzeniu) wczyta się od nowa
      cache.delete(`t:${clientId}`);
      try {
        await save(clientId, next);
        return null;
      } catch (e) {
        emit(key, prev);
        return (e as Error).message === 'DB_OUTDATED_50' ? 'Nie zapisano. Baza wymaga aktualizacji (sekcja 50).' : 'Nie udało się zapisać. Sprawdź połączenie.';
      }
    },
    [clientId, asTrainer, key],
  );
  return { data, loaded, save: saveFn };
}
