/**
 * Jeden sygnał na jedno zdarzenie przerwy. W treningu pary każda osoba ma własny licznik; przy przerwie wspólnej
 * wszystkie kończą się w tej samej chwili i bez tej bramki dźwięk, wibracja i komunikat szłyby kilka razy.
 */
export interface SignalGate {
  /** true: ten sygnał ma zabrzmieć; false: taki sam właśnie zabrzmiał (inny licznik tej samej przerwy). */
  pass: (key: string, now?: number) => boolean;
}

export function signalGate(windowMs = 1500): SignalGate {
  const last = new Map<string, number>();
  return {
    pass(key, now = Date.now()) {
      const t = last.get(key);
      if (t != null && Math.abs(now - t) < windowMs) return false;
      last.set(key, now);
      // stare klucze nie są potrzebne
      if (last.size > 20) for (const [k, v] of last) if (now - v > 60000) last.delete(k);
      return true;
    },
  };
}

/** Klucz końca przerwy: przerwy kończące się w tej samej sekundzie to ta sama (wspólna) przerwa. */
export const restEndKey = (end: number) => `end:${Math.round(end / 1000)}`;
/** Klucz odliczania 3, 2, 1 dla przerwy kończącej się o `end`. */
export const restCountKey = (end: number, left: number) => `count:${Math.round(end / 1000)}:${left}`;
