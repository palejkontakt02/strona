import { flushSync } from 'react-dom';

type Doc = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };

export type VtKind = 'fade' | 'in' | 'out' | 'next' | 'prev';

/** Kierunek zmiany zakładki; gdy któraś nie ma miejsca na pasku, zwykłe przenikanie. */
export function tabKind<T>(order: readonly T[], from: T, to: T): VtKind {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  return a < 0 || b < 0 || a === b ? 'fade' : b > a ? 'next' : 'prev';
}

/**
 * Zmiana ekranu z płynnym przejściem (View Transitions): `fade` — przenikanie (zakładki),
 * `in` / `out` — wejście w głąb i powrót,
 * `next` / `prev` — sąsiednia zakładka dolnego paska (treść wjeżdża z tej samej strony, w którą idzie pole pod ikoną, 234). Bez wsparcia w przeglądarce albo przy „ogranicz ruch” zmiana jest natychmiastowa.
 */
export function withTransition(change: () => void, kind: VtKind = 'fade'): void {
  const doc = typeof document === 'undefined' ? undefined : (document as Doc);
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc?.startViewTransition || reduce || doc.visibilityState !== 'visible') return change();
  const root = doc.documentElement;
  root.dataset.vt = kind;
  try {
    const t = doc.startViewTransition(() => flushSync(change));
    void t.finished.catch(() => undefined).then(() => {
      if (root.dataset.vt === kind) delete root.dataset.vt;
    });
  } catch {
    delete root.dataset.vt;
    change();
  }
}
