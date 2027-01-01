import { useCallback, useEffect, useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/ui';
import { NoNet } from '../../components/OwnFilm';
import { useOnline } from '../../components/OfflineBadge';
import { apptStart } from '../../data/ops';
import { useStore } from '../../data/store';
import { addDays, localDay, todayISO } from '../../lib/dates';
import { personFacts, pocketRows, stateLabel, type PocketRow } from '../../lib/pocket';
import { fmtLong } from '../../format';
import { useNav } from '../../nav';
import '../../styles/bez-sieci.css';

const t = (x: string) => x.replace(/^0/, '');

/** Karta na Pulpicie: czy dane dzisiejszych osób są w tym telefonie i z której godziny. */
export function DayPocketCard() {
  const { db, freshAt, pocketed } = useStore();
  const today = todayISO();
  const rows = pocketRows(db, today);
  const [open, setOpen] = useState(false);
  const online = useOnline();
  const [have, setHave] = useState<Set<string> | null>(null);
  const check = useCallback(() => pocketed().then((ids) => setHave(new Set(ids))), [pocketed]);
  useEffect(() => {
    void check();
  }, [check, freshAt, db.clients.length]);
  if (!rows.length) return null;
  const n = rows.filter((r) => have?.has(r.client.id)).length;
  const at = stateLabel(freshAt, today, addDays(today, -1), localDay);
  return (
    <>
      <button type="button" className="card pk-card" onClick={() => setOpen(true)}>
        <span>
          <b>{have ? `${n} z ${rows.length} w kieszeni` : 'Cały dzień w kieszeni'}</b>
          <small className="muted">{at ? `Stan z ${at}` : 'Dane na salę bez zasięgu'}</small>
        </span>
        {online ? <Icon name="chevR" size={20} /> : <NoNet />}
      </button>
      {open && <PocketSheet rows={rows} have={have ?? new Set()} at={at} online={online} onChecked={check} onClose={() => setOpen(false)} />}
    </>
  );
}

function PocketSheet({ rows, have, at, online, onChecked, onClose }: { rows: PocketRow[]; have: Set<string>; at: string; online: boolean; onChecked: () => Promise<void>; onClose: () => void }) {
  const { refresh, toast } = useStore();
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const [person, setPerson] = useState<string | null>(null);
  const n = rows.filter((r) => have.has(r.client.id)).length;
  const row = rows.find((r) => r.appt.id === person);
  const load = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await refresh();
    await onChecked();
    setBusy(false);
    if (ok) setRound((x) => x + 1);
    else toast('Nie udało się pobrać. W telefonie zostaje poprzedni stan.');
  };
  return (
    <Sheet label={row ? row.client.name : 'Cały dzień w kieszeni'} onClose={onClose}>
      {row ? (
        <PersonCard row={row} online={online} onBack={() => setPerson(null)} onClose={onClose} />
      ) : (
        <div className="pk">
          <p className="bs-top">
            <span className="first-cap">{fmtLong(todayISO())}</span>
            {online ? <span>{at}</span> : <NoNet />}
          </p>
          <div className="pk-stage">
            <ul key={round} className="pk-cards">
              {rows.map((r, i) => (
                <li key={r.appt.id} style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}>
                  <button type="button" onClick={() => setPerson(r.appt.id)}>
                    <b>{t(r.appt.time)}</b>
                    <span>{r.client.name}</span>
                    {have.has(r.client.id) && !busy ? <span className="pk-ok" role="img" aria-label="w telefonie"><Icon name="check" size={18} /></span> : <small className="muted">{busy ? 'pobieram' : 'brak'}</small>}
                  </button>
                </li>
              ))}
            </ul>
            <div className="pk-pocket">
              <h2>
                {n} z {rows.length} w kieszeni
              </h2>
              <p>Plan, wyniki, urazy. {at && `Stan z ${at}.`}</p>
              <button type="button" className="pk-get" disabled={busy || !online} onClick={() => void load()}>
                {busy ? 'Pobieram' : !online ? 'Pobierzesz, gdy wróci sieć' : 'Pobierz jeszcze raz'}
              </button>
            </div>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Zamknij
          </button>
        </div>
      )}
    </Sheet>
  );
}

function PersonCard({ row, online, onBack, onClose }: { row: PocketRow; online: boolean; onBack: () => void; onClose: () => void }) {
  const { db } = useStore();
  const { startLive, openClient } = useNav();
  const { appt, client } = row;
  return (
    <div className="pk pk-person">
      <div className="bs-top">
        <button type="button" className="link pk-back" onClick={onBack}>
          <Icon name="chevL" size={16} /> Dziś
        </button>
        {!online && <NoNet />}
      </div>
      <div>
        <p className="pk-time">{t(appt.time)}</p>
        <h2 className="pk-name">{client.name}</h2>
      </div>
      <dl className="pk-facts">
        {personFacts(db, row).map((f, i, all) => (
          <div key={i}>
            <dt>{all[i - 1]?.label === f.label ? '' : f.label}</dt>
            <dd>
              <b>{f.main}</b>
              {f.sub && <span>{f.sub}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {appt.status === 'planned' && !appt.kind ? (
        <button
          type="button"
          className="btn btn-primary btn-lg"
          onClick={() => {
            onClose();
            startLive(client.id, appt.id, undefined, apptStart(appt));
          }}
        >
          <Icon name="play" size={18} /> Prowadź trening
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-lg"
          onClick={() => {
            onClose();
            openClient(client.id);
          }}
        >
          Otwórz kartę
        </button>
      )}
      {!online && <p className="qs-hint muted small">Zapis wyślemy, gdy wróci sieć</p>}
    </div>
  );
}
