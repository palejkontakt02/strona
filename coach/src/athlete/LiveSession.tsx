import { useBack } from '../lib/backStack';
import { liveMarkActive } from '../lib/liveMark';
import type { Client as LiveClient } from '../domain';
import { useEffect, useRef, useState } from 'react';
import { Avatar, Icon } from '../components/ui';
import { clientById, dupText, extraPlanOf, extraState, plansOf, savedSameDay, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { dropUnsavedVideos } from '../data/videos';
import { fmtDay, nEx, nSets } from '../format';
import { todayISO } from '../lib/dates';
import { currentPlan, doneInPass, madeInPass, nextWorkout, planSequence } from '../lib/plan';
import { buildRun, buildRunExercise, emptyRun, sessionToRun, type Run } from '../lib/run';
import type { Db } from '../data/db';
import { loadRun, storeRun } from './AthleteApp';
import { Player } from './Player';
import { TermsOff } from '../components/Term';
import { runFromStart, type RunStart } from './start';
import { PreWorkoutCard } from './PreWorkoutCard';
import { PairBoard, type PairRest } from './PairBoard';
import { ModeTimer } from './ModeTimer';
import { sendLive } from './liveCmd';
import { pairProgress, sharedRestTargets } from '../lib/pairView';

/**
 * Ten sam trening co partner: jednostka z planu partnera przeliczona na historię tej osoby
 * (ciężary z jej e1RM / testów); bez planu — ćwiczenia i serie partnera, ciężar do wpisania.
 */
export function sameAsPartner(pr: Run, db: Db, clientId: string, date: string): Run {
  const sessions = sessionsOf(db, clientId);
  const tests = clientById(db, clientId)?.tests ?? [];
  const src = db.plans.find((p) => p.id === pr.planId);
  const wo = src && planSequence(src).find((x) => x.workout.id === pr.workoutId)?.workout;
  const videos = Object.fromEntries(db.library.map((e) => [e.name, e.video]));
  const ex = pr.ex.map((e) => {
    const pe = wo?.exercises.find((x) => x.name === e.name);
    if (pe) return { ...buildRunExercise(pe, sessions, videos[e.name], tests), label: e.label, linked: e.linked };
    return { ...e, sets: e.sets.map((x, i) => ({ ...x, done: false, edited: false, first: i === 0, video: undefined, load: e.cardio ? x.load : '', rpe: '', hr: '', prev: undefined, sug: '' })) };
  });
  // jednostka o tej samej nazwie w planie tej osoby (najpierw jej następna) — zalicza się u niej; inaczej bez planu
  const own = currentPlan(plansOf(db, clientId));
  const nm = (src && planSequence(src).find((x) => x.workout.id === pr.workoutId)?.workout.name) || pr.name;
  const same = (n: string) => n.trim().toLowerCase() === nm.trim().toLowerCase();
  const nx = own ? nextWorkout(own, sessions) : null;
  const done = own ? doneInPass(own, sessions) : new Set<string>();
  const hit = own && (nx && same(nx.workout.name) ? nx : planSequence(own).find((x) => same(x.workout.name) && !done.has(x.workout.id)));
  if (own && hit) return { ...emptyRun(pr.name, date), ex, planId: own.id, workoutId: hit.workout.id, planName: own.name, weekName: hit.week.name };
  return { ...emptyRun(pr.name, date), ex };
}

/**
 * Trener prowadzi trening 1:1 na żywo: wybór jednostki z planu (albo pusty trening),
 * zapis seria po serii, rozliczenie przy zakończeniu. Postęp zostaje w pamięci urządzenia,
 * więc można wrócić do panelu i kontynuować.
 */
export function LiveSession({
  clientId,
  appointmentId,
  editSessionId,
  start: initial,
  onExit,
  pairWith,
  hidden,
  onDone,
  onChange,
  onRest,
}: {
  clientId: string;
  appointmentId?: string;
  editSessionId?: string;
  start?: RunStart;
  onExit: () => void;
  /** Trening w parze / grupie: pozostałe osoby (pasek z przełączaniem rysuje PairLive). */
  pairWith?: string[];
  /** W parze: ta osoba nie jest teraz na ekranie (stan i przerwa trwają dalej). */
  hidden?: boolean;
  /** W parze: trening tej osoby zapisany / anulowany — przejdź do kolejnej zamiast wychodzić. */
  onDone?: () => void;
  /** W parze: zmiana postępu (do paska z osobami). */
  onChange?: () => void;
  /** W parze: przerwa tej osoby (null = bez przerwy). */
  onRest?: (rest: PairRest) => void;
}) {
  const { db, toast, ask } = useStore();
  const client = clientById(db, clientId);
  // Poprawki zapisanego treningu trzymamy tylko w pamięci — nie nadpisują treningu w toku.
  const editing = !!editSessionId;
  const [run, setRunState] = useState<Run | null>(() => {
    const s = editSessionId ? db.sessions.find((x) => x.id === editSessionId) : undefined;
    if (s) return sessionToRun(s);
    const stored = loadRun(clientId, 'live');
    return stored && !stored.editSessionId ? stored : null;
  });
  // Trening uruchomiony z wizyty pamięta ją, także po wyjściu do panelu i powrocie przez pasek.
  const pair = !!pairWith?.length;
  const setRun = (r: Run | null) =>
    setRunState(r && !r.editSessionId ? { ...r, appointmentId: r.appointmentId ?? appointmentId, pairWith: pair ? pairWith : r.pairWith } : r);
  const finish = onDone ?? onExit;
  const [planId, setPlanId] = useState<string | null>(null);
  // karta „Przed treningiem”: raz na trening, przed pierwszą serią (zapamiętane na tym urządzeniu)
  const briefKey = `fitowa-brief:${clientId}`;
  const [briefed, setBriefed] = useState<number | null>(() => {
    try {
      return Number(localStorage.getItem(briefKey)) || null;
    } catch {
      return null;
    }
  });
  const markBriefed = (startedAt: number) => {
    setBriefed(startedAt);
    try {
      localStorage.setItem(briefKey, String(startedAt));
    } catch {
      /* bez zapamiętania */
    }
  };

  useEffect(() => {
    if (!editing) storeRun(clientId, run?.editSessionId ? null : run, 'live');
    onChange?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, run, editing]);
  // Start od razu z wybranego treningu (lista treningów, historia); trening w toku zastępujemy tylko po potwierdzeniu.
  const started = useRef(false);
  useEffect(() => {
    if (!initial || editing || started.current) return;
    started.current = true;
    const r = runFromStart(db, clientId, initial, todayISO());
    if (typeof r === 'string') return void toast(r);
    void (async () => {
      const dup = savedSameDay(db, clientId, r.planId, r.workoutId, todayISO());
      if (dup && !(await ask(dupText(dup), { confirm: 'Zapisz drugi raz', danger: false }))) return;
      if (run && run.ex.some((e) => e.sets.some((x) => x.done)) && !(await ask('Masz rozpoczęty trening z tym podopiecznym. Porzucić go i zacząć wybrany?', { confirm: 'Tak' }))) return;
      if (!run && liveMarkActive(client?.athleteLive) && !(await ask(athleteLiveAsk(client!), { confirm: 'Prowadź mimo to' }))) return;
      // ten sam trening podopieczny już zaczął sam — przejmujemy jego serie
      const own = loadRun(clientId);
      if (own && !own.editSessionId && own.workoutId && own.workoutId === r.workoutId && own.ex.some((e) => e.sets.some((x) => x.done))) {
        if (await ask(`${client?.name.split(' ')[0] ?? 'Podopieczny'} zaczął już ten trening (${nSets(own.ex.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0))}). Przejąć i kontynuować od tego miejsca?`, { confirm: 'Przejmij' })) {
          storeRun(clientId, null);
          setRun(own);
          window.scrollTo(0, 0);
          return;
        }
      }
      setRun(r);
      window.scrollTo(0, 0);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // „Prowadź”: gdy jedyną sensowną opcją jest następna jednostka planu — start od razu (inny trening: „‹ Zmień trening”).
  // Ekran wyboru zostaje przy treningu w parze, bez planu, z treningiem podopiecznego do przejęcia i z treningiem zadanym na dziś.
  const autoRun = useRef<Run | null>(null);
  useEffect(() => {
    if (pair || editing || initial || run || !client) return;
    const own = loadRun(clientId);
    if (own && !own.editSessionId) return;
    if (liveMarkActive(client.athleteLive)) return; // podopieczny trenuje u siebie — ekran wyboru z ostrzeżeniem
    const pl = currentPlan(plansOf(db, clientId));
    if (!pl) return;
    const ss = sessionsOf(db, clientId);
    const n = nextWorkout(pl, ss);
    if (!n || !n.workout.exercises.some((e) => e.name)) return;
    const today = todayISO();
    const ex = extraPlanOf(db, clientId);
    if (ex?.weeks.some((w) => w.workouts.some((k) => k.date === today && k.exercises.some((e) => e.name) && extraState(k, ex.id, ss, today).state !== 'done'))) return;
    const videos = Object.fromEntries(db.library.map((e) => [e.name, e.video]));
    const r = { ...buildRun(pl, n.week.name, n.workout, ss, videos, today, Date.now(), client.tests), appointmentId };
    autoRun.current = r;
    setRun(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    document.body.classList.add('athlete-mode');
    return () => document.body.classList.remove('athlete-mode');
  }, []);

  // wyjście do panelu (przycisk i systemowy „Wstecz”): trening zostaje „w toku”, przy poprawkach pytamy
  const leaveRef = useRef(async () => {});
  leaveRef.current = async () => {
    if (editing && run && !(await ask('Wyjść bez zapisywania poprawek? Zapisany trening zostanie bez zmian.', { confirm: 'Wyjdź' }))) return;
    // trening uruchomiony sam i nieruszony — nie zostawiamy go na pasku „W toku”
    if (run && autoRun.current && run.ex === autoRun.current.ex && !run.ex.some((e) => e.sets.some((x) => x.done))) storeRun(clientId, null, 'live');
    onExit();
  };
  useBack(!pair, () => {
    void leaveRef.current();
    return false;
  });
  if (!client) return null;
  const plans = plansOf(db, clientId);
  const plan = plans.find((p) => p.id === planId) ?? currentPlan(plans);
  const sessions = sessionsOf(db, clientId);
  const nx = nextWorkout(plan, sessions);
  const extra = extraPlanOf(db, clientId);
  const extraWorkouts = extra?.weeks.flatMap((w) => w.workouts).filter((k) => k.exercises.some((e) => e.name)) ?? [];
  const startExtra = (workoutId: string) => {
    const r = runFromStart(db, clientId, { planId: extra?.id, workoutId }, todayISO());
    if (typeof r === 'string') return toast(r);
    setRun(r);
    window.scrollTo(0, 0);
  };
  const done: Record<string, string> = {};
  for (const s of sessions) if (plan && s.planId === plan.id && s.workoutId && !done[s.workoutId]) done[s.workoutId] = s.date; // sesje od najnowszej
  const inPass = madeInPass(plan ?? null, sessions);

  const start = async (workoutId: string | null) => {
    if (!workoutId || !plan) {
      setRun(emptyRun('Trening', todayISO()));
      return;
    }
    const dup = savedSameDay(db, clientId, plan.id, workoutId, todayISO());
    if (dup && !(await ask(dupText(dup), { confirm: 'Zapisz drugi raz', danger: false }))) return;
    const step = planSequence(plan).find((x) => x.workout.id === workoutId);
    if (!step) return toast('Nie znaleziono treningu w planie.');
    const videos = Object.fromEntries(db.library.map((e) => [e.name, e.video]));
    setRun(buildRun(plan, step.week.name, step.workout, sessions, videos, todayISO(), Date.now(), client.tests));
    window.scrollTo(0, 0);
  };

  return (
    <div className="ath" style={hidden ? { display: 'none' } : undefined}>
      {!pair && !run && <div className="ath-preview live-bar">
        <span className="row-inline">
          <Avatar name={client.name} size={24} /> Trening na żywo · {client.name}
        </span>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => void leaveRef.current()}
        >
          <Icon name="chevL" size={16} /> Wróć do panelu <span className="muted small live-back-note">(trening trwa)</span>
        </button>
      </div>}
      {pair && <p className="pair-who">Prowadzisz: <b>{client.name}</b></p>}
      {run && !pair && !editing && run.ex.length > 0 && briefed !== run.startedAt && !run.ex.some((e) => e.sets.some((x) => x.done)) ? (
        <PreWorkoutCard client={client} run={run} onStart={() => (markBriefed(run.startedAt), window.scrollTo(0, 0))} onBack={() => void leaveRef.current()} />
      ) : run ? (
        <TermsOff.Provider value>
        <Player
          mode="trainer"
          onBack={pair ? undefined : () => void leaveRef.current()}
          onRest={onRest}
          client={client}
          run={run}
          setRun={setRun}
          homeLabel={run.editSessionId ? 'Anuluj poprawki' : 'Zmień trening'}
          appointmentId={run.appointmentId ?? appointmentId}
          onHome={async () => {
            if (run.editSessionId) {
              if (await ask('Porzucić poprawki? Zapisany trening zostanie bez zmian.', { confirm: 'Porzuć' })) {
                setRun(null);
                onExit();
              }
              return;
            }
            const started = run.ex.some((e) => e.sets.some((s) => s.done));
            if (!started || (await ask('Porzucić ten trening i wybrać inny? Zaliczone serie nie zostaną zapisane.', { confirm: 'Porzuć' }))) {
              dropUnsavedVideos(run.ex.flatMap((e) => e.sets.map((x) => x.video)), db.sessions);
              setRun(null);
            }
          }}
          onCancel={() => {
            if (!editing) {
              dropUnsavedVideos(run.ex.flatMap((e) => e.sets.map((x) => x.video)), db.sessions);
              storeRun(clientId, null, 'live');
            }
            setRun(null);
            toast(editing ? 'Poprawki anulowane.' : pair ? `Trening anulowany (${client.name.split(' ')[0]}).` : 'Trening anulowany.');
            finish();
          }}
          onSaved={() => {
            if (!editing) storeRun(clientId, null, 'live');
            setRun(null);
            finish();
          }}
        />
        </TermsOff.Provider>
      ) : (
        <div className="fade">
          <header className="ath-hello">
            <h1>Który trening?</h1>
            <p className="muted">
              {plan ? plan.name : 'Brak planu'}
              {nx && ` · następny: ${nx.workout.name}`}
            </p>
          </header>
          {(() => {
            // podopieczny zaczął trening sam (ten sam telefon/podgląd) — przejęcie zamiast drugiego zapisu
            const own = loadRun(clientId);
            if (!own || own.editSessionId) return null;
            const d = own.ex.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
            const t = own.ex.reduce((a, e) => a + e.sets.length, 0);
            return (
              <section className="acard acard-warn">
                <span className="eyebrow">{client.name.split(' ')[0]} ma rozpoczęty trening</span>
                <h2>{own.name}</h2>
                <p className="muted small">
                  {d} z {t} serii · rozpoczęty {fmtDay(own.date)}. Przejmij go, żeby nie powstały dwa zapisy.
                </p>
                <button
                  className="btn btn-primary btn-lg"
                  onClick={() => {
                    storeRun(clientId, null);
                    setRun({ ...own, appointmentId: own.appointmentId ?? appointmentId });
                    window.scrollTo(0, 0);
                  }}
                >
                  Przejmij i prowadź
                </button>
              </section>
            );
          })()}
          {!pair && liveMarkActive(client.athleteLive) && (
            <section className="acard acard-warn athlete-live-warn" role="status">
              <span className="eyebrow">{client.name.split(' ')[0]} trenuje teraz u siebie</span>
              <h2>{client.athleteLive.name}</h2>
              <p className="muted small">
                Rozpoczęty na telefonie podopiecznego o {new Date(client.athleteLive.at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}. Jeśli poprowadzisz trening tutaj, powstaną dwa zapisy. Poproś, żeby zakończył albo anulował go u siebie.
              </p>
            </section>
          )}
          {pair &&
            pairWith!.map((pid) => {
              // ten sam trening co partner: ćwiczenia partnera, ciężary z historii tej osoby
              const pr = loadRun(pid, 'live');
              const pc = clientById(db, pid);
              if (!pr || !pr.ex.length || !pc) return null;
              return (
                <section key={pid} className="acard">
                  <span className="eyebrow">W parze: {pc.name.split(' ')[0]}</span>
                  <h3>Ten sam trening: {pr.name}</h3>
                  <p className="muted small">{nEx(pr.ex.length)}, ciężary z własnej historii ({client.name.split(' ')[0]}).</p>
                  <button
                    className="btn btn-secondary btn-lg"
                    onClick={() => {
                      setRun(sameAsPartner(pr, db, clientId, todayISO()));
                      window.scrollTo(0, 0);
                    }}
                  >
                    <Icon name="play" /> Start: ten sam co {pc.name.split(' ')[0]}
                  </button>
                </section>
              );
            })}
          {nx && (
            <section className="acard acard-hero">
              <span className="eyebrow">Następny z planu</span>
              <h2>{nx.workout.name}</h2>
              <p className="muted small">
                {nx.week.name} · {nEx(nx.workout.exercises.length)}
              </p>
              <button className="btn btn-primary btn-lg" onClick={() => start(nx.workout.id)}>
                <Icon name="play" /> Start
              </button>
            </section>
          )}
          <button className="btn btn-secondary btn-block live-empty" onClick={() => start(null)}>
            + Pusty trening (dodam ćwiczenia w trakcie)
          </button>
          {plan && (
            <section className="acard">
              <div className="between">
                <h3>Inna jednostka</h3>
                {plans.length > 1 && (
                  <select className="input input-sm ath-sel" value={plan.id} onChange={(e) => setPlanId(e.target.value)} aria-label="Wybierz plan">
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.active ? ' (aktywny)' : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {plan.weeks.map((w) => (
                <div key={w.id}>
                  <div className="wk-label">{w.name}</div>
                  {w.workouts.map((k) => (
                    <button key={k.id} className={`wo-item ${nx?.workout.id === k.id ? 'next' : ''} ${inPass.has(k.id) && nx?.workout.id !== k.id ? 'done' : ''}`} disabled={!k.exercises.length} onClick={async () => {
                      // spoza kolejki — plan pójdzie dalej od wybranego (pominie jednostki pomiędzy); pytamy jak u podopiecznego
                      if (nx && plan.active && k.id !== nx.workout.id && !savedSameDay(db, clientId, plan.id, k.id, todayISO()) && !(await ask(`To nie jest następny trening z planu (następny: ${nx.workout.name}, ${nx.week.name}). ${inPass.has(k.id) ? 'Ten trening jest już zrobiony w tym przejściu planu. Powtórka nie przesunie planu' : 'Po zapisie plan pójdzie dalej od wybranego'}. Zacząć mimo to?`, { confirm: 'Zacznij ten', danger: false }))) return;
                      start(k.id);
                    }}>
                      <span className="wo-st">{nx?.workout.id === k.id ? <Icon name="play" size={14} /> : inPass.has(k.id) ? <Icon name="check" size={16} /> : ''}</span>
                      <span className="wo-tx">
                        <b>{k.name}</b>
                        <span className="muted small">
                          {nEx(k.exercises.length)}{done[k.id] ? ` · ostatnio ${fmtDay(done[k.id])}` : ''}
                        </span>
                      </span>
                      <span className="wo-go">Start</span>
                    </button>
                  ))}
                </div>
              ))}
            </section>
          )}
          {extraWorkouts.length > 0 && (
            <section className="acard">
              <h3>Dodatkowe treningi</h3>
              {extraWorkouts.map((k) => {
                const last = sessions.find((x) => (x.planId === extra?.id && x.workoutId === k.id) || (x.extraOf?.planId === extra?.id && x.extraOf?.workoutId === k.id))?.date;
                return (
                  <button key={k.id} className="wo-item" onClick={() => startExtra(k.id)}>
                    <span className="wo-st">{last ? <Icon name="check" size={16} /> : ''}</span>
                    <span className="wo-tx">
                      <b>{k.name}</b>
                      <span className="muted small">
                        {nEx(k.exercises.length)}{last ? ` · ostatnio ${fmtDay(last)}` : ''}
                      </span>
                    </span>
                    <span className="wo-go">Start</span>
                  </button>
                );
              })}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Trening w parze / małej grupie: każda osoba ma swój trening, ciężary, przerwę i rozliczenie;
 * trener przełącza się między nimi jednym dotknięciem (trening drugiej osoby trwa dalej).
 */
export function PairLive({ people: initial, onExit }: { people: { clientId: string; appointmentId?: string }[]; onExit: () => void }) {
  const { db, ask, toast } = useStore();
  const [people, setPeople] = useState(initial);
  // 'board' = widok pary: wszyscy na jednym ekranie; id = pełny widok jednej osoby
  const [active, setActive] = useState<string>(initial[0]?.clientId);
  const [timer, setTimer] = useState(false);
  const [restMode, setRestModeState] = useState<'shared' | 'own'>(() => {
    try {
      return localStorage.getItem('fitowa-pair-rest') === 'shared' ? 'shared' : 'own';
    } catch {
      return 'own';
    }
  });
  const setRestMode = (m: 'shared' | 'own') => {
    setRestModeState(m);
    try {
      localStorage.setItem('fitowa-pair-rest', m);
    } catch {
      /* bez zapamiętania */
    }
  };
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(min-width: 900px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const [done, setDone] = useState<string[]>([]);
  const [, setTick] = useState(0);
  const [adding, setAdding] = useState(false);
  useBack(true, onExit);
  // przerwy osób — odliczanie na zakładce osoby, której nie widać, i w widoku pary
  const [rests, setRests] = useState<Record<string, PairRest>>({});
  const restCb = useRef<Record<string, (rest: PairRest) => void>>({});
  const live = useRef({ restMode, rests, left: [] as string[] });
  const onRestOf = (id: string) =>
    (restCb.current[id] ??= (rest) => {
      setRests((r) => (r[id]?.end === rest?.end && r[id]?.total === rest?.total ? r : { ...r, [id]: rest }));
      // przerwa wspólna: zaliczona seria jednej osoby uruchamia ten sam licznik u pozostałych
      const cur = live.current;
      if (rest && cur.restMode === 'shared') {
        const ends = Object.fromEntries(Object.entries(cur.rests).map(([k, v]) => [k, v?.end ?? null]));
        for (const other of sharedRestTargets(ends, cur.left, id, rest.end)) if (loadRun(other, 'live')?.ex.length) sendLive(other, { cmd: 'rest', rest });
      }
    });
  const anyRest = Object.values(rests).some((e) => e != null);
  useEffect(() => {
    if (!anyRest) return;
    const t = window.setInterval(() => setTick((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, [anyRest]);
  const ids = people.map((x) => x.clientId);
  const left = ids.filter((id) => !done.includes(id));
  live.current = { restMode, rests, left };
  const board = active === 'board' && left.length >= 2;
  // osoba na ekranie w pełnym widoku (po zapisie ostatniej osoby z pary zostaje ta, która jeszcze ćwiczy)
  const shown = board ? '' : left.includes(active) ? active : left[0];
  // wszyscy mają już wybrany trening: raz przechodzimy do widoku pary (potem trener przełącza sam)
  const autoBoard = useRef(false);
  const allPicked = left.length >= 2 && left.every((id) => (loadRun(id, 'live')?.ex.length ?? 0) > 0);
  useEffect(() => {
    if (autoBoard.current || !allPicked) return;
    autoBoard.current = true;
    setActive('board');
    window.scrollTo(0, 0);
  }, [allPicked]);
  const progress = (id: string) => {
    const r = loadRun(id, 'live');
    if (!r) return null;
    // serie robocze, tak samo jak w odtwarzaczu i na pasku „W toku”; `any` liczy też rozgrzewkę (pytanie przy wyjściu)
    const w = pairProgress(r);
    return { d: w.done, t: w.total, any: r.ex.some((e) => e.sets.some((x) => x.done)) };
  };
  const finished = (id: string) => {
    const rest = left.filter((x) => x !== id);
    setDone((d) => [...d, id]);
    if (!rest.length) return onExit();
    setActive(rest[0]);
    window.scrollTo(0, 0);
    toast(`Teraz: ${clientById(db, rest[0])?.name ?? ''}`);
  };
  return (
    <div className="pair-live">
      <div className={`ath-preview live-bar pair-bar ${board && wide ? 'pair-bar-wide' : ''}`}>
        <div className="pair-tabs" role="tablist" aria-label="Osoby w treningu">
          {left.length >= 2 && (
            <button role="tab" aria-selected={board} className={`pair-tab pair-tab-all ${board ? 'active' : ''}`} onClick={() => (setActive('board'), window.scrollTo(0, 0))}>
              <Icon name="users" size={16} />
              <span className="pair-name">Razem</span>
            </button>
          )}
          {people.map(({ clientId: id }) => {
            const c = clientById(db, id);
            const p = progress(id);
            const isDone = done.includes(id);
            return (
              <button key={id} role="tab" aria-selected={shown === id} className={`pair-tab ${shown === id ? 'active' : ''} ${isDone ? 'done' : ''}`} onClick={() => (setActive(id), window.scrollTo(0, 0))} disabled={isDone}>
                <Avatar name={c?.name ?? '?'} size={22} />
                <span className="pair-name">{c?.name.split(' ')[0] ?? '—'}</span>
                <span className="pair-prog">{isDone ? <><Icon name="check" size={12} /> zapisany</> : p ? `${p.d}/${p.t}` : 'wybór'}</span>
                {(() => {
                  // przerwa osoby niewidocznej na ekranie: odliczanie, potem „gotowy”
                  const end = rests[id]?.end;
                  if (end == null || shown === id || isDone || board) return null;
                  const sec = Math.round((end - Date.now()) / 1000);
                  return sec > 0 ? <span className="pair-rest"><Icon name="timer" size={14} /> {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</span> : <span className="pair-rest ready">gotowy</span>;
                })()}
              </button>
            );
          })}
          {people.length < 4 && !adding && (
            <button className="pair-tab pair-add" onClick={() => setAdding(true)} aria-label="Dodaj osobę do treningu">
              +
            </button>
          )}
          {adding && (
            <select
              className="input input-sm"
              value=""
              aria-label="Dodaj osobę do treningu"
              onChange={(e) => {
                const id = e.target.value;
                if (id && !ids.includes(id)) {
                  setPeople([...people, { clientId: id }]);
                  setActive(id);
                }
                setAdding(false);
              }}
              onBlur={() => setAdding(false)}
            >
              <option value="">Dodaj osobę…</option>
              {db.clients
                .filter((c) => c.status === 'aktywny' && !ids.includes(c.id))
                .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          )}
        </div>
        <button
          className="btn btn-ghost btn-sm"
          onClick={async () => {
            if (left.length && left.some((id) => progress(id)?.any) && !(await ask('Wyjść do panelu? Treningi w toku zostaną na pasku „W toku”.', { confirm: 'Wyjdź', danger: false }))) return;
            onExit();
          }}
        >
          <Icon name="chevL" size={16} /> Wróć do panelu <span className="muted small live-back-note">(trening trwa)</span>
        </button>
      </div>
      {board && (
        <PairBoard
          ids={left}
          runs={Object.fromEntries(left.map((id) => [id, loadRun(id, 'live')]))}
          rests={rests}
          restMode={restMode}
          onRestMode={setRestMode}
          wide={wide}
          onOpen={(id) => (setActive(id), window.scrollTo(0, 0))}
          onTimer={() => setTimer(true)}
        />
      )}
      {timer && <ModeTimer onClose={() => setTimer(false)} />}
      {people.map(({ clientId: id, appointmentId }) =>
        done.includes(id) ? null : (
          <LiveSession
            key={id}
            clientId={id}
            appointmentId={appointmentId}
            pairWith={ids.filter((x) => x !== id)}
            hidden={shown !== id}
            onExit={onExit}
            onDone={() => finished(id)}
            onChange={() => setTick((t) => t + 1)}
            onRest={onRestOf(id)}
          />
        ),
      )}
    </div>
  );
}

function athleteLiveAsk(c: LiveClient): string {
  const at = c.athleteLive ? new Date(c.athleteLive.at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : '';
  return `${c.name.split(' ')[0]} zaczął(a) trening „${c.athleteLive?.name ?? ''}” u siebie o ${at}. Jeśli poprowadzisz go tutaj, powstaną dwa zapisy. Najlepiej poproś, żeby zakończył(a) albo anulował(a) go na swoim telefonie.`;
}
