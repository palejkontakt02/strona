import { Icon } from '../components/ui';
import { useStore } from '../data/store';
import { fmtDay } from '../format';
import { todayISO } from '../lib/dates';
import { useNav } from '../nav';

export interface CoachDoneRow {
  label?: string;
  name: string;
  /** Plan: liczba serii roboczych i zapis ciężaru / RPE z planu. */
  plan: string;
  /** Wykonanie: zaliczone serie i najlepsza seria. */
  done: string;
  state: 'ok' | 'part' | 'skip';
}
export interface CoachDone {
  clientId: string;
  name: string;
  date: string;
  duration?: number;
  rows: CoachDoneRow[];
}

/** Podsumowanie po treningu prowadzonym przez trenera: plan a wykonanie, co dalej (ciężary, następna wizyta). */
export function TrainerDone({ info, onDone }: { info: CoachDone; onDone: () => void }) {
  const { db } = useStore();
  const { openClient, openModal } = useNav();
  const client = db.clients.find((c) => c.id === info.clientId);
  const first = (client?.name ?? '').split(' ')[0];
  const today = todayISO();
  const next = db.appointments
    .filter((a) => a.clientId === info.clientId && a.status === 'planned' && (a.date > today || (a.date === today && a.time > new Date().toTimeString().slice(0, 5))))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
  const ok = info.rows.filter((r) => r.state === 'ok').length;
  return (
    <div className="tdone fade">
      <header className="tdone-head">
        <p className="eyebrow">Trening zapisany</p>
        <h1>{info.name}</h1>
        <p className="muted">
          {[first, fmtDay(info.date), info.duration ? `${info.duration} min` : '', `${ok} z ${info.rows.length} ćwiczeń w całości`].filter(Boolean).join(' · ')}
        </p>
      </header>
      <section className="tdone-card" aria-label="Plan a wykonanie">
        <div className="tdone-row tdone-th" aria-hidden="true">
          <span>Ćwiczenie</span>
          <span>Plan</span>
          <span>Zrobione</span>
        </div>
        {info.rows.map((r, i) => (
          <div key={i} className={`tdone-row is-${r.state}`}>
            <span className="tdone-name">
              {r.label && <span className="ex-label">{r.label}</span>} {r.name}
            </span>
            <span className="tdone-plan">{r.plan}</span>
            <span className="tdone-done">
              {r.state === 'ok' && <Icon name="check" size={14} />} {r.done}
            </span>
          </div>
        ))}
      </section>
      <section className="tdone-card tdone-next" aria-label="Co dalej">
        <p className="tdone-visit">
          <Icon name="cal" size={16} />
          {next ? (
            <span>
              Następna wizyta: <b>{fmtDay(next.date)} {next.time}</b>
            </span>
          ) : (
            <span>Brak kolejnej wizyty w kalendarzu.</span>
          )}
        </p>
        {!next && (
          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={() => {
              onDone();
              openModal({ kind: 'appt', clientId: info.clientId });
            }}
          >
            Umów następną wizytę
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => {
            onDone();
            openClient(info.clientId, 'Plan');
          }}
        >
          Popraw ciężary na następny tydzień
        </button>
      </section>
      <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onDone}>
        Gotowe
      </button>
    </div>
  );
}
