import { useState } from 'react';
import { useFilmUrl } from '../data/offlineFilms';
import { Sheet } from './Sheet';
import { Icon } from './ui';
import '../styles/bez-sieci.css';

export function NoNet() {
  return (
    <span className="bs-nonet">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
        <path d="M4 4l16 16M5 12.5a10 10 0 0 1 4-2.4M2 9a15 15 0 0 1 4.5-2.9M19 12.5a10 10 0 0 0-3-2M22 9a15 15 0 0 0-11-3.9M8.5 16a5 5 0 0 1 6 0M12 19.5h.01" />
      </svg>
      brak sieci
    </span>
  );
}

/** Film wgrany przez trenera (albo jego plik https): z telefonu, a gdy go tam nie ma, z sieci. */
export function OwnFilm({ film, title }: { film: string; title: string }) {
  const { url, offline, error } = useFilmUrl(film);
  const [bad, setBad] = useState(false);
  if (error || bad) return <p className="muted">{navigator.onLine === false ? 'Ten film nie jest zapisany w telefonie. Obejrzysz go, gdy wróci sieć.' : 'Film się nie otworzył. Spróbuj za chwilę.'}</p>;
  return (
    <div className="bs-film">
      {url ? <video src={url} controls playsInline preload="metadata" aria-label={title} onError={() => setBad(true)} /> : <span className="bs-film-wait" role="status">Otwieram film</span>}
      {offline && <small className="muted">Zapisany w telefonie</small>}
    </div>
  );
}

/** Przycisk „Film” otwierający odtwarzacz w arkuszu (biblioteka ćwiczeń, prowadzenie treningu). */
export function OwnFilmButton({ film, name, className = 'link small' }: { film: string; name: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Icon name="play" size={14} /> Film
      </button>
      {open && (
        <Sheet label={`Film: ${name}`} onClose={() => setOpen(false)}>
          <div className="exh">
            <h2>{name}</h2>
            <OwnFilm film={film} title={`Film: ${name}`} />
            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => setOpen(false)}>
              Zamknij
            </button>
          </div>
        </Sheet>
      )}
    </span>
  );
}
