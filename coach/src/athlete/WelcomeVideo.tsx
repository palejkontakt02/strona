import { useState } from 'react';
import { Icon } from '../components/ui';
import { useTrainerProfile, type TrainerProfile } from '../data/trainerProfile';
import { parseVideoLink, welcomeOnToday, welcomeSeenKey, welcomeTitle } from '../lib/welcomeVideo';

/**
 * Wideo powitalne od trenera (Mój profil → „Wideo powitalne”). Odtwarzacz ładuje film dopiero po stuknięciu
 * (bez połączenia z YouTube / Vimeo przy samym otwarciu aplikacji). Logika: lib/welcomeVideo.ts.
 */
export function WelcomePlayer({ url, title }: { url: string; title: string }) {
  const [on, setOn] = useState(false);
  const p = parseVideoLink(url);
  if (!p) return null;
  if (p.kind === 'file')
    return (
      <div className="wv-frame">
        <video src={p.src} controls playsInline preload="metadata" aria-label={title} />
      </div>
    );
  return (
    <div className="wv-frame">
      {on ? (
        <iframe
          src={`${p.embed}&autoplay=1`}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
        />
      ) : (
        <button type="button" className="wv-poster" onClick={() => setOn(true)} aria-label={`Odtwórz: ${title}`}>
          <span className="wv-play">
            <Icon name="play" size={26} />
          </span>
          <span className="wv-src small">{p.kind === 'youtube' ? 'Film z YouTube' : 'Film z Vimeo'}</span>
        </button>
      )}
    </div>
  );
}

const readSeen = (key: string) => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

function WelcomeBody({ profile, title }: { profile: TrainerProfile; title: string }) {
  const v = profile.welcomeVideo!;
  return (
    <>
      <WelcomePlayer url={v.url} title={title} />
      {v.note && <p className="wv-note">{v.note}</p>}
    </>
  );
}

/** Karta na Dziś: do obejrzenia (albo schowania). Potem film zostaje w zakładce Trener. */
export function WelcomeTodayCard({ clientId }: { clientId: string }) {
  const { profile } = useTrainerProfile();
  const v = profile.welcomeVideo;
  const key = v ? welcomeSeenKey(clientId, v) : '';
  const [seen, setSeen] = useState(() => (key ? readSeen(key) : false));
  if (!v || !welcomeOnToday(v, seen || readSeen(key))) return null;
  const title = welcomeTitle(profile.name);
  const hide = () => {
    try {
      localStorage.setItem(key, '1');
    } catch {
      // bez localStorage karta schowa się do odświeżenia
    }
    setSeen(true);
  };
  return (
    <section className="acard wv-card" aria-label={title}>
      <span className="eyebrow">Na start</span>
      <h2>{title}</h2>
      <WelcomeBody profile={profile} title={title} />
      <div className="wv-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={hide}>
          <Icon name="check" size={16} /> Obejrzane
        </button>
        <span className="muted small">Film zostaje w zakładce Trener.</span>
      </div>
    </section>
  );
}

/** Zakładka Trener: wideo powitalne zawsze pod ręką (zwinięte). */
export function WelcomeTrainerCard() {
  const { profile } = useTrainerProfile();
  if (!profile.welcomeVideo || !parseVideoLink(profile.welcomeVideo.url)) return null;
  const title = welcomeTitle(profile.name);
  return (
    <details className="acard wv-card wv-details">
      <summary>
        <Icon name="play" size={16} /> {title}
      </summary>
      <WelcomeBody profile={profile} title={title} />
    </details>
  );
}
