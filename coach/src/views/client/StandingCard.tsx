import { useState } from 'react';
import { Card, Field, Icon, Modal } from '../../components/ui';
import { LocationSelect } from '../../components/location';
import { del, put } from '../../data/db';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Client } from '../../domain';
import { fmtShort, fmtWeekday, plural, uid } from '../../format';
import { todayISO } from '../../lib/dates';
import { DEFAULT_STANDING_WEEKS, futureOfSlot, slotTitle, standingDue, standingExceptions, STANDING_WEEKS, type StandingSlot } from '../../lib/standing';
import '../../styles/b5-trener.css';

const DAYS: [number, string][] = [[1, 'pon'], [2, 'wt'], [3, 'śr'], [4, 'czw'], [5, 'pt'], [6, 'sob'], [7, 'nd']];
const dayLabel = (d: string) => `${fmtWeekday(d).replace('.', '')} ${fmtShort(d)}`;

/** Karta podopiecznego: stałe terminy bez daty końca (wizyty dopisują się same) i ich wyjątki. */
export function StandingCard({ client }: { client: Client }) {
  const { db, apply, ask } = useStore();
  const [adding, setAdding] = useState(false);
  const today = todayISO();
  const slots = client.standing ?? [];
  const weeks = client.standingWeeks ?? DEFAULT_STANDING_WEEKS;
  const loc = (id?: string) => db.locations.find((l) => l.id === (id ?? client.locationId))?.name;
  /** Zapis podopiecznego i od razu dopisanie brakujących wizyt. */
  const saveClient = (next: Client, msg: string) => {
    const due = standingDue(next, today, uid, new Date().toTimeString().slice(0, 5));
    return apply(due ? [put('clients', due.client), ...due.appts.map((a) => put('appointments', a))] : [put('clients', next)], msg + (due?.appts.length ? ` Dopisano ${due.appts.length} ${plural(due.appts.length, 'wizytę', 'wizyty', 'wizyt')}.` : ''));
  };
  const end = async (s: StandingSlot) => {
    const future = futureOfSlot(s.id, db.appointments, today);
    if (!(await ask(`Zakończyć stały termin „${slotTitle(s)}”?${future.length ? ` Z kalendarza zniknie ${future.length} ${plural(future.length, 'zaplanowana wizyta', 'zaplanowane wizyty', 'zaplanowanych wizyt')}.` : ''} Odbyte wizyty i treningi zostają.`, { confirm: 'Zakończ' }))) return;
    await apply([put('clients', { ...client, standing: slots.filter((x) => x.id !== s.id) }), ...future.map((a) => del('appointments', a.id))], 'Stały termin zakończony.');
  };
  if (client.status !== 'aktywny' && !slots.length) return null;
  return (
    <Card
      title="Stałe terminy"
      className="b5-standing"
      action={
        client.status === 'aktywny' && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} /> Dodaj
          </button>
        )
      }
    >
      {slots.length === 0 ? (
        <p className="muted small">Ustaw raz dzień i godzinę. Wizyty dopisują się same na kilka tygodni naprzód, bez daty końca. Święta i zgłoszone nieobecności są pomijane.</p>
      ) : (
        <>
          <ul className="rows">
            {slots.map((s) => {
              const ex = standingExceptions(s, db.appointments, today, dayLabel);
              return (
                <li key={s.id} className="row b5-standing-row">
                  <span className="grow">
                    <b>{slotTitle(s)}</b>{' '}
                    <span className="muted small">
                      {s.duration || 60} min{loc(s.locationId) ? ` · ${loc(s.locationId)}` : ''} · {s.paused ? 'wstrzymany' : 'co tydzień'}
                    </span>
                    {ex.length > 0 && (
                      <span className="b5-standing-ex small">
                        <span className="muted">Wyjątki: </span>
                        {ex.slice(0, 4).map((e) => `${dayLabel(e.date)} ${e.text}`).join(' · ')}
                        {ex.length > 4 ? ` i ${ex.length - 4} więcej` : ''}
                      </span>
                    )}
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void saveClient({ ...client, standing: slots.map((x) => (x.id === s.id ? { ...x, paused: !x.paused } : x)) }, s.paused ? 'Stały termin wznowiony.' : 'Stały termin wstrzymany. Nowe wizyty nie będą dopisywane.')}>
                    {s.paused ? 'Wznów' : 'Wstrzymaj'}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void end(s)}>
                    Zakończ
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="b5-standing-weeks">
            <span className="small">Jak daleko dopisywać wizyty</span>
            <span className="repeat-chips" role="group" aria-label="Ile tygodni naprzód">
              {STANDING_WEEKS.map((n) => (
                <button key={n} type="button" className={`chip-btn ${weeks === n ? 'active' : ''}`} aria-pressed={weeks === n} onClick={() => weeks !== n && void saveClient({ ...client, standingWeeks: n }, `Wizyty dopisują się na ${n} tyg. naprzód.`)}>
                  {n} tyg.
                </button>
              ))}
            </span>
          </div>
          <p className="muted small">Bez daty końca. Co tydzień dopisuje się kolejny. Zmiana jednej wizyty w kalendarzu zapisuje się jako wyjątek.</p>
        </>
      )}
      {adding && <AddSlot client={client} onClose={() => setAdding(false)} onSave={(s) => saveClient({ ...client, standing: [...slots, s] }, `Stały termin: ${slotTitle(s)}.`)} />}
    </Card>
  );
}

function AddSlot({ client, onClose, onSave }: { client: Client; onClose: () => void; onSave: (s: StandingSlot) => Promise<boolean> }) {
  const { toast } = useStore();
  const { profile } = useTrainerProfile();
  const [day, setDay] = useState(2);
  const [time, setTime] = useState('18:00');
  const [duration, setDuration] = useState(String(profile.defaultDuration ?? 60));
  const [locationId, setLocationId] = useState(client.locationId ?? '');
  return (
    <Modal
      title={`Stały termin: ${client.name}`}
      onClose={onClose}
      submitLabel="Dodaj stały termin"
      onSubmit={async () => {
        const d = parseInt(duration, 10);
        if (!/^\d{2}:\d{2}$/.test(time)) return toast('Podaj godzinę.');
        if (!(d >= 5 && d <= 600)) return toast('Czas wizyty: od 5 do 600 minut.');
        if ((client.standing ?? []).some((s) => s.day === day && s.time === time)) return toast('Taki stały termin już jest.');
        if (await onSave({ id: uid(), day, time, duration: d, ...(locationId ? { locationId } : {}) })) onClose();
      }}
    >
      <p className="eyebrow">Dzień tygodnia</p>
      <div className="repeat-chips" role="group" aria-label="Dzień tygodnia">
        {DAYS.map(([n, l]) => (
          <button key={n} type="button" className={`chip-btn ${day === n ? 'active' : ''}`} aria-pressed={day === n} onClick={() => setDay(n)}>
            {l}
          </button>
        ))}
      </div>
      <div className="form-grid">
        <Field label="Godzina">
          <input className="input" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} required />
        </Field>
        <Field label="Czas (min)">
          <input className="input" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </Field>
        <Field label="Miejsce" wide>
          <LocationSelect value={locationId} onChange={setLocationId} />
        </Field>
      </div>
      <p className="muted small">Wizyty dopiszą się od razu na najbliższe tygodnie i będą dochodzić same. Święta i zgłoszone nieobecności są pomijane.</p>
    </Modal>
  );
}
