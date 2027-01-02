/**
 * Pierwszy ekran zakładki Postępy: „Mój postęp” (trzy pytania, trzy odpowiedzi), wynik postępu, raport od trenera,
 * informacja o zastoju (dopiero z rozwiązaniem) i wejścia do podekranów: rekordy, mapa siły, regularność, ciało,
 * porównanie, cele, droga, odznaki. Logika w src/lib (progressTrend, plateau, monthReport…); tu tylko widok.
 */
import { weightHidden } from '../../lib/athletePrefs';
import { NoWeightScreen } from './NoWeight';
import { takeIntent } from '../../lib/shortcuts';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Client } from '../../domain';
import { Icon } from '../../components/ui';
import { useBack } from '../../lib/backStack';
import { badges } from '../../lib/badges';
import { goalProgress } from '../../lib/goals';
import { latestReport, monthTitle, reportReadAt, reportReadText } from '../../lib/monthReport';
import { useStore } from '../../data/store';
import { shownDecisions, type PlateauDecision } from '../../lib/plateau';
import { kgPl, liftChange, liftDays, mainLifts, liftKey, signedPl, type RangeKey } from '../../lib/progressBase';
import { bestNext, progressScore, snapshot, threeAnswers, type NextKind } from '../../lib/progressTrend';
import { nearestRecord } from '../../lib/recordBoard';
import { attendance, weekRun } from '../../lib/regularity';
import { weekStreak } from '../../lib/weekStreak';
import { absentWeek } from '../../lib/absence';
import { addDays, localDay } from '../../lib/dates';
import { ArrowBadge, KV, Rich, RangePick, Spark, dLong } from './parts';
import { useProgress } from './useProgress';
import { ExerciseChartScreen, RecordsScreen, ScoreScreen, StrengthMapScreen } from './ScreensStrength';
import { BodyScreen, CompareScreen, GoalsScreen, JourneyScreen } from './ScreensBody';
import { BadgesScreen, RegularityScreen, ReportScreen } from './ScreensMore';

export type HubScreen = 'score' | 'records' | 'chart' | 'map' | 'regular' | 'body' | 'compare' | 'goals' | 'journey' | 'badges' | 'report';
export type HubGo = 'today' | 'history' | 'trainer';

const RANGES: RangeKey[] = ['4w', '8w', '3m', 'start'];
const READ_KEY = (id: string) => `fitowa-report-read:${id}`;

export function ProgressHub({ client, head, children, onMeasure, onGo }: { client: Client; /** Tytuł zakładki i przełącznik widoku. */ head: ReactNode; /** Dotychczasowe karty zakładki (pod spodem). */ children: ReactNode; onMeasure: () => void; onGo: (t: HubGo) => void }) {
  const p = useProgress(client);
  const { sendClientNote } = useStore();
  const { data, today } = p;
  const [range, setRange] = useState<RangeKey>('8w');
  const [screen, setScreenState] = useState<HubScreen | null>(() => (['records', 'goals', 'body'] as const).find((k) => takeIntent(k)) ?? null);
  const [chartEx, setChartEx] = useState<string | null>(null);
  const scrollY = useRef(0);
  const open = (s: HubScreen) => {
    scrollY.current = window.scrollY;
    setScreenState(s);
    window.scrollTo(0, 0);
  };
  const close = () => {
    setScreenState(null);
    const y = scrollY.current;
    requestAnimationFrame(() => window.scrollTo(0, y));
  };
  useBack(screen != null, close);

  const snap = useMemo(() => snapshot(data, today, range), [data, today, range]);
  const answers = useMemo(() => threeAnswers(snap), [snap]);
  const nextName = p.next?.workout.name;
  const next = useMemo(() => bestNext(snap, nextName), [snap, nextName]);
  const score = useMemo(() => progressScore(data, today), [data, today]);
  const bd = useMemo(() => badges(data.sessions, today, client.absences), [data.sessions, today, client.absences]);
  const near = useMemo(() => nearestRecord(data.sessions, today, p.next?.workout.exercises.map((e) => e.name)), [data.sessions, today, p.next]);
  const run = useMemo(() => weekRun(data.sessions, today, client.absences), [data.sessions, today, client.absences]);
  const report = latestReport(client.monthReports, today);
  const [readId, setReadId] = useState(() => {
    try {
      return localStorage.getItem(READ_KEY(client.id)) ?? '';
    } catch {
      return '';
    }
  });
  const markRead = (id: string) => {
    setReadId(id);
    try {
      localStorage.setItem(READ_KEY(client.id), id);
    } catch {
      // bez pamięci przeglądarki: zostaje do końca wizyty
    }
  };
  const decisions = shownDecisions(client.plateau, today);
  const goals = client.goals ?? [];
  const goalsOk = goals.filter((g) => ['onTrack', 'done'].includes(goalProgress(g, data, today).state)).length;

  const doNext = (k: NextKind) => {
    if (k === 'plan') onGo('history');
    else if (k === 'measure') onMeasure();
    else if (k === 'nutrition') onGo('today');
    else if (k === 'chat') onGo('trainer');
    else open('records');
  };
  const openChart = (name: string) => {
    setChartEx(name);
    open('chart');
  };

  if (screen) {
    const common = { client, onBack: close };
    return (
      <div className="mp mp-screen fade">
        {screen === 'score' && <ScoreScreen {...common} near={near} nextNames={p.next ? [p.next.workout.name] : []} onMeasure={onMeasure} />}
        {screen === 'records' && <RecordsScreen {...common} near={near} nextName={nextName} onChart={openChart} />}
        {screen === 'chart' && <ExerciseChartScreen {...common} name={chartEx} onName={setChartEx} />}
        {screen === 'map' && <StrengthMapScreen {...common} />}
        {screen === 'regular' && <RegularityScreen {...common} />}
        {screen === 'body' && (weightHidden(client) ? <NoWeightScreen {...common} onMeasure={onMeasure} /> : <BodyScreen {...common} onMeasure={onMeasure} />)}
        {screen === 'compare' && <CompareScreen {...common} />}
        {screen === 'goals' && <GoalsScreen {...common} />}
        {screen === 'journey' && <JourneyScreen {...common} />}
        {screen === 'badges' && <BadgesScreen {...common} />}
        {screen === 'report' && report && (
          <ReportScreen
            {...common}
            report={report}
            read={readId === report.id}
            onRead={() => {
              markRead(report.id);
              // potwierdzenie idzie do rozmowy z trenerem (raz na wersję raportu), więc trener widzi je także w chmurze
              if (!reportReadAt(client.inbox, report)) void sendClientNote(client.id, reportReadText(report.id));
              close();
            }}
            onReply={() => onGo('trainer')}
          />
        )}
      </div>
    );
  }

  const tiles: { key: HubScreen; title: string; sub: string }[] = [
    { key: 'records', title: 'Moje rekordy', sub: near ? `najbliżej: ${near.name}` : 'najcięższe serie i przyrost od startu' },
    { key: 'chart', title: 'Wykres ćwiczenia', sub: 'jedna linia, zakres jednym dotknięciem' },
    { key: 'map', title: 'Mapa siły', sub: 'co rośnie, co stoi' },
    { key: 'regular', title: 'Regularność', sub: run.current ? `seria ${run.current} tyg.` : 'kalendarz kwartału i roku' },
    { key: 'body', title: 'Ciało', sub: weightHidden(client) ? 'obwody, siła i samopoczucie, bez wagi' : 'pomiary na jednej osi czasu' },
    { key: 'compare', title: 'Porównanie', sub: 'Ty dziś i kilka miesięcy temu' },
    { key: 'goals', title: 'Moje cele', sub: goals.length ? `${goalsOk} z ${goals.length} zgodnie z planem` : 'cel z datą i prognozą' },
    { key: 'journey', title: 'Moja droga', sub: 'rok temu o tej porze i co dalej' },
    { key: 'badges', title: 'Odznaki', sub: `${bd.earned.length} z ${bd.total}` },
  ];

  return (
    <>
      {head}
      <div className="mp">
        <section aria-labelledby="mp-h">
          <h2 id="mp-h" className="mp-title">
            Mój postęp
          </h2>
          <RangePick keys={RANGES} value={range} onChange={setRange} />
          {report && (
            <button type="button" className="mp-card mp-report-link" onClick={() => open('report')}>
              <span className="mp-grow">
                <span className="mp-eyebrow">Raport od trenera{readId !== report.id && <i className="mp-new">nowy</i>}</span>
                <b>{monthTitle(report.id)}</b>
              </span>
              <Icon name="chevR" size={18} />
            </button>
          )}
          {answers.map((a) => (
            <article key={a.key} className="mp-card mp-q">
              <span className="mp-eyebrow">{a.question}</span>
              <div className="mp-q-row">
                <ArrowBadge arrow={a.arrow} tone={a.tone} />
                <strong className="mp-q-word">{a.word}</strong>
                <Spark pts={a.spark} tone={a.tone === 'muted' ? 'muted' : 'ink'} />
              </div>
              <p className="mp-q-text">
                <Rich text={a.text} />
              </p>
            </article>
          ))}
          <button type="button" className="mp-next" onClick={() => doNext(next.kind)}>
            <span className="mp-grow">
              <span className="mp-next-label">Najwięcej da teraz</span>
              <b>{next.text}</b>
            </span>
            <Icon name="chevR" size={18} />
          </button>
        </section>

        {decisions.map((d) => (
          <PlateauNote key={d.id} d={d} client={client} onChat={() => onGo('trainer')} />
        ))}

        {score.value != null && (
          <button type="button" className="mp-card mp-score-link" onClick={() => open('score')} aria-label={`Wynik postępu: ${score.value} na 100. ${score.label}`}>
            <span className="mp-score-num">{score.value}</span>
            <span className="mp-grow">
              <span className="mp-eyebrow">Wynik postępu</span>
              <b>{score.label}</b>
              <span className="mp-muted mp-small">z czego się bierze i co go podniesie</span>
            </span>
            <Icon name="chevR" size={18} />
          </button>
        )}

        <nav className="mp-tiles" aria-label="Więcej o postępach">
          {tiles.map((t) => (
            <button key={t.key} type="button" className="mp-tile" onClick={() => open(t.key)}>
              <b>{t.title}</b>
              <span>{t.sub}</span>
            </button>
          ))}
        </nav>
      </div>
      {children}
    </>
  );
}

/** Zastój w ćwiczeniu u podopiecznego: spokojnie i od razu z tym, co się zmienia (trener już zdecydował). */
function PlateauNote({ d, client, onChat }: { d: PlateauDecision; client: Client; onChat: () => void }) {
  const { data, today } = useProgress(client);
  const from = addDays(localDay(d.at), -7 * d.weeks);
  const others = useMemo(
    () =>
      mainLifts(data.sessions, today, 5)
        .filter((n) => liftKey(n) !== d.id)
        .map((n) => liftChange(liftDays(data.sessions, n), n, from, today))
        .filter((c) => c && c.kg > 0)
        .slice(0, 2),
    [data.sessions, today, d.id, from],
  );
  const att = useMemo(() => {
    const cells = weekStreak(data.plans, data.sessions, today, client.absences?.length ? absentWeek(client.absences) : undefined, 30, data.liveGoal ?? 0).cells;
    return attendance(cells, from, today);
  }, [data, today, from, client.absences]);
  return (
    <section className="mp-card mp-stall" aria-label={`${d.exName}: chwilowy postój`}>
      <div className="mp-stall-head">
        <span className="mp-eyebrow">{d.exName}</span>
        <span className="mp-pill">chwilowy postój</span>
      </div>
      <b className="mp-stall-title">
        Od {d.weeks} tygodni {kgPl(d.load)} kg × {d.reps}
      </b>
      <p className="mp-q-text">To normalne, zdarza się w każdym ćwiczeniu. Trener już to widzi i zmienił plan.</p>
      <div className="mp-note">
        <span className="mp-next-label">Co się zmienia</span>
        <b>{d.title}</b>
        {d.sub && <span className="mp-muted mp-small">{d.sub}</span>}
      </div>
      <p className="mp-sign">
        {d.by ? `${d.by} · ` : ''}zmiana z {dLong(localDay(d.at))}
      </p>
      {(others.length > 0 || att.pct != null) && (
        <>
          <span className="mp-eyebrow">W tym samym czasie</span>
          <div className="mp-kvs">
            {others.map((c) => (
              <KV key={c!.name} k={c!.name} v={`${signedPl(c!.kg, 2)} kg`} tone="ok" />
            ))}
            {att.pct != null && <KV k="Treningi" v={`${att.done} z ${att.planned}`} />}
          </div>
        </>
      )}
      <button type="button" className="btn btn-secondary btn-block" onClick={onChat}>
        Napisz do trenera
      </button>
    </section>
  );
}
