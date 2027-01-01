import { useEffect, useRef } from 'react';
import type { RecentEx } from '../lib/liveCoach';
import type { RunSet } from '../lib/run';

/**
 * Polecenia z widoku pary (PairBoard) do odtwarzacza danej osoby: zaliczenie serii, zmiana wyniku, przerwa,
 * przejście do ćwiczenia. Odtwarzacz wykonuje je tak samo jak dotknięcie u siebie (te same sprawdzenia i rekordy).
 */
export type LiveCmd =
  | { cmd: 'done'; k: number; i: number }
  | { cmd: 'set'; k: number; i: number; patch: Partial<RunSet> }
  | { cmd: 'rest'; rest: { end: number; total: number } | null }
  | { cmd: 'idx'; k: number }
  /** Szybkie dodanie ćwiczenia spoza planu z widoku pary (to samo co „Dodaj” w pełnym widoku osoby). */
  | { cmd: 'add'; pick: { name: string; recent?: RecentEx }; where: 'end' | 'after' };

const EVENT = 'fitowa-live-cmd';

export function sendLive(clientId: string, c: LiveCmd) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { clientId, c } }));
}

/** Odtwarzacz trenera słucha poleceń dla swojej osoby (zawsze najnowsza wersja `handler`). */
export function useLiveCmd(active: boolean, clientId: string, handler: (c: LiveCmd) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    const h = (ev: Event) => {
      const d = (ev as CustomEvent<{ clientId: string; c: LiveCmd }>).detail;
      if (d?.clientId === clientId) ref.current(d.c);
    };
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
  }, [active, clientId]);
}
