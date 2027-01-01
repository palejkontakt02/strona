/**
 * 202. Pierwsze 90 dni: na Przeglądzie słupki (zrobione treningi tydzień po tygodniu) i kropki (rozmowy), a gdy osoba
 * zwalnia albo wypada termin rozmowy: „Zadzwoń dziś” z trzema pytaniami. Logika: lib/first90.ts.
 */
import { CallOrWrite } from '../../components/CallOrWrite';
import { Avatar, Icon } from '../../components/ui';
import { put } from '../../data/db';
import { plansOf, sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import type { Client } from '../../domain';
import { todayISO } from '../../lib/dates';
import { genitive } from '../../lib/farewell';
import { FIRST_DAYS, first90, withTalk, type Talk } from '../../lib/first90';
import { dayMonth } from '../../lib/pause';
import { currentPlan } from '../../lib/plan';
import { useNav } from '../../nav';
import { trainerNotesOf } from './Health';
import '../../styles/b7-f.css';

const pct = (day: number) => `${(day / FIRST_DAYS) * 100}%`;

export function First90Card({ client }: { client: Client }) {
  const { db, apply, latestDb, toast } = useStore();
  const today = todayISO();
  const talks = trainerNotesOf(db.trainer_notes, client.id).talks;
  const f = first90(client, currentPlan(plansOf(db, client.id)), sessionsOf(db, client.id), talks, today);
  if (!f) return null;
  const first = client.name.split(' ')[0];
  const to = genitive(first);
  const due = f.call && f.call.key !== 'slow' ? f.call.key : null;
  const max = Math.max(1, ...f.weeks.map((w) => Math.max(w.done, w.target)));
  const save = async (next: Talk[] | undefined, msg?: string) => apply([put('trainer_notes', { ...trainerNotesOf(latestDb().trainer_notes, client.id), talks: next })], msg);
  const done = async () => {
    // rozmowa „bo zwalnia” zalicza też planową, której termin akurat trwa
    const planned = f.talks.find((t) => !t.done && t.date <= today && t.day >= f.day - 8)?.key;
    const keys: Talk['key'][] = f.call!.key === 'slow' ? ['slow', ...(planned ? [planned] : [])] : [due!];
    if (await save(withTalk(talks, keys, today))) toast('Rozmowa zapisana.', { label: 'Cofnij', run: () => void save(talks) });
  };
  return (
    <section className="card f90" aria-label="Pierwsze 90 dni">
      <div className="card-head">
        <h4>Pierwsze 90 dni</h4>
        <span className="muted small num">
          dzień {f.day} z {FIRST_DAYS}
        </span>
      </div>
      <div className="f90-chart" role="img" aria-label={`Treningi w kolejnych tygodniach: ${f.weeks.map((w) => `${w.done} z ${w.target}`).join(', ')}. Odbyte rozmowy: ${f.talks.filter((t) => t.done).map((t) => t.label).join(', ') || 'brak'}.`}>
        <div className="f90-bars" style={{ height: max * 24 + 6 }}>
          {f.weeks.map((w, i) => (
            <i key={w.n} style={{ '--i': i } as React.CSSProperties} className={w.away ? 'is-away' : ''} title={`Tydzień ${w.n}: ${w.done} z ${w.target}${w.away ? ', zgłoszona nieobecność' : ''}`}>
              {Array.from({ length: w.full ? Math.max(w.done, w.target) : w.done }, (_, k) => k)
                .reverse()
                .map((k) => (
                  <u key={k} className={k < w.done ? '' : 'e'} />
                ))}
            </i>
          ))}
        </div>
        <div className="f90-axis">
          <b style={{ width: pct(f.day) }} />
        </div>
        {f.talks.map((t) => (
          <span key={t.key} className={`f90-talk ${t.done ? 'is-done' : t.past ? 'is-past' : ''}`} style={{ left: pct(t.day) }}>
            {t.label}
          </span>
        ))}
        <span className={`f90-now ${f.day > 62 ? 'is-left' : ''}`} style={{ left: pct(f.day) }}>
          <b>
            dziś{f.last ? `, ${f.last.done} z ${f.last.target}` : ''}
            {f.last && <span>w zeszłym tygodniu</span>}
          </b>
        </span>
      </div>
      <p className="muted small f90-legend">Słupki to zrobione treningi, pełne kropki to Twoje rozmowy.</p>
      {f.call ? (
        <div className="f90-call">
          <div>
            <h3 className="f-disp">Zadzwoń dziś</h3>
            <p className="muted small">{f.call.key === 'slow' && f.next ? `Rozmowa ${f.next.when} wypada ${dayMonth(f.next.date)}, ale ${first} już zwalnia.` : f.call.reason}</p>
            <div className="f-actions">
              <CallOrWrite client={client} label={to ? `Zadzwoń do ${to}` : 'Zadzwoń'} />
              <button type="button" className="btn btn-ghost" onClick={() => void done()}>
                <Icon name="check" size={16} /> Rozmowa odbyta
              </button>
            </div>
          </div>
          <ol>
            {f.call.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
        </div>
      ) : (
        f.next && (
          <p className="small">
            Następna rozmowa {f.next.when}: <b>{dayMonth(f.next.date)}</b>.
          </p>
        )
      )}
    </section>
  );
}

/** Pulpit: nowe osoby, do których warto dziś zadzwonić. */
export function First90DashCard() {
  const { db } = useStore();
  const { openClient } = useNav();
  const today = todayISO();
  const people = db.clients
    .map((c) => ({ c, f: first90(c, currentPlan(plansOf(db, c.id)), sessionsOf(db, c.id), trainerNotesOf(db.trainer_notes, c.id).talks, today) }))
    .filter((x) => x.f?.call)
    .sort((a, b) => Number(b.f!.slowing) - Number(a.f!.slowing));
  if (!people.length) return null;
  return (
    <section className="card start-pending" aria-label="Zadzwoń dziś">
      <div className="card-head">
        <h4>Zadzwoń dziś</h4>
        <span className="muted small">pierwsze 90 dni</span>
      </div>
      <ul className="start-pending-list">
        {people.map(({ c, f }) => (
          <li key={c.id}>
            <button type="button" className="start-pending-row" onClick={() => openClient(c.id, 'Przegląd')}>
              <Avatar name={c.name} size={32} />
              <span className="grow">
                <b>{c.name}</b>
                <span className="muted small f-block">{f!.call!.reason}</span>
              </span>
              <Icon name="chevR" size={14} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
