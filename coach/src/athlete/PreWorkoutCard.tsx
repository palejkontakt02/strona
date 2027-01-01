import { healthWithLimits } from '../lib/healthLimits';
import { Avatar, Icon } from '../components/ui';
import type { Client } from '../domain';
import { sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { fmtDay, fmtWeekday, nEx } from '../format';
import { todayISO } from '../lib/dates';
import { preWorkout } from '../lib/preWorkout';
import type { Run } from '../lib/run';
import { workoutMinutes } from './estimate';
import { TalkNote as PreTalkNote, TrainerTalk } from '../components/TalkList';
import '../styles/prowadzenie.css';

/**
 * Karta „Przed treningiem”: pokazuje się po „Prowadź trening”, zanim zacznie się pierwsza seria.
 * Samopoczucie z dziś, ostatni ból, poprzednie wykonanie tego treningu, uwaga trenera i przypięta notatka.
 */
export function PreWorkoutCard({ client, run, onStart, onBack }: { client: Client; run: Run; onStart: () => void; onBack: () => void }) {
  const { db } = useStore();
  const today = todayISO();
  const sessions = sessionsOf(db, client.id);
  const tn = db.trainer_notes.find((n) => n.clientId === client.id);
  const info = preWorkout({ clientId: client.id, checkins: client.checkins ?? [], sessions, visits: tn?.visits, run, today });
  const plan = db.plans.find((p) => p.id === run.planId);
  const wo = plan?.weeks.flatMap((w) => w.workouts).find((k) => k.id === run.workoutId);
  const min = wo ? workoutMinutes(wo, sessions, client.run, plan) : null;
  const h = healthWithLimits(tn);
  const health = [h?.contraindications, h?.restrictions].filter(Boolean).join(' · ');
  const nothing = !info.wellness.length && !info.pain && !info.prev && !info.note && !tn?.pinned && !health;
  return (
    <div className="pre fade">
      <div className="between pre-top">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          <Icon name="chevL" size={16} /> Wróć
        </button>
        <span className="muted small">Przed treningiem</span>
      </div>
      <header className="pre-head">
        <Avatar name={client.name} size={44} />
        <div>
          <h1>{client.name}</h1>
          <p className="muted small">{[run.name, nEx(run.ex.length), min ? `ok. ${min} min` : ''].filter(Boolean).join(' · ')}</p>
        </div>
      </header>
      {/* „Do omówienia”: nieodhaczone wrócą przed następnym treningiem */}
      <TrainerTalk client={client} bare />
      {tn?.pinned && (
        <section className="pre-card pre-pin">
          <span className="eyebrow">Przypięta notatka</span>
          <p>
            <b>{tn.pinned.title}</b>
          </p>
          {tn.pinned.text && <p className="pre-text">{tn.pinned.text}</p>}
        </section>
      )}
      {(info.wellness.length > 0 || info.pain || health) && (
        <section className="pre-card">
          <span className="eyebrow">Samopoczucie dziś</span>
          {info.wellness.length > 0 ? (
            <p className="pre-chips">
              {info.wellness.map((w) => (
                <span key={w.label} className={`tag ${w.value <= 2 ? 'tag-warn' : 'tag-muted'}`}>
                  {w.label} {w.value}/5
                </span>
              ))}
            </p>
          ) : (
            <p className="muted small">Brak dzisiejszej ankiety. Zapytaj o sen i energię.</p>
          )}
          {info.pain && (
            <p className="pre-warn">
              Ostatnio bolało: {info.pain.where ? `${info.pain.where.toLowerCase()} ` : ''}
              {info.pain.where ? '' : `${info.pain.level}/10 `}
              {info.pain.ex ? `przy „${info.pain.ex}” ` : ''}({fmtWeekday(info.pain.date)} {fmtDay(info.pain.date)}).
            </p>
          )}
          {health && <p className="pre-warn">Z wywiadu: {health}</p>}
        </section>
      )}
      {info.prev && (
        <section className="pre-card">
          <span className="eyebrow">
            Poprzednio ten trening · {fmtWeekday(info.prev.date)} {fmtDay(info.prev.date)}
          </span>
          <ul className="pre-rows">
            {info.prev.rows.map((r) => (
              <li key={r.name}>
                <span>{r.name}</span>
                <b className="num">{r.text}</b>
              </li>
            ))}
          </ul>
          {info.prev.more > 0 && <p className="muted small">i jeszcze {info.prev.more}</p>}
        </section>
      )}
      {info.note && (
        <section className="pre-card">
          <span className="eyebrow">Twoja uwaga z ostatniego razu</span>
          <p className="pre-text">{info.note.text}</p>
        </section>
      )}
      {nothing && (
        <section className="pre-card">
          <p className="muted small">Pierwszy raz ten trening i nic do sprawdzenia: brak ankiety, bólu i wcześniejszych uwag.</p>
        </section>
      )}
      <PreTalkNote client={client} />
      <button type="button" className="btn btn-primary btn-lg btn-block pre-go" onClick={onStart}>
        Zaczynamy
      </button>
    </div>
  );
}
