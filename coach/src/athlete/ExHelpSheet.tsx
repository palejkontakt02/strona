import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import { NoNet, OwnFilm } from '../components/OwnFilm';
import { useOnline } from '../components/OfflineBadge';
import { ownFilm } from '../lib/offlineFilms';
import { safeUrl } from '../format';
import { parseVideoLink } from '../lib/welcomeVideo';
import { WelcomePlayer } from './WelcomeVideo';
import { movePattern } from '../lib/movePattern';
import { MoveFigure } from './MoveFigure';
import '../styles/player-focus.css';

/**
 * „Film i wskazówka”: jedno dotknięcie nad serią, bez wychodzenia z treningu. Film z biblioteki (YouTube / Vimeo / plik)
 * gra w arkuszu, pod nim wskazówki trenera, notatka z planu i własna notatka podopiecznego.
 * Modeli 3D nie mamy: w miejscu animacji wykonania gra film, a bez filmu prosty animowany schemat ruchu
 * (MoveFigure, tylko podstawowe wzorce rozpoznane po nazwie ćwiczenia).
 */
export function ExHelpSheet({
  name,
  video,
  cues,
  planNote,
  myNote,
  onClose,
  onEditNote,
  onAsk,
}: {
  name: string;
  video?: string;
  /** Wskazówki z biblioteki: każda linia to osobna wskazówka. */
  cues?: string;
  /** Uwaga trenera do ćwiczenia w tym planie. */
  planNote?: string;
  myNote?: string;
  onClose: () => void;
  onEditNote?: () => void;
  /** Brak filmu i wskazówek: pytanie do trenera. */
  onAsk?: () => void;
}) {
  const film = ownFilm(video);
  const online = useOnline();
  const url = film ?? safeUrl(video);
  const playable = url ? parseVideoLink(url) : null;
  const lines = (cues ?? '')
    .split(/\n+/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
  const pattern = movePattern(name);
  const empty = !url && !lines.length && !planNote?.trim();
  return (
    <Sheet label={`Film i wskazówka: ${name}`} onClose={onClose}>
      <div className="exh">
        {!online && <NoNet />}
        <h2 className="exh-title">{name}</h2>
        {film ? (
          <OwnFilm film={film} title={`Film: ${name}`} />
        ) : url && !online ? (
          <p className="muted small">Film z YouTube albo Vimeo obejrzysz, gdy wróci sieć.</p>
        ) : playable ? (
          <WelcomePlayer url={url!} title={`Film: ${name}`} />
        ) : url ? (
          <a className="btn btn-secondary btn-block" href={url} target="_blank" rel="noreferrer">
            <Icon name="play" size={16} /> Otwórz film
          </a>
        ) : null}
        {/* miejsce na animację wykonania: film, a gdy go nie ma, prosty schemat ruchu dla kilku podstawowych wzorców */}
        {!url && pattern && <MoveFigure pattern={pattern} />}
        {lines.length > 0 && (
          <section className="exh-sec">
            <h3>Wskazówki trenera</h3>
            <ul className="exh-cues">
              {lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </section>
        )}
        {planNote?.trim() && (
          <section className="exh-sec">
            <h3>Uwaga do tego treningu</h3>
            <p className="exh-line">{planNote.trim()}</p>
          </section>
        )}
        {empty && <p className="muted">Do tego ćwiczenia nie ma jeszcze filmu ani wskazówek. Rób ostrożnie, z lżejszym ciężarem, i zapytaj trenera.</p>}
        <section className="exh-sec">
          <h3>Twoja notatka</h3>
          {myNote?.trim() ? <p className="exh-line exh-mine">„{myNote.trim()}”</p> : <p className="muted small">Brak. Zapisz np. ustawienie maszyny albo własną podpowiedź.</p>}
          {onEditNote && (
            <button type="button" className="link small" onClick={onEditNote}>
              {myNote?.trim() ? 'Zmień notatkę' : 'Dodaj notatkę'}
            </button>
          )}
        </section>
        {empty && onAsk && (
          <button type="button" className="btn btn-secondary btn-block" onClick={onAsk}>
            <Icon name="chat" size={16} /> Zapytaj trenera
          </button>
        )}
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onClose}>
          Wracam do serii
        </button>
      </div>
    </Sheet>
  );
}
