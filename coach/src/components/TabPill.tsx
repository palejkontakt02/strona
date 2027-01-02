/**
 * 234. Pole pod ikoną aktywnej zakładki. Rysuje się wewnątrz aktywnego przycisku, a przy zmianie zakładki rusza z miejsca,
 * w którym stało poprzednio (jedno przesunięcie, po drodze lekko się wydłuża). Ostatnie położenie pamięta osobno dla
 * każdego paska jako część jego szerokości, więc obrót telefonu niczego nie psuje. „Ogranicz ruch”: pole po prostu stoi.
 */
import { useLayoutEffect, useRef } from 'react';

const last = new Map<string, number>();

export function TabPill({ bar }: { bar: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const nav = el?.closest('nav');
    if (!el || !nav) return;
    const box = nav.getBoundingClientRect();
    if (!box.width) return; // pasek ukryty (komputer)
    const r = el.getBoundingClientRect();
    const at = (r.left + r.width / 2 - box.left) / box.width;
    const from = last.get(bar);
    last.set(bar, at);
    if (from == null || Math.abs(from - at) < 0.01 || typeof el.animate !== 'function') return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dx = (from - at) * box.width;
    const a = el.animate(
      [
        { transform: `translateX(${dx}px)`, offset: 0 },
        { transform: `translateX(${dx * 0.45}px) scaleX(1.35)`, offset: 0.45 },
        { transform: 'none', offset: 1 },
      ],
      { duration: 420, easing: 'cubic-bezier(0.3, 0.1, 0.2, 1)' },
    );
    return () => {
      // przerwane w pół drogi (szybkie drugie dotknięcie): następne pole rusza stąd, gdzie to się zatrzymało
      const now = el.getBoundingClientRect();
      if (a.playState === 'running' && now.width) last.set(bar, (now.left + now.width / 2 - box.left) / box.width);
      a.cancel();
    };
  }, [bar]);
  return <i ref={ref} className="tab-pill" aria-hidden />;
}
