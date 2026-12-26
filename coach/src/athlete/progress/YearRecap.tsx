/**
 * „Twój {rok}”: podsumowanie roku podopiecznego w zakładce Postępy i obraz do udostępnienia (relacja 1080 × 1920).
 * Karta widoczna w grudniu i w pierwszych 2 tygodniach stycznia (wtedy poprzedni rok); poza tym link „Podsumowanie roku”.
 * Liczby: lib/yearRecap.ts; rysowanie obrazu: yearCard.ts.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Client } from '../../domain';
import { Icon } from '../../components/ui';
import { Sheet } from '../../components/Sheet';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { plural } from '../../format';
import { useTrainerProfile } from '../../data/trainerProfile';
import { absentWeek } from '../../lib/absence';
import { todayISO } from '../../lib/dates';
import { recapYear, seasonalYear, yearRecap, type YearRecap } from '../../lib/yearRecap';
import { cardStats, renderYearCard, shareOrDownload } from './yearCard';

const NF0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });

function useYearRecap(client: Client, year: number | null): YearRecap | null {
  const { db } = useStore();
  const sessions = sessionsOf(db, client.id);
  const today = todayISO();
  return useMemo(() => {
    if (year == null) return null;
    const plans = db.plans.filter((p) => p.clientId === client.id);
    const r = yearRecap(sessions, year, today, plans, client.absences?.length ? absentWeek(client.absences) : undefined);
    return r.sessions > 0 ? r : null;
  }, [db.plans, sessions, client.id, client.absences, year, today]);
}

/** Treść karty: liczby, ćwiczenie roku, skok, przycisk „Udostępnij”. */
function RecapBody({ r, onShare }: { r: YearRecap; onShare: () => void }) {
  const stats = cardStats(r);
  return (
    <>
      <div className={`pg-stats ${stats.length % 3 === 0 && stats.length > 4 ? 'pg-stats-3' : ''}`}>
        {stats.map((s) => (
          <div key={s.label} className="pg-stat">
            <span className="pg-stat-label">{s.label}</span>
            <strong className="pg-num pg-stat-val">
              {s.value}
              {s.unit && <small> {s.unit}</small>}
            </strong>
          </div>
        ))}
      </div>
      {(r.topExercise || r.jump) && (
        <ul className="pg-list yr-list">
          {r.topExercise && (
            <li>
              <span className="pg-stat-label">Najczęstsze ćwiczenie</span>
              <span>
                <b>{r.topExercise.name}</b>
                <span className="muted small"> · {NF0.format(r.topExercise.sets)} serii</span>
              </span>
            </li>
          )}
          {r.jump && (
            <li>
              <span className="pg-stat-label">Największy skok</span>
              <span>
                <b>{r.jump.name}</b>
                <span className="muted small">
                  {' '}
                  · {NF0.format(r.jump.from)} → {NF0.format(r.jump.to)} kg szac. maks.
                </span>
              </span>
            </li>
          )}
        </ul>
      )}
      <button type="button" className="btn btn-primary btn-block yr-share" onClick={onShare}>
        <Icon name="image" size={18} /> Udostępnij
      </button>
    </>
  );
}

/** Arkusz z podglądem obrazu i udostępnieniem / pobraniem. */
function ShareSheet({ r, onClose }: { r: YearRecap; onClose: () => void }) {
  const { toast } = useStore();
  const { profile } = useTrainerProfile();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let off = false;
    let u: string | null = null;
    renderYearCard(r, profile.name)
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
  }, [r, profile.name]);
  const share = async () => {
    if (!blob || busy) return;
    setBusy(true);
    try {
      const res = await shareOrDownload(blob, `fitowa-${r.year}.png`, `Mój ${r.year} w Fitowa`);
      if (res === 'downloaded') toast('Obraz zapisany w pobranych plikach.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet label={`Twój ${r.year}: obraz do udostępnienia`} onClose={onClose}>
      <h2>Twój {r.year}</h2>
      <div className="yr-preview">
        {url ? <img src={url} alt={`Podsumowanie roku ${r.year}: ${r.sessions} ${plural(r.sessions, 'trening', 'treningi', 'treningów')}`} /> : <p className="muted small">{err ? 'Nie udało się przygotować obrazu.' : 'Przygotowuję obraz…'}</p>}
      </div>
      <button type="button" className="btn btn-primary btn-block" disabled={!blob || busy} onClick={share}>
        <Icon name="download" size={18} /> Udostępnij
      </button>
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        Zamknij
      </button>
    </Sheet>
  );
}

/** Karta sezonowa na górze Postępów (grudzień i pierwsze 2 tygodnie stycznia). */
export function YearRecapCard({ client }: { client: Client }) {
  const r = useYearRecap(client, seasonalYear(todayISO()));
  const [share, setShare] = useState(false);
  if (!r) return null;
  return (
    <section className="acard pg-card yr-card" aria-labelledby="pg-year-h">
      <span className="eyebrow">Podsumowanie roku</span>
      <h3 id="pg-year-h">Twój {r.year}</h3>
      <RecapBody r={r} onShare={() => setShare(true)} />
      {share && <ShareSheet r={r} onClose={() => setShare(false)} />}
    </section>
  );
}

/** Link „Podsumowanie roku” na dole Postępów (poza sezonem; gdy w roku są treningi). */
export function YearRecapLink({ client }: { client: Client }) {
  const { db } = useStore();
  const today = todayISO();
  const sessions = sessionsOf(db, client.id);
  const seasonal = seasonalYear(today);
  const year = useMemo(() => recapYear(sessions, today), [sessions, today]);
  const r = useYearRecap(client, seasonal != null ? null : year);
  const [open, setOpen] = useState(false);
  const [share, setShare] = useState(false);
  if (!r) return null;
  return (
    <>
      <p className="yr-link">
        <button type="button" className="link" onClick={() => setOpen(true)}>
          Podsumowanie roku {r.year}
        </button>
      </p>
      {open && !share && (
        <Sheet label={`Twój ${r.year}`} onClose={() => setOpen(false)}>
          <span className="eyebrow">Podsumowanie roku</span>
          <h2>Twój {r.year}</h2>
          <RecapBody r={r} onShare={() => setShare(true)} />
        </Sheet>
      )}
      {share && <ShareSheet r={r} onClose={() => setShare(false)} />}
    </>
  );
}
