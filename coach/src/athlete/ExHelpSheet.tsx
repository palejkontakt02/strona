import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import { safeUrl } from '../format';
import { parseVideoLink } from '../lib/welcomeVideo';
import { WelcomePlayer } from './WelcomeVideo';
import '../styles/player-focus.css';

/**
 * „Film i wskazówka”: jedno dotknięcie nad serią, bez wychodzenia z treningu. Film z biblioteki (YouTube / Vimeo / plik)
 * gra w arkuszu, pod nim wskazówki trenera, notatka z planu i własna notatka podopiecznego.
 * Miejsce na model 3D wykonania jest zostawione (`.exh-model`), funkcja czeka na ustalenie.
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
  const url = safeUrl(video);
  const playable = url ? parseVideoLink(url) : null;
  const lines = (cues ?? '')
    .split(/\n+/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
  const empty = !url && !lines.length && !planNote?.trim();
  return (
    <Sheet label={`Film i wskazówka: ${name}`} onClose={onClose}>
      <div className="exh">
        <h2 className="exh-title">{name}</h2>
        {playable ? (
          <WelcomePlayer url={url!} title={`Film: ${name}`} />
        ) : url ? (
          <a className="btn btn-secondary btn-block" href={url} target="_blank" rel="noreferrer">
            <Icon name="play" size={16} /> Otwórz film
          </a>
        ) : null}
        {/* miejsce na model 3D wykonania ćwiczenia (jeszcze nieustalone) — celowo puste, bez atrapy */}
        <div className="exh-model" data-slot="model-3d" hidden />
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
