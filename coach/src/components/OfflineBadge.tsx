import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../data/store';
import { QueueSheet } from './QueueSheet';

/**
 * Dyskretna plakietka: zapisy zrobione bez internetu czekają na wysłanie, a obok „Niewysłane”: zmiany, których baza
 * nie przyjęła. Stuknięcie otwiera „Co czeka w telefonie” (QueueSheet): lista, wysłanie, ponowienie, pobranie, usunięcie.
 */
/** Czy telefon ma sieć (zdarzenia przeglądarki). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export function OfflineBadge({ trainer }: { trainer?: boolean }) {
  const { pending, rejected } = useStore();
  const [open, setOpen] = useState(false);
  const online = useOnline();
  if (!pending && !rejected.length && !open) return null;
  return (
    <>
      {pending > 0 && (
        <button
          type="button"
          className={`offline-badge ${online ? '' : 'is-offline'}`}
          onClick={() => setOpen(true)}
          title="Zobacz, co czeka w telefonie"
          aria-label={`Czeka na wysłanie (${pending})${online ? '' : ', brak internetu'}. Pokaż`}
        >
          <i aria-hidden="true" />
          Czeka na wysłanie ({pending})
        </button>
      )}
      {rejected.length > 0 && (
        <button type="button" className="offline-badge is-rejected" onClick={() => setOpen(true)} aria-label={`Niewysłane zmiany (${rejected.length}). Pokaż`}>
          <i aria-hidden="true" />
          Niewysłane ({rejected.length})
        </button>
      )}
      {/* poza paskiem: rozmyty pasek (backdrop-filter) trzymałby arkusz w swojej wysokości */}
      {open && createPortal(<QueueSheet online={online} trainer={trainer} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}
