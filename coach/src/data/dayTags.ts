import { useEffect, useState } from 'react';
import { cleanTags, forTrainer, readLocalTags, withTags, type DayTags } from '../lib/dayTags';
import { readCalls } from './callQueue';
import { cloudMode } from './config';
import { supabase } from './supabase';

/**
 * 195. Znaczniki dnia („Co było inaczej”) osobno od profilu podopiecznego: tabela `client_day_tags` (sekcja 74).
 * Czyta i zapisuje ją tylko sam podopieczny. Trener pyta funkcję day_tags_for_trainer, która oddaje wyłącznie to,
 * na co jest zgoda (alkohol ma osobną, domyślnie wyłączoną). Zapis: store.saveDayTags, także bez zasięgu.
 */
async function load(clientId: string, asTrainer: boolean): Promise<DayTags[]> {
  if (!cloudMode()) return asTrainer ? forTrainer(readLocalTags(clientId)) : readLocalTags(clientId);
  const { data, error } = asTrainer ? await supabase.rpc('day_tags_for_trainer', { p_client_id: clientId }) : await supabase.from('client_day_tags').select('date, tags, share, share_alcohol').eq('client_id', clientId);
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map(cleanTags).filter((x): x is DayTags => !!x);
}

/** Wpisy czekające w kolejce bez zasięgu: po odświeżeniu dalej widać je na ekranie. */
function queued(clientId: string): DayTags[] {
  const out: DayTags[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith('fitowa-calls:')) continue;
      for (const c of readCalls(k.slice('fitowa-calls:'.length))) if (c.method === 'saveDayTags' && c.args[0] === clientId) out.push(c.args[1] as DayTags);
    }
  } catch {
    // brak pamięci przeglądarki
  }
  return out;
}

const cache = new Map<string, DayTags[]>();
const subs = new Map<string, Set<(d: DayTags[]) => void>>();
const emit = (key: string, d: DayTags[]) => {
  cache.set(key, d);
  subs.get(key)?.forEach((f) => f(d));
};

/** Znaczniki podopiecznego; u trenera (`asTrainer`) tylko to, co podopieczny udostępnił. */
export function useDayTags(clientId: string, asTrainer = false): DayTags[] {
  const key = `${asTrainer ? 't' : 'c'}:${clientId}`;
  const [data, setData] = useState<DayTags[]>(() => cache.get(key) ?? []);
  useEffect(() => {
    let on = true;
    const set = subs.get(key) ?? new Set();
    subs.set(key, set);
    set.add(setData);
    setData(cache.get(key) ?? []);
    load(clientId, asTrainer)
      .catch(() => cache.get(key) ?? [])
      .then((d) => {
        if (on) emit(key, asTrainer ? d : queued(clientId).reduce(withTags, d));
      });
    return () => {
      on = false;
      set.delete(setData);
    };
  }, [clientId, asTrainer, key]);
  return data;
}
/** Po zapisie: od razu na ekranie; widok trenera (podgląd na tym urządzeniu) wczyta się od nowa. */
export function tagsSaved(clientId: string, e: DayTags): void {
  emit(`c:${clientId}`, withTags(cache.get(`c:${clientId}`) ?? [], e));
  cache.delete(`t:${clientId}`);
}
