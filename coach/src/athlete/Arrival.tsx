import { Fragment, useState } from 'react';
import { Sheet } from '../components/Sheet';
import { useStore } from '../data/store';
import { sessionsOf } from '../data/ops';
import type { Appointment, Location } from '../domain';
import { fmtLong } from '../format';
import { arrivalSteps, firstTimeAt, hasArrival, mapsUrl, type ArrivalKey } from '../lib/arrival';
import { addDays, todayISO } from '../lib/dates';
import '../styles/dojazd.css';

const PATHS: Record<ArrivalKey, string> = {
  park: 'M4 16v-4l2-5.5h12L20 12v4zM4 12h16M6 16v2.5M18 16v2.5M7.5 14h1M15.5 14h1',
  door: 'M7 20.5V4h10v16.5M4.5 20.5h15M13.8 12.5v.01',
  next: 'M4 19h4v-4h4v-4h4V7h4',
};
const StepIcon = ({ k }: { k: ArrivalKey }) => (
  <span className="ar-ico" aria-hidden>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[k]} />
    </svg>
  </span>
);

/** Droga od samochodu do sali i „Prowadź”. */
function ArrivalBody({ l, a, first }: { l: Location; a: Appointment; first?: boolean }) {
  const steps = arrivalSteps(l);
  const maps = mapsUrl(l);
  const today = todayISO();
  return (
    <div className="ar">
      <p className="ar-top">
        <b>{first ? 'Pierwsza wizyta' : 'Jak dojechać'}</b>
        <span>{a.date === today ? 'dziś' : a.date === addDays(today, 1) ? 'jutro' : fmtLong(a.date)}</span>
      </p>
      <h2 className="ar-h">
        {a.time.replace(/^0/, '')} {l.name.replace(/\s*\(.*?\)/, '')}
      </h2>
      {l.address && <p className="muted ar-addr">{l.address}</p>}
      {steps.length > 0 && (
        <ol className="ar-steps">
          {steps.map((s, i) => (
            <Fragment key={s.key}>
              {i > 0 && (
                <li className={`ar-link ${i % 2 ? '' : 'is-back'}`} aria-hidden style={{ animationDelay: `${i * 180 - 60}ms` }}>
                  <i />
                  <i />
                </li>
              )}
              <li className={`ar-step ${i % 2 ? 'is-right' : ''}`} style={{ animationDelay: `${i * 180}ms` }}>
                <StepIcon k={s.key} />
                <span>
                  <b>{s.main}</b>
                  {s.sub && <span className="muted">{s.sub}</span>}
                </span>
              </li>
            </Fragment>
          ))}
        </ol>
      )}
      {maps && (
        <a className="btn btn-primary btn-lg ar-go" href={maps} target="_blank" rel="noopener noreferrer">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
            <path d="M21 3L3 10.5l7.5 3L13.5 21z" />
          </svg>
          Prowadź
        </a>
      )}
    </div>
  );
}

const placeOf = (a: Appointment | undefined, locations: Location[]) => {
  const l = a && locations.find((x) => x.id === a.locationId);
  return hasArrival(l) ? l : undefined;
};

/** Karta na Dziś przed pierwszą wizytą w danym miejscu (od tygodnia przed). Później wystarcza „Jak dojechać” przy wizycie. */
export function FirstVisitCard({ a, clientId }: { a: Appointment | undefined; clientId: string }) {
  const { db } = useStore();
  const l = placeOf(a, db.locations);
  if (!a || !l || !arrivalSteps(l).length || a.date > addDays(todayISO(), 7) || !firstTimeAt(l.id, clientId, db.appointments, sessionsOf(db, clientId))) return null;
  return (
    <section className="acard" aria-label="Jak dojechać na pierwszą wizytę">
      <ArrivalBody l={l} a={a} first />
    </section>
  );
}

/** Przycisk przy wizycie: „Jak dojechać” otwiera drogę i mapy. Bez adresu i wskazówek nie ma nic. */
export function ArrivalLink({ a }: { a: Appointment }) {
  const { db } = useStore();
  const [open, setOpen] = useState(false);
  const l = placeOf(a, db.locations);
  if (!l) return null;
  return (
    <>
      <button type="button" className="link small ar-open" onClick={() => setOpen(true)}>
        Jak dojechać
      </button>
      {open && (
        <Sheet label={`Jak dojechać: ${l.name}`} onClose={() => setOpen(false)}>
          <ArrivalBody l={l} a={a} />
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
            Zamknij
          </button>
        </Sheet>
      )}
    </>
  );
}
