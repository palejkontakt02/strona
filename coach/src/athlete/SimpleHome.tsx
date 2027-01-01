/** 215. Prosty ekran: trzy duże przyciski i „Więcej”. Wybór: lib/simpleScreen.ts. */
import { Icon } from '../components/ui';
import { useAthleteUnread } from '../components/Chat';
import { OfflineBadge } from '../components/OfflineBadge';
import { put } from '../data/db';
import { useStore } from '../data/store';
import { useTrainerProfile } from '../data/trainerProfile';
import type { Client, Plan, TrainingSession } from '../domain';
import { todayISO } from '../lib/dates';
import { hasPause, dayMonth } from '../lib/pause';
import { nextWorkout, workoutDate } from '../lib/plan';
import { plainWorkout, simpleOn, visitLine } from '../lib/simpleScreen';
import { workoutMinutes } from './estimate';
import { upcomingVisits } from './History';
import '../styles/b7-f.css';

export function SimpleHome({ client, plan, sessions, run, onTrain, onVisits, onWrite, onMore }: { client: Client; plan: Plan | null; sessions: TrainingSession[]; run: unknown; onTrain: () => void; onVisits: () => void; onWrite: () => void; onMore: () => void }) {
  const { db } = useStore();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const nx = nextWorkout(plan, sessions);
  const paused = hasPause(client);
  const min = nx ? workoutMinutes(nx.workout, sessions, client.run, plan) : null;
  const date = plan && nx ? workoutDate(plan, plan.weeks.indexOf(nx.week), nx.workout) : undefined;
  const doneToday = sessions.some((s) => s.date === today);
  const what = nx ? `${plainWorkout(nx.workout.name)}${min ? `, ${min} minut` : ''}` : '';
  const train = paused ? `Przerwa. Wracamy ${dayMonth(client.pause.to)}` : run ? 'Dokończ zaczęty trening' : !nx ? 'Trening własny' : doneToday ? `Dziś już zrobione. Następny: ${what}` : date && date > today ? `Następny: ${what}` : `Dziś ${what}`;
  const visit = upcomingVisits(db.appointments, client.id)[0];
  const place = visit && db.locations.find((l) => l.id === visit.locationId)?.name;
  const unread = useAthleteUnread(client);
  const first = profile.name?.trim().split(/\s+/)[0];
  const write = unread ? `Masz ${unread === 1 ? 'nową wiadomość' : `nowe wiadomości: ${unread}`}` : profile.replyHours?.trim() || (first ? `Wiadomość do: ${first}` : 'Wiadomość do trenera');
  return (
    <div className="sm-home fade">
      <OfflineBadge />
      <button type="button" className="sm-tile k" disabled={paused} onClick={onTrain}>
        <span>
          Ćwiczę <Icon name="play" size={34} />
        </span>
        <p>{train}</p>
      </button>
      <button type="button" className="sm-tile" onClick={onVisits}>
        <span>
          Kiedy się widzimy <Icon name="cal" size={34} />
        </span>
        <p>
          {visit ? visitLine(visit, today) : 'Nie ma umówionej wizyty'}
          {place && <span className="f-block">{place}</span>}
        </p>
      </button>
      <button type="button" className="sm-tile" onClick={onWrite}>
        <span>
          Napisz <Icon name="chat" size={34} />
        </span>
        <p>{write}</p>
      </button>
      <button type="button" className="sm-more" onClick={onMore}>
        Więcej
      </button>
    </div>
  );
}

/** Karta trenera: włącza prosty ekran tej osobie. Późniejszy wybór podopiecznego na telefonie ma pierwszeństwo. */
export function SimpleScreenSetting({ client }: { client: Client }) {
  const { apply, latestDb } = useStore();
  const on = simpleOn(client, null);
  const set = (v: boolean) => {
    const cur = latestDb().clients.find((c) => c.id === client.id) ?? client;
    void apply([put('clients', { ...cur, simpleScreen: { on: v, at: new Date().toISOString() } })], v ? 'Prosty ekran włączony.' : 'Prosty ekran wyłączony.');
  };
  return (
    <section className="card section-gap">
      <label className="tp-check">
        <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
        <span>
          <b>Prosty ekran</b>
          <span className="muted small f-block">Trzy duże przyciski: Ćwiczę, Kiedy się widzimy, Napisz. Reszta aplikacji jest pod „Więcej”. {client.name.split(' ')[0]} może to zmienić u siebie w ustawieniach.</span>
        </span>
      </label>
    </section>
  );
}
