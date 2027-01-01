/** 143: „Udostępnij” na ekranie „Moje rekordy”: podgląd obrazu z tablicą rekordów i menu udostępniania telefonu (albo pobranie). */
import { useEffect, useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/ui';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { BoardRow } from '../../lib/recordBoard';
import { shareOrDownload } from '../shareCanvas';
import { recordsShareText, renderRecordsCard } from './recordsCard';

export function RecordsShareSheet({ rows, firstName, onClose }: { rows: BoardRow[]; firstName: string; onClose: () => void }) {
  const { toast } = useStore();
  const { profile } = useTrainerProfile();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let off = false;
    let u: string | null = null;
    renderRecordsCard(rows, firstName, profile.name)
      .then((b) => {
        if (off) return;
        u = URL.createObjectURL(b);
        setBlob(b);
        setUrl(u);
      })
      .catch(() => !off && setErr(true));
    return () => {
      off = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [rows, firstName, profile.name]);
  const text = recordsShareText(rows);
  const share = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (blob) {
        const res = await shareOrDownload(blob, 'fitowa-moje-rekordy.png', 'Moje rekordy');
        if (res === 'downloaded') toast('Obraz zapisany w pobranych plikach.');
        return;
      }
      // obrazu nie udało się przygotować: sam tekst (menu udostępniania albo schowek)
      if (typeof navigator.share === 'function') await navigator.share({ title: 'Moje rekordy', text }).catch(() => undefined);
      else {
        await navigator.clipboard.writeText(text);
        toast('Skopiowano rekordy jako tekst.');
      }
    } catch {
      toast('Nie udało się udostępnić. Spróbuj jeszcze raz.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet label="Moje rekordy: obraz do udostępnienia" onClose={onClose}>
      <h2>Moje rekordy</h2>
      <div className="yr-preview">{url ? <img src={url} alt={text} /> : <p className="muted small">{err ? 'Nie udało się przygotować obrazu. Możesz udostępnić rekordy jako tekst.' : 'Przygotowuję obraz…'}</p>}</div>
      <button type="button" className="btn btn-primary btn-block" disabled={(!blob && !err) || busy} onClick={() => void share()}>
        <Icon name="download" size={18} /> {err ? 'Udostępnij jako tekst' : 'Udostępnij'}
      </button>
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        Zamknij
      </button>
    </Sheet>
  );
}
