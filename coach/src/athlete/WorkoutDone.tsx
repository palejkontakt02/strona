import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CountUp } from '../components/CountUp';
import { SessionMark } from '../components/SessionMark';
import { Icon } from '../components/ui';
import { RefComment } from '../components/RefComment';
import type { TrainingSession } from '../domain';
import { WorkoutShareSheet } from './WorkoutShareSheet';
import { NewBadge } from './progress/NewBadge';
import { signed, type WorkoutStats } from '../lib/lastResult';
import { sameText } from '../lib/playerFocus';
import { todayISO } from '../lib/dates';
import '../styles/player-focus.css';

const nf = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });

export interface DoneInfo {
  sessionId: string;
  clientId: string;
  name: string;
  date: string;
  /** Minuty. */
  duration?: number;
  /** Dystans biegu (km) — zamiast tonażu, gdy trening bez ciężarów. */
  km?: number;
  stats: WorkoutStats;
  /** Rekordy z tego treningu; `load` — ciężar serii rekordowej (grafika: „Przysiad 127,5 kg”). */
  records: { name: string; text: string; load?: number }[];
  /** Zapisany trening — do grafiki do udostępnienia (athlete/WorkoutShareSheet.tsx). */
  session?: TrainingSession;
  /** Różnica do poprzedniego wykonania tego treningu. */
  diff: { tonnage: number; sets: number; date: string } | null;
  /** Podpis (dawniej na grafice; grafika bierze teraz imię trenera z profilu). */
  brand: string;
  /** Przerwany przez „Przerwij, bo boli” — zapis częściowy (bez czerwieni: to nie porażka). */
  stoppedForPain?: boolean;
  /** Który to trening podopiecznego (licząc ten). */
  number?: number;
  /** Ćwiczenia, w których poszło lepiej niż poprzednim razem (lib/playerFocus.ts: betterThanLast). */
  better?: { items: { name: string; text: string }[]; same: number } | null;
  /** Następny trening z planu po zapisie tego. */
  next?: { name: string; week?: string; date?: string } | null;
}

const dayText = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
/** „dziś”, „jutro”, „piątek, 2 stycznia”. */
function nextDayText(iso: string): string {
  const days = Math.round((new Date(`${iso}T12:00:00`).getTime() - new Date(`${todayISO()}T12:00:00`).getTime()) / 86400000);
  if (days <= 0) return 'dziś';
  if (days === 1) return 'jutro';
  return new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
}
const durText = (m?: number) => (m == null ? '—' : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** Pełny ekran po zapisie treningu: liczby, rekordy, porównanie, udostępnienie grafiki, komentarz. */
/** Konfetti po skończonym treningu (wygląd „Sportowy”; bez animacji przy „ogranicz ruch”). */
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  x: ((i * 37) % 100) - 50,
  d: 0.9 + ((i * 13) % 7) / 10,
  r: (i * 47) % 360,
  c: ['var(--sport, #3ddc84)', '#ffffff', '#ffd60a', '#0a84ff'][i % 4],
  delay: ((i * 7) % 10) / 40,
}));
function Confetti() {
  return (
    <span className="confetti" aria-hidden="true">
      {CONFETTI.map((c, i) => (
        <i key={i} style={{ '--x': `${c.x}vw`, '--d': `${c.d}s`, '--r': `${c.r}deg`, '--c': c.c, '--delay': `${c.delay}s` } as CSSProperties} />
      ))}
    </span>
  );
}

export function WorkoutDone({ info, onDone }: { info: DoneInfo; onDone: () => void }) {
  const [sharing, setSharing] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    head.current?.focus({ preventScroll: true });
  }, []);
  const { stats, diff } = info;

  return (
    <div className="wdone fade" role="region" aria-label="Trening zakończony">
      <div className="wdone-top">
        {!info.stoppedForPain && <Confetti />}
        <span className="wdone-check" aria-hidden="true">
          <Icon name="check" size={28} />
        </span>
        <h1 ref={head} tabIndex={-1}>
          Trening zakończony
        </h1>
        <p className="muted">
          {info.name} · {dayText(info.date)}
        </p>
        {info.number != null && info.number > 1 && <p className="wdone-nr">To Twój {info.number}. trening</p>}
        {info.stoppedForPain && (
          <p className="wdone-pain" role="note">
            Przerwany z powodu bólu. Trener wie.
          </p>
        )}
      </div>
      <SessionMark sessionId={info.sessionId} sets={stats.sets} />
      <dl className="wdone-stats">
        {/* kafle bez danych („—”) się nie pokazują */}
        {info.duration != null && (
          <div>
            <dt>Czas</dt>
            <dd>{durText(info.duration)}</dd>
          </div>
        )}
        {!stats.tonnage && info.km ? (
          <div>
            <dt>Dystans</dt>
            <dd>
              {nf.format(info.km)}
              <small> km</small>
            </dd>
          </div>
        ) : stats.tonnage ? (
          <div>
            <dt>Podniesione łącznie</dt>
            <dd>
              <CountUp value={stats.tonnage} format={(n) => nf.format(Math.round(n))} />
              <small> kg</small>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Serie</dt>
          <dd>
            <CountUp value={stats.sets} format={(n) => String(Math.round(n))} />
          </dd>
        </div>
        {info.records.length > 0 && (
          <div>
            <dt>Rekordy</dt>
            <dd className="is-pr">{info.records.length}</dd>
          </div>
        )}
      </dl>
      {!info.stoppedForPain && <NewBadge clientId={info.clientId} sessionId={info.sessionId} />}
      {info.stoppedForPain ? null : diff && diff.sets < 0 ? (
        // krótszy trening niż poprzednio: bez minusów (to nie porażka)
        <p className="muted small wdone-cmp">Krótszy trening niż poprzednio. Liczy się to, co zrobione.</p>
      ) : diff ? (
        <div className="wdone-cmp">
          <span className="eyebrow">W porównaniu z poprzednim razem ({new Date(`${diff.date}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })})</span>
          <p>
            Podniesione łącznie <b>{diff.tonnage ? signed(diff.tonnage, 'kg') : 'bez zmian'}</b> · serie <b>{diff.sets ? signed(diff.sets) : 'bez zmian'}</b>
          </p>
        </div>
      ) : (
        <p className="muted small wdone-cmp">Pierwszy raz. Następnym razem zobaczysz porównanie.</p>
      )}
      {!info.stoppedForPain && info.better && (info.better.items.length > 0 || info.better.same > 0) && (
        <section className="wdone-better" aria-label="Lepiej niż ostatnio">
          <span className="eyebrow">{info.better.items.length ? 'Lepiej niż ostatnio' : 'Ćwiczenia a ostatni raz'}</span>
          {info.better.items.length > 0 && (
            <ul>
              {info.better.items.map((b) => (
                <li key={b.name}>
                  <span className="wb-name">{b.name}</span>
                  <b className="wb-val">{b.text}</b>
                </li>
              ))}
            </ul>
          )}
          {sameText(info.better.same, info.better.items.length) && <p className="muted small">{sameText(info.better.same, info.better.items.length)}</p>}
        </section>
      )}
      {info.records.length > 0 && (
        <div className="pr-summary">
          <span className="eyebrow">
            <Icon name="trophy" size={14} /> {info.records.length === 1 ? 'Nowy rekord' : `Nowe rekordy (${info.records.length})`}
          </span>
          <ul>
            {info.records.map((p) => (
              <li key={p.name}>
                <span className="pr-name">{p.name}</span>
                <span className="pr-val">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {info.next && (
        <section className="wdone-next" aria-label="Następny trening">
          <span className="eyebrow">Następny trening</span>
          <b className="wn-name">{info.next.name}</b>
          <span className="muted small">{[info.next.date ? nextDayText(info.next.date) : '', info.next.week].filter(Boolean).join(' · ') || 'kolejny w planie'}</span>
        </section>
      )}
      <div className="wdone-comment">
        <RefComment clientId={info.clientId} sessionId={info.sessionId} label="Komentarz do treningu" />
      </div>
      <div className="wdone-actions">
        {info.session && (
          <button type="button" className="btn btn-secondary btn-lg btn-block" onClick={() => setSharing(true)}>
            <Icon name="image" size={18} /> Udostępnij grafikę
          </button>
        )}
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onDone}>
          Gotowe
        </button>
      </div>
      {sharing && info.session && <WorkoutShareSheet session={info.session} records={info.records} onClose={() => setSharing(false)} />}
    </div>
  );
}
