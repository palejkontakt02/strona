import { useEffect, useRef, useState } from 'react';
import { DEFAULT_PREFS, normalizePrefs, type PushPrefs } from '../lib/pushPrefs';
import { currentSubscription } from './push';
import { useStore } from './store';
import { supabase } from './supabase';

const KEY = (role: string) => `fitowa-push-prefs:${role}`;

/**
 * Ustawienia powiadomień tego konta (sekcja 72: my_push_prefs, save_push_prefs). Obowiązują na wszystkich jego
 * urządzeniach. W wersji próbnej zapis zostaje w przeglądarce (powiadomień tam nie ma, mówi o tym ekran).
 */
export function usePushPrefs(role: 'trainer' | 'client') {
  const { cloud, toast } = useStore();
  const [prefs, setPrefs] = useState<PushPrefs>(() => {
    if (cloud) return DEFAULT_PREFS;
    try {
      return normalizePrefs(JSON.parse(localStorage.getItem(KEY(role)) ?? 'null'));
    } catch {
      return DEFAULT_PREFS;
    }
  });
  const [state, setState] = useState<'loading' | 'ready' | 'outdated' | 'offline'>(cloud ? 'loading' : 'ready');
  const saved = useRef(prefs);

  useEffect(() => {
    if (!cloud) return;
    let live = true;
    void supabase.rpc('my_push_prefs').then(({ data, error }) => {
      if (!live) return;
      if (error) return setState(/schema cache|does not exist|PGRST202/i.test(`${error.code ?? ''} ${error.message}`) ? 'outdated' : 'offline');
      const p = normalizePrefs(data);
      saved.current = p;
      setPrefs(p);
      setState('ready');
    });
    return () => {
      live = false;
    };
  }, [cloud]);

  // ostatni zapis wygrywa; szybkie przesuwanie uchwytu to jeden zapis
  const timer = useRef(0);
  const want = useRef<PushPrefs | null>(null);
  const flush = useRef<() => Promise<void>>(async () => undefined);
  flush.current = async () => {
    window.clearTimeout(timer.current);
    const p = want.current;
    if (!p) return;
    want.current = null;
    if (!cloud) {
      try {
        localStorage.setItem(KEY(role), JSON.stringify(p));
      } catch {
        /* bez pamięci */
      }
      saved.current = p;
      return;
    }
    const { error } = await supabase.rpc('save_push_prefs', { p_prefs: p });
    if (!error) saved.current = p;
    else if (!want.current) {
      setPrefs(saved.current);
      toast('Nie udało się zapisać ustawień powiadomień. Sprawdź internet i spróbuj ponownie.');
    }
  };
  useEffect(() => () => void flush.current(), []);
  const save = (p: PushPrefs) => {
    setPrefs(p);
    want.current = p;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush.current(), 400);
  };
  return { prefs, save, state };
}

/** Próbne powiadomienie na to urządzenie. Zwraca sekundy do nadejścia albo null, gdy nie doszło w 20 s. */
export async function sendTestPush(): Promise<number | null> {
  const sub = await currentSubscription();
  if (!sub) throw new Error('Najpierw włącz powiadomienia na tym telefonie.');
  const t0 = Date.now();
  let stop = () => {};
  const came = new Promise<number | null>((res) => {
    const on = (e: MessageEvent) => (e.data as { type?: string } | null)?.type === 'fitowa-push-test' && res((Date.now() - t0) / 1000);
    navigator.serviceWorker.addEventListener('message', on);
    const t = window.setTimeout(() => res(null), 20_000);
    stop = () => {
      navigator.serviceWorker.removeEventListener('message', on);
      window.clearTimeout(t);
    };
  });
  const { data, error } = await supabase.rpc('push_test', { p_endpoint: sub.endpoint });
  if (error || !data) {
    stop();
    throw new Error(error && /^Poczekaj/.test(error.message) ? error.message : error ? 'Nie udało się wysłać próbnego. Sprawdź internet i spróbuj ponownie.' : 'Ten telefon nie jest jeszcze zapisany. Wyłącz i włącz powiadomienia.');
  }
  const r = await came;
  stop();
  return r;
}
