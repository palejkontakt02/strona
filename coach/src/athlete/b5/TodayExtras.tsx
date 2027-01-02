import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EmptyArt } from '../../components/EmptyArt';
import { Icon } from '../../components/ui';
import { Sheet } from '../../components/Sheet';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Client, DayLog, ISODate } from '../../domain';
import { fmtDay, fmtShort, fmtWeekday, plural } from '../../format';
import { athleteWeek, fmtGymTime, fmtLifted, isSunday } from '../../lib/athleteWeek';
import { localDay, todayISO, weekStart } from '../../lib/dates';
import { openNotice } from '../../lib/planNotice';
import { uiPref } from '../../lib/uiPrefs';
import { extraOn, fmtSleep, foodScore, foodStreak, foodWeek, goalCount, simpleGoals, sleepGoal, SLEEP_MAX, SLEEP_MIN, STEPS_MAX, STEPS_STEP, tapGoal, weekAverages, type DayExtra } from '../../lib/dayExtra';
import { doneOn, dueOn } from '../../lib/habits';
import { karnetDaysText, karnetLeftText, karnetOf, karnetVisible } from '../../lib/karnet';
import { athleteNotifs, isUnread, markSeen, NOTIF_SEEN_KEY, notifWhen, parseSeen, splitByDay, unreadCount, type Notif, type NotifGroup, type NotifSeen } from '../../lib/notifications';
import { rangeLabel } from '../../lib/weekReview';
import '../../styles/b5-podopieczny.css';

const nf = new Intl.NumberFormat('pl-PL');

/* ---------- 55: zwinięty wiersz na ekranie „Dziś” ---------- */

/** Wiersz „Dziś”, który rozwija kartę dotknięciem. Gdy karta w środku nic nie pokazuje, wiersza nie ma (CSS :has). */
export function TodayRow({ title, hint, children, open }: { title: string; hint?: ReactNode; children: ReactNode; open?: boolean }) {
  return (
    <details className="td-row" open={open}>
      <summary>
        <span className="td-row-title">{title}</span>
        {hint && <span className="td-row-hint muted small">{hint}</span>}
        <Icon name="chevR" size={16} />
      </summary>
      <div className="td-row-body">{children}</div>
    </details>
  );
}

/* ---------- 40: karnet z datą ważności i licznikiem ---------- */

export function KarnetCard({ client }: { client: Client }) {
  const { db } = useStore();
  const today = todayISO();
  const k = karnetOf(client, db.sessions.filter((s) => s.clientId === client.id), today);
  if (!karnetVisible(client, k)) return null;
  const used = Math.max(0, k.size - Math.max(0, k.left));
  return (
    <section className={`acard b5-karnet ${k.expired || k.left <= 0 ? 'is-end' : ''}`} aria-label="Twój pakiet">
      <div className="b5-karnet-top">
        <span>
          <span className="eyebrow">Twój pakiet</span>
          <strong className="b5-karnet-left">
            {Math.max(0, k.left)} <small>{karnetLeftText(k)}</small>
          </strong>
        </span>
        {k.validTo && (
          <span className="b5-karnet-date">
            <span className="muted small">ważny do</span>
            <b>{fmtDay(k.validTo)}</b>
            <span className={`small ${k.soon || k.expired ? 'warn-text' : 'muted'}`}>{karnetDaysText(k)}</span>
          </span>
        )}
      </div>
      <div className="b5-karnet-dots" role="img" aria-label={`Wykorzystane ${used} z ${k.size}`}>
        {Array.from({ length: Math.min(k.size, 24) }, (_, i) => (
          <i key={i} className={i < used ? 'on' : ''} />
        ))}
      </div>
      {k.validTo && <p className="muted small">Data ważności jest informacją od trenera. Aplikacja niczego sama nie blokuje.</p>}
    </section>
  );
}

/* ---------- 73: kroki i sen suwakiem ---------- */

export function StepsSleepCard({ client, readOnly }: { client: Client; readOnly?: boolean }) {
  const { saveClientEntry } = useStore();
  const today = todayISO();
  const log = (client.dayLog ?? []).find((l) => l.date === today);
  const extra = extraOn(client.dayExtra, today);
  const [steps, setSteps] = useState<number | undefined>(log?.steps);
  const [sleep, setSleep] = useState<number | undefined>(extra?.sleepMin);
  const [week, setWeek] = useState(false);
  const live = useRef({ client, log, extra });
  live.current = { client, log, extra };
  const stepGoal = client.targets?.steps && client.targets.steps > 0 ? client.targets.steps : 8000;
  // cel od trenera większy niż zwykły zakres suwaka: suwak sięga do celu
  const stepsMax = Math.max(STEPS_MAX, Math.ceil(stepGoal / 5000) * 5000);
  const goal = sleepGoal(client);
  const saveSteps = (v: number) => {
    if (readOnly || v === live.current.log?.steps) return;
    const d: DayLog = { ...(live.current.log ?? { date: today }), date: today, steps: v };
    void saveClientEntry(client.id, 'dayLog', d);
  };
  const saveSleep = (v: number) => {
    if (readOnly || v === live.current.extra?.sleepMin) return;
    const d: DayExtra = { ...(live.current.extra ?? { date: today }), date: today, sleepMin: v };
    void saveClientEntry(client.id, 'dayExtra', d);
  };
  const avg = weekAverages(client.dayLog, client.dayExtra, today);
  const pct = (v: number | undefined, max: number, min = 0) => `${Math.round((Math.max(min, Math.min(max, v ?? min)) - min) / (max - min) * 100)}%`;
  return (
    <section className="acard b5-slide" aria-label="Kroki i sen">
      <div className="between">
        <h3>Kroki i sen</h3>
        <span className="muted small">przesuń i puść, zapisze się samo</span>
      </div>
      <label className="b5-slide-row">
        <span className="b5-slide-head">
          <span>Kroki dziś</span>
          <b>{steps != null ? nf.format(steps) : 'brak wpisu'}</b>
        </span>
        <input type="range" min={0} max={stepsMax} step={STEPS_STEP} value={steps ?? 0} disabled={readOnly} style={{ ['--v' as string]: pct(steps, stepsMax) }} onChange={(e) => setSteps(Number(e.target.value))} onPointerUp={(e) => saveSteps(Number(e.currentTarget.value))} onKeyUp={(e) => saveSteps(Number(e.currentTarget.value))} onBlur={(e) => steps != null && saveSteps(Number(e.currentTarget.value))} aria-valuetext={`${steps ?? 0} kroków`} />
        <span className="b5-slide-foot muted small">
          <span>cel {nf.format(stepGoal)}</span>
          <span>{steps == null ? '' : steps >= stepGoal ? 'cel zrobiony' : `brakuje ${nf.format(stepGoal - steps)}`}</span>
        </span>
      </label>
      <label className="b5-slide-row">
        <span className="b5-slide-head">
          <span>Sen ostatniej nocy</span>
          <b>{sleep != null ? fmtSleep(sleep) : 'brak wpisu'}</b>
        </span>
        <input type="range" min={SLEEP_MIN} max={SLEEP_MAX} step={15} value={sleep ?? goal} disabled={readOnly} style={{ ['--v' as string]: pct(sleep ?? goal, SLEEP_MAX, SLEEP_MIN) }} onChange={(e) => setSleep(Number(e.target.value))} onPointerUp={(e) => saveSleep(Number(e.currentTarget.value))} onKeyUp={(e) => saveSleep(Number(e.currentTarget.value))} onBlur={(e) => sleep != null && saveSleep(Number(e.currentTarget.value))} aria-valuetext={fmtSleep(sleep ?? goal)} />
        <span className="b5-slide-foot muted small">
          <span>cel {fmtSleep(goal)}</span>
          <span>{sleep == null ? '' : sleep >= goal ? 'cel zrobiony' : `brakuje ${fmtSleep(goal - sleep)}`}</span>
        </span>
      </label>
      <button type="button" className="link small" aria-expanded={week} onClick={() => setWeek(!week)}>
        {week ? 'Schowaj tydzień' : 'Średnia z tygodnia'}
      </button>
      {week && (
        <p className="small b5-slide-week">
          Kroki: <b>{avg.steps != null ? nf.format(avg.steps) : 'brak wpisów'}</b> · Sen: <b>{avg.sleepMin != null ? fmtSleep(avg.sleepMin) : 'brak wpisów'}</b>
          <span className="muted"> (ostatnie 7 dni, tylko dni z wpisem)</span>
        </p>
      )}
    </section>
  );
}

/* ---------- 77: proste cele żywieniowe ---------- */

export function SimpleFoodCard({ client, readOnly }: { client: Client; readOnly?: boolean }) {
  const { saveClientEntry } = useStore();
  const today = todayISO();
  const goals = simpleGoals(client);
  const saved = extraOn(client.dayExtra, today);
  const [draft, setDraft] = useState<DayExtra | undefined>(saved);
  const timer = useRef<number>();
  const pending = useRef<DayExtra | null>(null);
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const flush = () => {
    window.clearTimeout(timer.current);
    const d = pending.current;
    pending.current = null;
    // sen z karty obok mógł się zapisać w międzyczasie: bierzemy go z aktualnego wpisu
    if (d) void saveClientEntry(client.id, 'dayExtra', { ...d, ...(savedRef.current?.sleepMin != null ? { sleepMin: savedRef.current.sleepMin } : {}) });
  };
  // wyjście z ekranu, schowanie albo zamknięcie aplikacji zaraz po dotknięciu: zapis bez czekania na zwłokę
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    const now = () => flushRef.current();
    window.addEventListener('pagehide', now);
    document.addEventListener('visibilitychange', now);
    return () => {
      window.removeEventListener('pagehide', now);
      document.removeEventListener('visibilitychange', now);
      now();
    };
  }, []);
  if (!goals.length) return null;
  const cur = draft ?? saved;
  const score = foodScore(goals, cur);
  const streak = foodStreak(goals, withToday(client.dayExtra, cur), today);
  const tap = (i: number, n: number) => {
    if (readOnly) return;
    const g = goals[i];
    const have = goalCount(cur, g);
    // dotknięcie ostatniego zaznaczonego pola cofa je, inne ustawia licznik na to pole
    const next = tapGoal(cur, today, g, n === have ? n - 1 : n);
    setDraft(next);
    pending.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 700);
  };
  return (
    <section className="acard b5-food" aria-label="Cele żywieniowe na dziś">
      <div className="between">
        <h3>Dzisiejsze cele</h3>
        <span className="muted small">
          {score.done} z {score.total}
        </span>
      </div>
      <ul className="b5-food-list">
        {goals.map((g, i) => {
          const have = goalCount(cur, g);
          return (
            <li key={g.id} className={have >= g.target ? 'is-done' : ''}>
              <span className="b5-food-txt">
                <b>{g.title}</b>
                {g.hint && <span className="muted small">{g.hint}</span>}
              </span>
              <span className="b5-food-taps" role="group" aria-label={`${g.title}: ${have} z ${g.target}`}>
                {Array.from({ length: g.target }, (_, n) => (
                  <button key={n} type="button" className={n < have ? 'on' : ''} aria-pressed={n < have} aria-label={`${g.title}: ${n + 1}`} disabled={readOnly} onClick={() => tap(i, n + 1)}>
                    {n < have ? <Icon name="check" size={14} /> : n + 1}
                  </button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="b5-food-week" aria-label="Ten tydzień">
        {foodWeek(goals, withToday(client.dayExtra, cur), today).map((d) => (
          <span key={d.date} className={`${d.full ? 'on' : ''} ${d.date === today ? 'today' : ''} ${d.future ? 'future' : ''}`}>
            <small>{fmtWeekday(d.date).slice(0, 2)}</small>
            <i>{d.full && <Icon name="check" size={12} />}</i>
          </span>
        ))}
      </div>
      <p className="muted small">{streak > 1 ? `${streak} ${plural(streak, 'dzień', 'dni', 'dni')} z rzędu z kompletem. ` : ''}Bez liczenia kalorii: dotknij pola po każdej porcji.</p>
    </section>
  );
}
const withToday = (list: DayExtra[] | undefined, cur: DayExtra | undefined): DayExtra[] => (cur ? [...(list ?? []).filter((x) => x.date !== cur.date), cur] : (list ?? []));

/* ---------- 53: niedzielne podsumowanie tygodnia ---------- */

export function SundayCard({ client }: { client: Client }) {
  const { db } = useStore();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const key = `fitowa-sunday-seen:${client.id}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === weekStart(today);
    } catch {
      return false;
    }
  });
  const w = useMemo(
    () => (isSunday(today) ? athleteWeek(client, db.sessions.filter((s) => s.clientId === client.id), db.plans.filter((p) => p.clientId === client.id), db.appointments.filter((a) => a.clientId === client.id), today) : null),
    [client, db.sessions, db.plans, db.appointments, today],
  );
  if (!w || hidden || (w.done === 0 && !w.note)) return null;
  const first = (profile.name || 'Trener').split(' ')[0];
  return (
    <section className="acard b5-sunday" aria-label="Twój tydzień">
      <span className="eyebrow">Twój tydzień · {rangeLabel(w.from, w.to).replace(/ \d{4}$/, '')}</span>
      <h3 className="b5-sunday-title">
        {w.goal ? `${w.done} z ${w.goal} ${plural(w.goal, 'treningu', 'treningów', 'treningów')}` : `${w.done} ${plural(w.done, 'trening', 'treningi', 'treningów')}`}
        {w.planWeek ? <small className="muted"> · tydzień {w.planWeek.n} z {w.planWeek.total}</small> : null}
      </h3>
      <dl className="b5-sunday-kpi">
        {w.minutes > 0 && (
          <div>
            <dt>Czas na sali</dt>
            <dd>{fmtGymTime(w.minutes)}</dd>
          </div>
        )}
        {w.kg > 0 && (
          <div>
            <dt>Podniesione</dt>
            <dd>{fmtLifted(w.kg)}</dd>
          </div>
        )}
        {w.habits && (
          <div>
            <dt>Nawyki</dt>
            <dd>
              {w.habits.done} z {w.habits.total}
            </dd>
          </div>
        )}
      </dl>
      {w.record && (
        <p className="b5-sunday-rec">
          <Icon name="trophy" size={16} tone="plum" />
          <span>
            <b>Rekord tygodnia:</b> {w.record.name} {w.record.load} kg × {w.record.reps}
          </span>
        </p>
      )}
      {w.note && (
        <blockquote className="b5-sunday-note">
          <span className="eyebrow">{first}</span>
          {w.note}
        </blockquote>
      )}
      {w.ahead.length > 0 && (
        <>
          <p className="eyebrow">Przed Tobą</p>
          <ul className="b5-sunday-ahead">
            {w.ahead.slice(0, 4).map((a) => (
              <li key={a.date + a.name}>
                <span className="muted first-cap">
                  {fmtWeekday(a.date).replace('.', '')} {fmtShort(a.date)}
                </span>
                <b>{a.name}</b>
                {a.time && <span className="muted small">{a.time}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      <button
        type="button"
        className="btn btn-secondary btn-block"
        onClick={() => {
          try {
            localStorage.setItem(key, weekStart(today));
          } catch {
            /* schowane do odświeżenia */
          }
          setHidden(true);
        }}
      >
        Zobaczone
      </button>
    </section>
  );
}

/* ---------- 60: centrum powiadomień ---------- */

const FILTERS: [NotifGroup | 'all', string][] = [['all', 'Wszystkie'], ['trener', 'Od trenera'], ['terminy', 'Terminy']];

/** Dzwonek w nagłówku „Dziś” z liczbą nowych; arkusz z listą, filtrami i przejściem do właściwej zakładki. */
export function NotifBell({ client, onGo }: { client: Client; onGo: (go: Notif['go']) => void }) {
  const { db } = useStore();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const key = NOTIF_SEEN_KEY(client.id);
  const [seen, setSeen] = useState<NotifSeen>(() => {
    try {
      return parseSeen(localStorage.getItem(key));
    } catch {
      return {};
    }
  });
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<NotifGroup | 'all'>('all');
  const list = useMemo(
    () => athleteNotifs(client, { plans: db.plans.filter((p) => p.clientId === client.id), sessions: db.sessions.filter((s) => s.clientId === client.id), appointments: db.appointments.filter((a) => a.clientId === client.id), trainerName: profile.name }, today),
    [client, db.plans, db.sessions, db.appointments, profile.name, today],
  );
  const store = (s: NotifSeen) => {
    try {
      localStorage.setItem(key, JSON.stringify(s));
    } catch {
      /* do zamknięcia karty */
    }
    setSeen(s);
  };
  const n = unreadCount(list, seen);
  const shown = list.filter((x) => filter === 'all' || x.group === filter);
  const parts = splitByDay(shown, today);
  const row = (x: Notif) => {
    const unread = isUnread(x, seen);
    return (
      <li key={x.id}>
        <button type="button" className={`b5-notif ${unread ? 'is-new' : ''}`} onClick={() => (store(markSeen(seen, x.id)), setOpen(false), onGo(x.go))}>
          <span className="b5-notif-dot" aria-hidden />
          <span className="b5-notif-txt">
            <b>{x.title}</b>
            {x.text && <span className="muted small">{x.text}</span>}
          </span>
          <span className="muted small b5-notif-when">{notifWhen(x.at, today)}</span>
          {unread && <span className="sr-only">nowe</span>}
        </button>
      </li>
    );
  };
  return (
    <>
      <button type="button" className="icon-btn b5-bell" aria-label={n ? `Powiadomienia: ${n} ${plural(n, 'nowe', 'nowe', 'nowych')}` : 'Powiadomienia'} onClick={() => setOpen(true)}>
        <BellIcon />
        {n > 0 && <span className="b5-bell-n">{n > 9 ? '9+' : n}</span>}
      </button>
      {open && (
        <Sheet label="Powiadomienia" onClose={() => setOpen(false)}>
          <div className="between sheet-top">
            <h2>Powiadomienia</h2>
            <button className="icon-btn" aria-label="Zamknij" onClick={() => setOpen(false)}>
              <Icon name="x" />
            </button>
          </div>
          <div className="between b5-notif-bar">
            <span className="muted small">{n ? `${n} ${plural(n, 'nowe', 'nowe', 'nowych')}` : 'Wszystko przeczytane'}</span>
            {n > 0 && (
              <button type="button" className="link small" onClick={() => store({ all: new Date().toISOString(), ids: [] })}>
                Oznacz przeczytane
              </button>
            )}
          </div>
          <div className="repeat-chips" role="group" aria-label="Filtr powiadomień">
            {FILTERS.map(([k, l]) => (
              <button key={k} type="button" className={`chip-btn ${filter === k ? 'active' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                {l}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="muted b5-notif-empty">Nic nowego. Tu trafi wiadomość od trenera, nowy plan i przypomnienie o wizycie.</p>
          ) : (
            <>
              {parts.today.length > 0 && <p className="eyebrow">Dziś</p>}
              <ul className="b5-notif-list">{parts.today.map(row)}</ul>
              {parts.earlier.length > 0 && <p className="eyebrow">Wcześniej</p>}
              <ul className="b5-notif-list">{parts.earlier.map(row)}</ul>
            </>
          )}
          <p className="muted small">Lista zbiera to, co jest w aplikacji, z ostatnich 3 tygodni. „Przeczytane” zapisuje się na tym telefonie.</p>
        </Sheet>
      )}
    </>
  );
}

const BellIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9Z" />
    <path d="M10 20a2 2 0 0 0 4 0" />
  </svg>
);

/* ---------- 61: pusty ekran planu ---------- */

export function NoPlanEmpty({ client, onOwn, onTrainer }: { client: Client; onOwn: () => void; onTrainer: () => void }) {
  const { profile } = useTrainerProfile();
  const coach = profile.name?.trim().split(' ')[0] || 'Trener';
  const done = client.intake?.completedAt ?? client.intake?.updatedAt;
  const at = done ? localDay(done) : undefined;
  return (
    <section className="acard b5-empty">
      <EmptyArt kind="plan" />
      <h3>Zacznij od planu</h3>
      <p className="muted">{coach} jeszcze go układa, zwykle trwa to 1 do 2 dni. Gdy będzie gotowy, pojawi się tutaj.</p>
      <button type="button" className="btn btn-primary btn-block" onClick={onOwn}>
        Zrób trening własny
      </button>
      <button type="button" className="btn btn-secondary btn-block" onClick={onTrainer}>
        Napisz do trenera
      </button>
      {at && <p className="muted small">Ankieta startowa wypełniona {fmtDay(at)}.</p>}
    </section>
  );
}

/* ---------- pomocnicze: podpowiedzi w wierszach, nawigacja z powiadomień, kropka nowego planu ---------- */

/** Zdarzenie okna: przejście do zakładki aplikacji podopiecznego (detail: 'trainer' | 'plan' | 'progress' | 'today'). */
export const ATH_GO = 'fitowa-ath-go';

export function habitsHint(client: Client, today: ISODate): string {
  const due = dueOn(client.habits, today);
  if (!due.length) return '';
  const done = doneOn(client.habitLog, today);
  return `${due.filter((h) => done.includes(h.id)).length} z ${due.length}`;
}

export function dayHint(client: Client, today: ISODate): string {
  const goals = simpleGoals(client);
  if (goals.length) {
    const s = foodScore(goals, extraOn(client.dayExtra, today));
    return `cele ${s.done} z ${s.total}`;
  }
  const steps = (client.dayLog ?? []).find((l) => l.date === today)?.steps;
  return steps != null ? `${nf.format(steps)} kroków` : 'uzupełnij';
}

/** Czarna kropka przy „Plan”: trener dał nowy plan, a podopieczny jeszcze nie otworzył zakładki (zapamiętane na telefonie). */
export function usePlanDot(clientId: string, onPlanTab: boolean): boolean {
  const { db } = useStore();
  const key = `fitowa-plan-seen:${clientId}`;
  const ids = db.plans.filter((p) => p.clientId === clientId).map((p) => p.id).sort().join(',');
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(key);
    } catch {
      return ids;
    }
  });
  useEffect(() => {
    // pierwsze uruchomienie na tym telefonie: to, co jest, uznajemy za znane; potem znika po wejściu w „Plan”
    if (seen == null || onPlanTab) {
      try {
        localStorage.setItem(key, ids);
      } catch {
        /* tylko w pamięci */
      }
      setSeen(ids);
    }
  }, [ids, onPlanTab, seen, key]);
  // trener zmienił plan i zostawił kartę „Co się zmieniło” (do „Jasne”)
  const ui = uiPref(db.clients.find((c) => c.id === clientId), 'planNotice');
  if (db.plans.some((p) => p.clientId === clientId && p.active && openNotice(p, ui))) return true;
  if (seen == null) return false;
  const known = new Set(seen.split(','));
  return ids.split(',').some((id) => id && !known.has(id));
}
