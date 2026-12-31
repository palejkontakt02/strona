import { flushSync } from 'react-dom';

type Doc = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };

/**
 * Zmiana ekranu z płynnym przejściem (View Transitions): `fade` — przenikanie (zakładki),
 * `in` / `out` — wejście w głąb i powrót. Bez wsparcia w przeglądarce albo przy „ogranicz ruch” zmiana jest natychmiastowa.
 */
export function withTransition(change: () => void, kind: 'fade' | 'in' | 'out' = 'fade'): void {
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
