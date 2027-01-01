/** 197. Postępy bez kilogramów: ekran „Ciało” bez masy, przełącznik i potwierdzenie porannego wpisu. Logika: lib/hideWeight.ts. */
import { useMemo, useState } from 'react';
import '../../styles/zdrowie-postep.css';
import type { Client } from '../../domain';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import { sessionsOf } from '../../data/ops';
import { Switch } from '../../components/Switch';
import { Icon } from '../../components/ui';
import { weightHidden } from '../../lib/athletePrefs';
import { todayISO } from '../../lib/dates';
import { noWeightSummary } from '../../lib/hideWeight';
import { kgPl, signedPl } from '../../lib/progressBase';
import { fmtLong } from '../../format';
import { dLong, ScreenTop } from './parts';

/** „Nie pokazuj mi wagi” (Postępy, Ciało i Ustawienia). */
export function HideWeightSwitch({ client, disabled }: { client: Client; disabled?: boolean }) {
  const { saveClientEntry } = useStore();
  const on = weightHidden(client);
  return (
    <div className="zd-switch zd-card">
      <span>
        <b>Nie pokazuj mi wagi</b>
        <span className="muted small">liczbę widzi tylko trener</span>
      </span>
      <Switch on={on} label="Nie pokazuj mi wagi" disabled={disabled} onClick={() => void saveClientEntry(client.id, 'prefs', { id: 'hideWeight', on: !on }, on ? 'Waga znów jest widoczna.' : 'Waga ukryta. Ważysz się jak dotąd, liczbę widzi tylko trener.')} />
    </div>
  );
}

/** Centymetr krawiecki od–do z przesuwającą się kropką. */
function Tape({ from, to }: { from: number; to: number }) {
  const lo = Math.floor((Math.min(from, to) - 3) / 2) * 2;
  const hi = Math.ceil((Math.max(from, to) + 1.5) / 2) * 2;
  const W = 340;
  const X = (v: number) => 18 + ((v - lo) / (hi - lo)) * (W - 36);
  const every = hi - lo > 24 ? 10 : hi - lo > 12 ? 4 : 2;
  const marks = Array.from({ length: (hi - lo) * 2 + 1 }, (_, i) => lo + i / 2);
  return (
    <svg className="zd-tape" viewBox={`0 0 ${W} 84`} role="img" aria-label={`Obwód w pasie: z ${kgPl(from)} na ${kgPl(to)} cm`}>
      {marks.map((v) => (hi - lo > 24 && v % 1 ? null : <line key={v} x1={X(v)} x2={X(v)} y1={0} y2={v % 1 ? 13 : 24} />))}
      {marks.filter((v) => v % every === 0).map((v) => (
        <text key={v} x={X(v)} y={42} textAnchor="middle">
          {v}
        </text>
      ))}
      <line className="zd-tape-line" x1={X(from)} x2={X(to)} y1={64} y2={64} />
      <circle className="zd-tape-from" cx={X(from)} cy={64} r={6} />
      <circle className="zd-tape-to" cx={X(to)} cy={64} r={8} style={{ '--from': `${X(from) - X(to)}px` } as React.CSSProperties} />
    </svg>
  );
}

const cm = (v: number) => `${kgPl(v)} cm`;

export function NoWeightScreen({ client, onBack, onMeasure }: { client: Client; onBack: () => void; onMeasure: () => void }) {
  const { db } = useStore();
  const s = useMemo(() => noWeightSummary(client, sessionsOf(db, client.id), todayISO()), [client, db]);
  return (
    <>
      <ScreenTop
        onBack={onBack}
        right={
          <button type="button" className="mp-toplink" onClick={onMeasure}>
            + Pomiar
          </button>
        }
      />
      <div className="zd zd-noweight">
        <p className="muted small">od {dLong(s.from)}</p>
        {s.waist ? (
          <>
            <p className="zd-big">
              {s.waist.delta === 0 ? '0' : signedPl(s.waist.delta)}
              <small>cm</small>
            </p>
            <p className="zd-big-sub">w pasie</p>
            <Tape from={s.waist.from} to={s.waist.to} />
          </>
        ) : (
          <div className="mp-card">
            <b>Centymetr zamiast wagi</b>
            <p className="mp-q-text">Zmierz się w pasie dwa razy w odstępie kilku tygodni, a zobaczysz tu różnicę.</p>
            <button type="button" className="btn btn-secondary btn-block" onClick={onMeasure}>
              Dodaj obwód w pasie
            </button>
          </div>
        )}
        <dl className="zd-list">
          {s.thigh && (
            <div>
              <dt>Obwód uda</dt>
              <dd>
                <b>{cm(s.thigh.to)}</b> {s.thigh.delta === 0 ? 'bez zmian' : signedPl(s.thigh.delta)}
              </dd>
            </div>
          )}
          {s.lift && (
            <div>
              <dt>{s.lift.name}</dt>
              <dd>
                <b>
                  {kgPl(s.lift.load)} kg × {s.lift.reps}
                </b>{' '}
                {s.lift.kg === 0 ? 'bez zmian' : `${signedPl(s.lift.kg, 2)} kg`}
              </dd>
            </div>
          )}
          {s.mood && (
            <div>
              <dt>Samopoczucie</dt>
              <dd>
                <b>{s.mood.now} z 5</b> {s.mood.was != null && (s.mood.was === s.mood.now ? 'bez zmian' : `było ${s.mood.was}`)}
              </dd>
            </div>
          )}
        </dl>
        <HideWeightSwitch client={client} />
      </div>
    </>
  );
}

/** Po zapisaniu wagi przy włączonym ukrywaniu: liczba zamienia się w trzy kropki. */
export function WeightSaved({ value, onClose }: { value: number; onClose: () => void }) {
  const { profile } = useTrainerProfile();
  const [show, setShow] = useState(false);
  const by = profile.name?.trim().split(/\s+/)[0] || 'Trener';
  return (
    <div className="zd zd-saved">
      <div className="between zd-top">
        <span className="muted small first-cap">{fmtLong(todayISO())}</span>
        <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <h2 className="zd-head">Waga</h2>
      <div className="zd-dots" role="status" aria-label={show ? `${kgPl(value)} kg` : 'Liczba ukryta'}>
        {show ? (
          <b className="zd-big">
            {kgPl(value)}
            <small>kg</small>
          </b>
        ) : (
          <>
            <i />
            <i />
            <i />
          </>
        )}
      </div>
      <p className="zd-saved-t">
        <b>Zapisane</b>
        <span className="muted small">{by} widzi liczbę, Ty nie musisz.</span>
      </p>
      <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
        Gotowe
      </button>
      {!show && (
        <button type="button" className="link small zd-center" onClick={() => setShow(true)}>
          Pokaż mi ją tym razem
        </button>
      )}
    </div>
  );
}
