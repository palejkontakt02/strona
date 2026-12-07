import { nextWorkout } from '../../lib/plan';
/**
 * Postępy podopiecznego: seria tygodni z wykonanym planem i podsumowanie tygodnia z animowanym wykresem.
 * Logika w lib/weekStreak.ts (z testami); tu tylko widok. Wygląd: styles/features.css.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Client } from '../../domain';
import { CountUp } from '../../components/CountUp';
import { Icon } from '../../components/ui';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { fmtShort, plural } from '../../format';
import { absentWeek } from '../../lib/absence';
import { addDays, todayISO } from '../../lib/dates';
import { weekStreak, weekSummary, type WeekCell } from '../../lib/weekStreak';

const NF0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
const NF1 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });

/** Seria tygodni z planem podopiecznego (null, gdy plan nie ma jeszcze żadnych dat — wtedy zostaje dotychczasowy licznik). */
export function usePlanStreak(client: Client) {
  const { db } = useStore();
  const sessions = sessionsOf(db, client.id);
  const today = todayISO();
  return useMemo(() => {
    const plans = db.plans.filter((p) => p.clientId === client.id);
    // plan realizowany po terminie: w kalendarzu ten tydzień jest pusty, ale podopieczny ma kolejny tydzień planu do zrobienia
    const active = plans.find((p) => p.active && !p.extra && !p.template) ?? null;
    const liveGoal = nextWorkout(active, sessions)?.week.workouts.filter((k) => k.exercises.some((e) => e.name.trim())).length ?? 0;
    const r = weekStreak(plans, sessions, today, client.absences?.length ? absentWeek(client.absences) : undefined, 10, liveGoal);
    const hasPlanData = r.cells.some((c) => c.state === 'ok' || c.state === 'miss' || c.state === 'live');
    return hasPlanData ? r : null;
  }, [db.plans, sessions, client.id, client.absences, today]);
}

const WEEKDAYS = ['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'ni'];

function cellLabel(c: WeekCell) {
  const when = `tydzień od ${fmtShort(c.monday)}`;
  if (c.state === 'ok') return `${when}: plan wykonany (${c.done} z ${c.planned})`;
  if (c.state === 'miss') return `${when}: ${c.done} z ${c.planned} treningów`;
  if (c.state === 'live') return `${when}: w toku (${c.done} z ${c.planned})`;
  return `${when}: bez planu albo nieobecność`;
}

/** Karta serii: duża liczba, kropki ostatnich tygodni, rekord. Nowy tydzień w serii = krótka animacja. */
export function StreakCard({ client }: { client: Client }) {
  const r = usePlanStreak(client);
  const key = `fitowa-streak:${client.id}`;
  const [fresh, setFresh] = useState(false);
  const current = r?.current ?? 0;
  useEffect(() => {
    if (!r) return;
    let seen = 0;
    try {
      seen = Number(localStorage.getItem(key) ?? 0) || 0;
      localStorage.setItem(key, String(current));
    } catch {
      // bez pamięci — bez animacji „nowy tydzień”
    }
    if (current > seen && seen > 0) {
      setFresh(true);
      navigator.vibrate?.([30, 40, 30]);
    }
  }, [r, current, key]);
  if (!r) return null;
  const w = r.thisWeek;
  return (
    <section className={`acard pg-card streak-card ${fresh ? 'is-fresh' : ''}`} aria-labelledby="pg-streak-h">
      <h3 id="pg-streak-h">Seria z planem</h3>
      <div className="streak-top">
        <span className="streak-num" aria-label={`${current} ${plural(current, 'tydzień', 'tygodnie', 'tygodni')} z rzędu`}>
          <Icon name="flame" size={26} />
          <b>
            <CountUp value={current} format={(n) => String(Math.round(n))} />
          </b>
        </span>
        <span className="streak-text">
          <b>{plural(current, 'tydzień', 'tygodnie', 'tygodni')} z rzędu</b>
          <span className="muted small">z wykonanym planem. Rekord: {r.best}.</span>
        </span>
      </div>
      <ol className="streak-dots" aria-label="Ostatnie tygodnie">
        {r.cells.map((c, i) => (
          <li key={c.monday} className={`sd sd-${c.state}`} style={{ ['--i' as string]: i }} title={cellLabel(c)} aria-label={cellLabel(c)}>
            {c.state === 'ok' && <Icon name="check" size={12} />}
          </li>
        ))}
      </ol>
      <p className="muted small">
        {w.state === 'ok'
          ? 'Ten tydzień masz już zaliczony.'
          : w.state === 'live'
            ? `Ten tydzień: ${w.done} z ${w.planned} treningów. ${w.planned - w.done === 1 ? 'Jeszcze jeden' : `Jeszcze ${w.planned - w.done}`}, żeby przedłużyć serię.`
            : 'W tym tygodniu plan nie ma treningów, seria czeka.'}{' '}
        Tydzień zgłoszonej nieobecności serii nie przerywa.
      </p>
    </section>
  );
}

const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);

/** Podsumowanie tygodnia: cztery liczby (z poprzednim tygodniem) i wykres serii dzień po dniu (rośnie przy wejściu). */
export function WeekSummaryCard({ client }: { client: Client }) {
  const { db } = useStore();
  const sessions = sessionsOf(db, client.id);
  const today = todayISO();
  const w = useMemo(() => weekSummary(sessions, today), [sessions, today]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)));
    return () => cancelAnimationFrame(t);
  }, []);
  const max = Math.max(4, ...w.setsByDay.now, ...w.setsByDay.prev);
  const todayIdx = (new Date(`${today}T12:00:00`).getDay() + 6) % 7;
  const empty = w.now.sessions === 0 && w.prev.sessions === 0;
  const tiles: { k: string; label: string; now: number; prev: number; fmt: (n: number) => string; unit?: string }[] = [
    { k: 'ses', label: 'Treningi', now: w.now.sessions, prev: w.prev.sessions, fmt: (n) => NF0.format(Math.round(n)) },
    { k: 'min', label: 'Czas', now: w.now.minutes, prev: w.prev.minutes, fmt: (n) => fmtMin(Math.round(n)) },
    { k: 'ton', label: 'Podniesione łącznie', now: w.now.tonnage / 1000, prev: w.prev.tonnage / 1000, fmt: (n) => NF1.format(n), unit: ' t' },
    { k: 'set', label: 'Serie robocze', now: w.now.sets, prev: w.prev.sets, fmt: (n) => NF0.format(Math.round(n)) },
  ];
  return (
    <section className="acard pg-card wsum" aria-labelledby="pg-wsum-h">
      <div className="pg-head">
        <h3 id="pg-wsum-h">Ten tydzień</h3>
        <span className="muted small">
          {fmtShort(w.now.monday)} – {fmtShort(addDays(w.now.monday, 6))}
        </span>
      </div>
      {empty ? (
        <p className="muted">Jeszcze nic w tym ani w poprzednim tygodniu. Pierwszy trening zapełni ten ekran.</p>
      ) : (
        <>
          <dl className="wsum-tiles">
            {tiles.map((t) => {
              const grow = t.prev > 0 ? Math.min(100, (t.now / t.prev) * 100) : t.now > 0 ? 100 : 0;
              return (
                <div key={t.k} className="wsum-tile">
                  <dt>{t.label}</dt>
                  <dd>
                    <CountUp value={t.now} format={t.fmt} />
                    {t.unit && <small>{t.unit}</small>}
                  </dd>
                  <span className="wsum-meter" aria-hidden="true">
                    <i style={{ width: ready ? `${grow}%` : '0%' }} />
                  </span>
                  <span className="muted small">
                    poprzednio: {t.fmt(t.prev)}
                    {t.unit ?? ''}
                  </span>
                </div>
              );
            })}
          </dl>
          <h4 className="pg-sub">Serie dzień po dniu</h4>
          <div className="wsum-chart" role="img" aria-label={`Serie robocze w dniach tygodnia: ${w.setsByDay.now.map((v, i) => `${WEEKDAYS[i]} ${v}`).join(', ')}`}>
            {w.setsByDay.now.map((v, i) => (
              <div key={i} className={`wsum-col ${i === todayIdx ? 'is-today' : ''} ${i > todayIdx ? 'is-future' : ''}`} style={{ ['--i' as string]: i }}>
                <span className="wsum-val">{v > 0 ? v : ''}</span>
                <span className="wsum-bar">
                  <i style={{ height: ready ? `${(v / max) * 100}%` : '0%' }} />
                  {w.setsByDay.prev[i] > 0 && <em style={{ bottom: `${(w.setsByDay.prev[i] / max) * 100}%` }} title={`poprzedni tydzień: ${w.setsByDay.prev[i]}`} />}
                </span>
                <span className="wsum-dow">{WEEKDAYS[i]}</span>
              </div>
            ))}
          </div>
          <p className="muted small wsum-legend">
            <i className="lg-now" /> ten tydzień <i className="lg-prev" /> poprzedni tydzień
          </p>
        </>
      )}
    </section>
  );
}
