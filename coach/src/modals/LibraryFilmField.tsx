import { useEffect, useRef, useState } from 'react';
import { OwnFilmButton } from '../components/OwnFilm';
import { useStore } from '../data/store';
import { deleteSetVideo, saveLibraryFilm, videoProblem } from '../data/videos';
import { isUploadedFilm } from '../lib/offlineFilms';

/**
 * Własny film trenera do ćwiczenia: wgrany plik podopieczny może zapisać w telefonie i obejrzeć bez zasięgu.
 * Pliki, które nie trafiły do żadnego ćwiczenia (Anuluj, podmiana, usunięcie), kasują się same.
 */
export function LibraryFilmField({ name, value, saved, onChange }: { name: string; value: string; /** Film zapisany w ćwiczeniu przed edycją. */ saved?: string; onChange: (v: string) => void }) {
  const { toast, latestDb } = useStore();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const made = useRef<string[]>(saved ? [saved] : []);
  const db = useRef(latestDb);
  db.current = latestDb;
  useEffect(
    () => () => {
      // po zamknięciu okna: zostaje to, co jest w bibliotece
      const refs = made.current;
      setTimeout(() => {
        const used = new Set((db.current()?.library ?? []).map((e) => e.video));
        for (const r of refs) if (isUploadedFilm(r) && !used.has(r)) void deleteSetVideo(r);
      }, 1000);
    },
    [],
  );
  const pick = async (file?: File) => {
    if (!file) return;
    const problem = videoProblem(file);
    if (problem) return toast(problem);
    setBusy(true);
    try {
      const ref = await saveLibraryFilm(file);
      made.current.push(ref);
      onChange(ref);
    } catch {
      toast('Nie udało się wgrać filmu. Sprawdź połączenie.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div className="field field-wide">
      <span className="row-inline">
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Wgrywam film' : isUploadedFilm(value) ? 'Zmień film' : 'Wgraj swój film'}
        </button>
        {isUploadedFilm(value) && (
          <>
            <OwnFilmButton film={value} name={name || 'Ćwiczenie'} className="btn btn-ghost btn-sm" />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange('')}>
              Usuń film
            </button>
          </>
        )}
      </span>
      <input ref={input} type="file" accept="video/*" hidden onChange={(ev) => void pick(ev.target.files?.[0])} />
      <small className="muted">Własny film podopieczny zapisze w telefonie i obejrzy bez zasięgu. YouTube działa tylko z siecią.</small>
    </div>
  );
}
