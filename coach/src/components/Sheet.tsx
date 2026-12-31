import { useRef, useState, type ReactNode } from 'react';
import { useDialog } from './useDialog';

/** Arkusz od dołu ekranu (tryb zawodnika, podglądy): Escape i dotknięcie tła zamykają, fokus zostaje w środku. */
export function Sheet({ label, onClose, children, dismissible = true }: { label: string; onClose: () => void; children: ReactNode; /** false: arkusz postępu — nie zamyka się ani nie animuje (tło, Escape, „Wstecz” nic nie robią). */ dismissible?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // zamknięcie tłem / Escape / „Wstecz”: arkusz zjeżdża w dół (160 ms) zamiast znikać; przy „ogranicz ruch” od razu
  const [closing, setClosing] = useState(false);
  const busy = useRef(false);
  const close = () => {
    if (busy.current || !dismissible) return;
    const reduce = typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return onClose();
    busy.current = true;
    setClosing(true);
    window.setTimeout(onClose, 160);
  };
  useDialog(ref, close);
  return (
    <div className={`sheet-bg ${closing ? 'is-closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
