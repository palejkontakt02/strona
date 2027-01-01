import { useEffect, useMemo, useState } from 'react';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import { clearOfflineFilms, downloadPack, readPack, storedFilms, type FilmState } from '../data/offlineFilms';
import { useStore } from '../data/store';
import type { PlanWorkout } from '../domain';
import { localDay, todayISO } from '../lib/dates';
import { fmtBytes, packDone, packRefs, packRows, type PackRow } from '../lib/offlineFilms';
import { isPreviewing } from '../lib/previewStorage';
import '../styles/bez-sieci.css';

/** Po treningu (albo po dwóch tygodniach) filmy znikają z telefonu. */
export function usePackCleanup(clientId: string) {
  const { db } = useStore();
  useEffect(() => {
    if (isPreviewing()) return;
    void readPack().then((p) => {
      if (p && packDone(p, clientId, db.sessions, todayISO(), localDay)) void clearOfflineFilms();
    });
  }, [clientId, db.sessions]);
}

/** „Pobierz na trening”: najbliższy trening z filmami trenera zapisany w telefonie. */
export function OfflinePackButton({ clientId, planId, workout, when }: { clientId: string; planId?: string; workout: PlanWorkout; when: string }) {
  const { db, toast } = useStore();
  const rows = useMemo(() => packRows(workout, db.library), [workout, db.library]);
  const refs = useMemo(() => packRefs(rows), [rows]);
  const [films, setFilms] = useState<Record<string, FilmState>>({});
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    void storedFilms(refs).then((m) => live && setFilms(Object.fromEntries(Object.entries(m).map(([k, n]) => [k, { done: n, total: n, state: 'ok' as const }]))));
    return () => void (live = false);
  }, [refs]);
  // bez filmów trenera nie ma czego pobierać: plan i wskazówki są w telefonie i tak
  if (!refs.length) return null;
  const ready = refs.every((r) => films[r]?.state === 'ok');
  const start = () => {
    setOpen(true);
    if (isPreviewing()) return toast('To tylko podgląd. Nic się nie zapisuje.');
    if (ready || Object.values(films).some((f) => f.state === 'load')) return;
    void downloadPack({ clientId, planId, workoutId: workout.id, name: workout.name }, refs, (ref, s) => setFilms((m) => ({ ...m, [ref]: s }))).catch(() => toast('Ten telefon nie pozwala zapisać filmów.'));
  };
  return (
    <>
      <button type="button" className={`link bs-entry ${ready ? 'is-ready' : ''}`} onClick={start}>
        <Icon name={ready ? 'check' : 'download'} size={16} /> {ready ? 'Gotowe bez internetu' : 'Pobierz na trening bez zasięgu'}
      </button>
      {open && (
        <PackSheet
          rows={rows}
          films={films}
          refs={refs}
          when={when}
          name={workout.name}
          onRetry={start}
          onRemove={() => {
            setFilms({});
            setOpen(false);
            void clearOfflineFilms().then(() => toast('Usunięto filmy z telefonu.'));
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function PackSheet({ rows, films, refs, when, name, onRetry, onRemove, onClose }: { rows: PackRow[]; films: Record<string, FilmState>; refs: string[]; when: string; name: string; onRetry: () => void; onRemove: () => void; onClose: () => void }) {
  const list = refs.map((r) => films[r]);
  const loading = list.some((f) => f?.state === 'load');
  const bad = list.some((f) => f?.state === 'fail' || f?.state === 'full');
  const full = list.some((f) => f?.state === 'full');
  const ready = list.every((f) => f?.state === 'ok');
  const mb = list.reduce((a, f) => a + (f?.done ?? 0), 0);
  return (
    <Sheet label="Trening bez internetu" onClose={onClose}>
      <div className="bs">
        <p className="bs-top">
          <span className="first-cap">{when}</span>
          <span>{name}</span>
        </p>
        <h2 className="bs-h" aria-live="polite">
          {ready ? 'Gotowe bez internetu' : loading ? 'Pobieram' : bad ? full ? 'Nie wszystko się zmieściło' : 'Nie wszystko się pobrało' : 'Trening bez internetu'}
        </h2>
        {loading && <p className="bs-mb">{fmtBytes(mb)}</p>}
        <ul className="bs-rows">
          {rows.map((r) => {
            const f = r.ref ? films[r.ref] : undefined;
            const pct = r.kind === 'online' ? 0 : r.kind === 'text' || f?.state === 'ok' ? 100 : f?.total ? Math.min(100, (f.done / f.total) * 100) : f?.done ? 50 : 0;
            return (
              <li key={r.name} data-full={pct === 100}>
                <i style={{ transform: `scaleX(${pct / 100})` }} aria-hidden="true" />
                <span>{r.name}</span>
                <small>
                  {r.kind === 'online' ? 'film tylko z siecią' : r.kind === 'text' ? 'opis' : f?.state === 'load' ? fmtBytes(f.done) : f?.state === 'fail' ? 'nie pobrano' : f?.state === 'full' ? 'brak miejsca' : f?.state === 'ok' ? '' : 'czeka'}
                  {pct === 100 && <Icon name="check" size={16} />}
                </small>
              </li>
            );
          })}
        </ul>
        <p className="muted small">{full ? 'W telefonie brakuje miejsca. Opisy i wskazówki masz i tak.' : 'Zostaje w telefonie do końca treningu. Filmy z YouTube i Vimeo działają tylko z siecią.'}</p>
        {bad && !loading && (
          <button type="button" className="btn btn-primary btn-lg" onClick={onRetry}>
            Spróbuj jeszcze raz
          </button>
        )}
        <button type="button" className={`btn ${bad && !loading ? 'btn-secondary' : 'btn-primary'} btn-lg`} onClick={onClose}>
          {loading ? 'Pobieraj dalej w tle' : 'Gotowe'}
        </button>
        {mb > 0 && !loading && (
          <button type="button" className="btn btn-ghost" onClick={onRemove}>
            Usuń z telefonu ({fmtBytes(mb)})
          </button>
        )}
      </div>
    </Sheet>
  );
}
