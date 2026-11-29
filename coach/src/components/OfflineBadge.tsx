import { useEffect, useState } from 'react';
import { useStore } from '../data/store';
import { Modal } from './ui';

/**
 * Dyskretna plakietka: zapisy zrobione bez internetu czekają na wysłanie (stuknięcie — spróbuj teraz),
 * a obok „Niewysłane”: zmiany, których baza nie przyjęła — do ponowienia, pobrania albo odrzucenia.
 */
export function OfflineBadge() {
  const { pending, sendPending, rejected } = useStore();
  const [open, setOpen] = useState(false);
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
  if (!pending && !rejected.length) return null;
  return (
    <>
      {pending > 0 && (
        <button
          type="button"
          className={`offline-badge ${online ? '' : 'is-offline'}`}
          onClick={sendPending}
          title={online ? 'Stuknij, by wysłać teraz' : 'Brak internetu. Wyślę, gdy wróci połączenie'}
          aria-label={`Czeka na wysłanie (${pending})${online ? '. Wyślij teraz' : ', brak internetu'}`}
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
      {open && <RejectedModal onClose={() => setOpen(false)} />}
    </>
  );
}

function RejectedModal({ onClose }: { onClose: () => void }) {
  const { rejected, retryRejected, dropRejected, ask } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!rejected.length) onClose();
  }, [rejected.length, onClose]);

  const download = () => {
    const blob = new Blob([JSON.stringify(rejected, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fitowa-niewyslane-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Modal
      title="Niewysłane zmiany"
      onClose={onClose}
      wide
      extraActions={
        <>
          <button type="button" className="btn btn-ghost" onClick={download}>
            Pobierz wszystkie
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={async () => {
              if (await ask('Odrzucić wszystkie niewysłane zmiany? Nie da się ich potem odzyskać, chyba że je pobierzesz.', { confirm: 'Odrzuć wszystkie' })) dropRejected();
            }}
          >
            Odrzuć wszystkie
          </button>
        </>
      }
    >
      <p className="muted small">
        Baza nie przyjęła tych zmian (np. brak uprawnień albo nieaktualna baza). Nic nie zostało skasowane: ponów zapis, pobierz plik dla trenera albo odrzuć zmianę.
      </p>
      <ul className="rejected-list">
        {rejected.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.label}</strong>
              <span className="muted small">
                {new Date(r.at).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {r.error}
              </span>
            </div>
            <span className="rejected-actions">
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={busy === r.id}
                onClick={async () => {
                  setBusy(r.id);
                  await retryRejected(r.id);
                  setBusy(null);
                }}
              >
                Ponów
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={async () => {
                  if (await ask(`Odrzucić „${r.label}”?`, { confirm: 'Odrzuć' })) dropRejected(r.id);
                }}
              >
                Odrzuć
              </button>
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
