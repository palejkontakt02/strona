/** 156 (strona podopiecznego): serie ćwiczenia w wierszach, a pod serią obrazek i zdanie od trenera. */
import { useState } from 'react';
import '../styles/nagrania-techniki.css';
import type { SessionExercise, SetLog } from '../domain';
import { useTrainerProfile } from '../data/trainerProfile';
import { fmtDay } from '../format';
import { localDay, todayISO } from '../lib/dates';
import { setShort } from '../lib/setComments';
import { useFileUrl } from './ProgressPhotos';
import { Sheet } from './Sheet';
import { VideoViewer } from './SetVideo';
import { Icon } from './ui';

export const hasPicture = (e: SessionExercise) => (e.setsLog ?? []).some((x) => x.coachNote?.img);

export function NoteCard({ x, title }: { x: SetLog; title: string }) {
  const note = x.coachNote!;
  const { url, error } = useFileUrl(note.img);
  const { profile } = useTrainerProfile();
  const [film, setFilm] = useState(false);
  const [big, setBig] = useState(false);
  const d = localDay(note.at);
  const by = profile.name?.trim().split(/\s+/)[0] || 'Trener';
  const time = new Date(note.at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="kadr-note">
      {note.img && (
        <button type="button" className="kadr-note-img" onClick={() => setBig(true)} disabled={!url} aria-label="Powiększ obrazek od trenera">
          {url ? <img src={url} alt={`Klatka z nagrania z rysunkiem: ${note.text}`} /> : <span className="small">{error ?? 'Wczytuję…'}</span>}
        </button>
      )}
      <div>
        <b>{note.text}</b>
        <span className="muted small">
          {by}, {d === todayISO() ? 'dziś' : fmtDay(d)} {time}
        </span>
        {x.video && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFilm(true)}>
            Zobacz film
          </button>
        )}
      </div>
      {film && <VideoViewer video={x.video!} title={title} onClose={() => setFilm(false)} />}
      {big && url && (
        <Sheet label="Obrazek od trenera" onClose={() => setBig(false)}>
          <div className="between">
            <b>{title}</b>
            <button type="button" className="icon-btn" aria-label="Zamknij" onClick={() => setBig(false)}>
              <Icon name="x" />
            </button>
          </div>
          <img className="kadr-full" src={url} alt={note.text} />
          <p>{note.text}</p>
        </Sheet>
      )}
    </div>
  );
}

export function SetRows({ e }: { e: SessionExercise }) {
  let n = 0;
  return (
    <ol className="kadr-rows">
      {(e.setsLog ?? []).map((x, i) => {
        if (!x.warmup) n++;
        const has = !!x.coachNote?.text;
        return (
          <li key={i} className={has ? 'has-note' : ''}>
            <div className="kadr-row">
              <span>{x.warmup ? 'r' : n}</span>
              <b>{setShort(x)}</b>
              <Icon name={has ? 'chat' : 'check'} size={18} />
            </div>
            {has && <NoteCard x={x} title={`${e.name}, ${x.warmup ? 'rozgrzewka' : `seria ${n}`}`} />}
          </li>
        );
      })}
    </ol>
  );
}
