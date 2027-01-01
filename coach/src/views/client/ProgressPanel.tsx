/**
 * Postęp podopiecznego u trenera (karta podopiecznego → Monitoring): wynik postępu z trzema odpowiedziami (142),
 * cele z datą i oceną realności (52), wykrywanie zastoju z trzema wyjściami wpisywanymi do planu (147),
 * miesięczny raport (149) i wykres bólu jednego miejsca (74). Logika w src/lib, tu widok i zapis.
 */
import { TagPath } from '../../athlete/DayTags';
import { useDayTags } from '../../data/dayTags';
import { marksFor, markText } from '../../lib/dayTags';
import { useMemo, useState } from 'react';
import type { Client } from '../../domain';
import { Card, Modal } from '../../components/ui';
import { put, type Change } from '../../data/db';
import { savePlan } from '../../data/ops';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import { plural, uid } from '../../format';
import { addDays, localDay } from '../../lib/dates';
import { GIRTHS, GOAL_KINDS, GOAL_STATE_LABEL, goalCurrent, goalFeasibility, goalProgress, goalTitle, goalUnit, goalValue, type DatedGoal, type GirthField, type GoalKind } from '../../lib/goals';
import { buildReport, MAX_PICKS, monthTitle, monthWeights, nextMonthPlan, reportCandidates, reportMonth, reportReadAt, suggestNote, withReport, type ReportPlanRow } from '../../lib/monthReport';
import { painFrom, painSeries, painSites } from '../../lib/painSite';
import { applyFix, decisionOf, FIX_WEEKS, openPlateaus, plateauFixes, plateaus, schemeOf, withDecision, type FixKind, type Plateau } from '../../lib/plateau';
import { nextWorkout } from '../../lib/plan';
import { recordVersion } from '../../lib/planHistory';
import { kgPl, liftKey, liftList, mainLifts, type RangeKey } from '../../lib/progressBase';
import { MUSCLE_LABEL, musclesOf } from '../../lib/progressMuscles';
import { progressScore, snapshot, threeAnswers } from '../../lib/progressTrend';
import { ArrowBadge, Bar, dLong, dShort, Rich, RangePick, Ring } from '../../athlete/progress/parts';
import { monthNameAcc, ReportPage } from '../../athlete/progress/ScreensMore';
import { TrendChart } from '../../athlete/progress/TrendChart';
import { useProgress } from '../../athlete/progress/useProgress';
import '../../styles/postep-trener.css';

const RANGES: RangeKey[] = ['4w', '8w', '3m', 'start'];
const TRAINER_Q = { strength: 'Siła rośnie?', body: 'Ciało się zmienia?', regular: 'Trenuje regularnie?' } as const;
const first = (name?: string) => (name ?? '').trim().split(/\s+/)[0] || undefined;

export function TrainerProgress({ client }: { client: Client }) {
  const { data, today } = useProgress(client);
  const { apply, ask } = useStore();
  const [range, setRange] = useState<RangeKey>('8w');
  const [goalEdit, setGoalEdit] = useState<DatedGoal | 'new' | null>(null);
  const [report, setReport] = useState(false);
  const snap = useMemo(() => snapshot(data, today, range), [data, today, range]);
  const answers = useMemo(() => threeAnswers(snap), [snap]);
  const score = useMemo(() => progressScore(data, today), [data, today]);
  const goals = client.goals ?? [];
  const stalls = useMemo(() => openPlateaus(plateaus(data.sessions, today), client.plateau, today), [data.sessions, client.plateau, today]);
  const month = reportMonth(today);
  const sent = client.monthReports?.find((r) => r.id === month);
  // podopieczny potwierdził przeczytanie (wiadomość zwrotna w rozmowie)
  const readAt = sent ? reportReadAt(client.inbox, sent) : null;
  const removeGoal = async (g: DatedGoal) => {
    if (!(await ask(`Usunąć cel „${goalTitle(g)}”?`, { confirm: 'Usuń' }))) return;
    void apply([put('clients', { ...client, goals: goals.filter((x) => x.id !== g.id) })], 'Cel usunięty.');
  };

  return (
    <div className="mp tp">
      <Card
        title="Postęp"
        action={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReport(true)}>
            {sent ? `Raport za ${monthNameAcc(month)}: ${readAt ? `przeczytany ${dShort(localDay(readAt))}` : 'wysłany'}` : `Raport za ${monthNameAcc(month)}`}
          </button>
        }
      >
        <div className="tp-top">
          {score.value != null && (
            <div className="tp-score">
              <Ring value={score.value} size={92} />
              <div className="mp-grow">
                <b className="mp-score-label">{score.label}</b>
                {score.parts.map((p) => (
                  <span key={p.key} className="mp-small mp-muted">
                    {p.label} {p.points} / {p.max}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="tp-answers">
            <RangePick keys={RANGES} value={range} onChange={setRange} />
            {answers.map((a) => (
              <div key={a.key} className="tp-answer">
                <ArrowBadge arrow={a.arrow} tone={a.tone} />
                <span className="mp-grow">
                  <b>
                    {TRAINER_Q[a.key]} {a.word}
                  </b>
                  {/* u trenera samo stwierdzenie, bez rady pisanej do podopiecznego */}
                  <span className="mp-small mp-muted">
                    <Rich text={a.text.split(/(?<=\.)\s/)[0]} />
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
        {score.value == null && <p className="muted small">Wynik postępu pojawi się po kilku treningach z ciężarami albo po dwóch pomiarach.</p>}
      </Card>

      <Card
        title="Cele z datą"
        action={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setGoalEdit('new')}>
            Nowy cel
          </button>
        }
      >
        {goals.length ? (
          <ul className="tp-goals">
            {goals.map((g) => {
              const p = goalProgress(g, data, today);
              return (
                <li key={g.id}>
                  <div className="mp-stall-head">
                    <b>{goalTitle(g)}</b>
                    <span className={`mp-pill mp-pill-${p.state === 'onTrack' || p.state === 'done' ? 'ok' : p.state === 'late' ? 'warn' : 'plain'}`}>{GOAL_STATE_LABEL[p.state].replace('zdążysz', 'zdąży')}</span>
                  </div>
                  <Bar frac={p.frac} label={goalTitle(g)} />
                  <div className="tp-goal-foot">
                    <span className="mp-small mp-muted">
                      start {goalValue(g, g.start)} · dziś {goalValue(g, p.current)} · cel {goalValue(g, g.target)}
                      {p.forecast ? ` · prognoza ${dLong(p.forecast)}` : ''}
                      {g.hideForecast ? ' · prognoza ukryta przed podopiecznym' : ''}
                    </span>
                    <span className="tp-goal-btns">
                      <button type="button" className="link" onClick={() => setGoalEdit(g)}>
                        Zmień
                      </button>
                      <button type="button" className="link" onClick={() => void removeGoal(g)}>
                        Usuń
                      </button>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted small">Cel z liczbą i terminem daje podopiecznemu pasek postępu i prognozę, czy zdąży. {client.goal ? `Cel opisany słowami: ${client.goal}.` : ''}</p>
        )}
      </Card>

      {stalls.map((p) => (
        <PlateauCard key={p.name} p={p} client={client} />
      ))}
      <PainSiteCard client={client} />

      {goalEdit && <GoalModal client={client} goal={goalEdit === 'new' ? null : goalEdit} onClose={() => setGoalEdit(null)} />}
      {report && <ReportModal client={client} month={month} onClose={() => setReport(false)} />}
    </div>
  );
}

/* ---------- 147: zastój ---------- */

function PlateauCard({ p, client }: { p: Plateau; client: Client }) {
  const { db, apply, toast } = useStore();
  const { data, plan } = useProgress(client);
  const { profile } = useTrainerProfile();
  // 195: znaczniki dnia udostępnione przez podopiecznego
  const tags = useDayTags(client.id, true);
  const flags = marksFor(p.chart.map((d) => d.date), tags);
  const alts = useMemo(() => {
    const main = musclesOf(p.name).primary;
    if (!main.length) return [];
    return db.library
      .map((e) => e.name)
      .filter((n) => liftKey(n) !== liftKey(p.name) && musclesOf(n).primary.some((m) => main.includes(m)))
      .slice(0, 12);
  }, [db.library, p.name]);
  const [swapTo, setSwapTo] = useState(alts[0] ?? '');
  const fixes = useMemo(() => plateauFixes(p, schemeOf(plan, p.name), swapTo ? [swapTo] : alts), [p, plan, swapTo, alts]);
  const [kind, setKind] = useState<FixKind>(() => fixes.find((f) => f.recommended)?.kind ?? 'reps');
  const fix = fixes.find((f) => f.kind === kind)!;
  const nx = plan ? nextWorkout(plan, data.sessions) : null;
  const fromWeek = plan && nx ? plan.weeks.indexOf(nx.week) : -1;
  const inPlan = !!plan && fromWeek >= 0 && plan.weeks.slice(fromWeek, fromWeek + FIX_WEEKS).some((w) => w.workouts.some((k) => k.exercises.some((e) => liftKey(e.name) === liftKey(p.name))));
  const blocked = !plan || fromWeek < 0 ? 'Brak aktywnego planu z kolejnym treningiem.' : kind !== 'lighter' && !inPlan ? 'Tego ćwiczenia nie ma w najbliższych tygodniach planu.' : kind === 'swap' && !swapTo.trim() ? 'Wybierz ćwiczenie na zamianę.' : kind === 'lighter' && plan.weeks[fromWeek].lighter ? 'Najbliższy tydzień jest już lżejszy.' : null;
  const muscles = musclesOf(p.name).primary.map((m) => MUSCLE_LABEL[m].toLowerCase());

  const save = async () => {
    if (blocked || !plan) return toast(blocked ?? 'Brak planu.');
    const used = kind === 'swap' ? { ...fix, swapTo: swapTo.trim() } : fix;
    const r = applyFix(plan, fromWeek, p.name, used);
    if (!r.changed) return toast('Plan bez zmian: nie znalazłem tego ćwiczenia w najbliższych tygodniach.');
    const before = plan;
    const beforeClient = client;
    const d = decisionOf(p, used, first(profile.name));
    const changes: Change[] = [...savePlan(db, r.plan), ...recordVersion(db, plan, r.plan, `${p.name}: zmiana na zastój`), put('clients', { ...client, plateau: withDecision(client.plateau, d) })];
    if (!(await apply(changes))) return;
    toast(`${p.name}: zmiana wpisana do planu (${r.changed} ${plural(r.changed, 'jednostka', 'jednostki', 'jednostek')}). Podopieczny zobaczy ją w Postępach.`, {
      label: 'Cofnij',
      run: () => void apply([put('plans', before), put('clients', beforeClient)], 'Cofnięto zmianę w planie.'),
    });
  };
  const later = () => void apply([put('clients', { ...client, plateau: withDecision(client.plateau, decisionOf(p, 'later')) })], 'Wrócę do tego za dwa tygodnie.');

  return (
    <Card
      title={`Zastój: ${p.name}`}
      action={
        <span className="mp-pill">
          {p.weeks} {plural(p.weeks, 'tydzień', 'tygodnie', 'tygodni')} bez zmian
        </span>
      }
      className="tp-stall"
    >
      <div className="tp-stall-grid">
        <div>
          <TrendChart
            pts={p.chart.map((d) => ({ x: d.date, y: d.load }))}
            band={{ from: p.since, to: p.run[p.run.length - 1].date, label: 'bez zmian' }}
            marks={[{ x: p.run[p.run.length - 1].date, y: p.load, text: `${kgPl(p.load)} kg × ${p.reps}`, below: true }]}
            flags={flags.map((f) => ({ x: f.date, icon: <TagPath tag={f.tags[0]} />, label: markText(f, p.chart) }))}
            height={flags.length ? 186 : 150}
            label={`${p.name}: najcięższa seria, ostatnie treningi`}
          />
          <p className="muted small">
            Ostatnio {p.lastText}
            {p.rpe != null ? `, wysiłek ${String(p.rpe).replace('.', ',')}/10` : ''}. Ten sam ciężar od {dLong(p.since)}
            {muscles.length ? ` (${muscles.join(', ')})` : ''}.
          </p>
        </div>
        <fieldset className="tp-fixes">
          <legend className="mp-eyebrow">Trzy wyjścia</legend>
          {fixes.map((f) => (
            <label key={f.kind} className={`tp-fix ${kind === f.kind ? 'is-on' : ''}`}>
              <input type="radio" name={`fix-${liftKey(p.name)}`} checked={kind === f.kind} onChange={() => setKind(f.kind)} />
              <span className="mp-grow">
                <b>
                  {f.title}
                  {f.recommended && <i className="mp-new">podpowiedź</i>}
                </b>
                <span className="mp-small mp-muted">{f.text}</span>
                {f.kind === 'swap' && kind === 'swap' && (
                  <>
                    <input className="input input-sm" list={`alts-${liftKey(p.name)}`} value={swapTo} onChange={(e) => setSwapTo(e.target.value)} placeholder="Ćwiczenie na zamianę" aria-label="Ćwiczenie na zamianę" />
                    <datalist id={`alts-${liftKey(p.name)}`}>
                      {alts.map((a) => (
                        <option key={a} value={a} />
                      ))}
                    </datalist>
                  </>
                )}
              </span>
            </label>
          ))}
          {blocked && <p className="small lw-blocked">{blocked}</p>}
          <div className="tp-actions">
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={!!blocked}>
              Zastosuj w planie
            </button>
            <button type="button" className="btn btn-secondary" onClick={later}>
              Zdecyduję później
            </button>
          </div>
          <p className="muted small">Zmiana trafia do najbliższych tygodni aktywnego planu. Podopieczny zobaczy informację o postoju dopiero razem z rozwiązaniem.</p>
        </fieldset>
      </div>
    </Card>
  );
}

/* ---------- 74: ból jednego miejsca ---------- */

const PAIN_WEEKS = [8, 12, 26] as const;

function PainSiteCard({ client }: { client: Client }) {
  const { data, today } = useProgress(client);
  const [weeks, setWeeks] = useState<(typeof PAIN_WEEKS)[number]>(8);
  const from = painFrom(today, weeks);
  const sites = useMemo(() => painSites(data.sessions, from, today), [data.sessions, from, today]);
  const [site, setSite] = useState<string | null>(null);
  const key = site && sites.some((s) => s.key === site) ? site : sites[0]?.key;
  const ser = useMemo(() => (key ? painSeries(data.sessions, key, from, today) : null), [data.sessions, key, from, today]);
  if (!sites.length || !ser || !key) return null;
  return (
    <Card title="Ból w czasie: jedno miejsce" action={ser.trend ? <span className={`mp-pill ${ser.trend.dir === 'down' ? 'mp-pill-ok' : ser.trend.dir === 'flat' ? 'mp-pill-plain' : ''}`}>{ser.trend.text}</span> : undefined} className="tp-pain">
      <div className="chips" role="group" aria-label="Miejsce bólu">
        {sites.map((s) => (
          <button key={s.key} type="button" className={`chip ${s.key === key ? 'active' : ''}`} aria-pressed={s.key === key} onClick={() => setSite(s.key)}>
            {s.label}
          </button>
        ))}
        <select className="input input-sm tp-pain-weeks" value={weeks} onChange={(e) => setWeeks(Number(e.target.value) as (typeof PAIN_WEEKS)[number])} aria-label="Okres">
          {PAIN_WEEKS.map((w) => (
            <option key={w} value={w}>
              {w} tygodni
            </option>
          ))}
        </select>
      </div>
      <div className="tp-pain-chart">
        <div className="tp-zones" aria-hidden="true">
          <span className="tp-zone tp-zone-hi">powyżej 5: zmień obciążenie</span>
          <span className="tp-zone tp-zone-mid">3–5: obserwuj</span>
          <span className="tp-zone tp-zone-lo">0–2: bezpiecznie</span>
        </div>
        <TrendChart pts={ser.pts} ticks={ser.trainings} from={from} to={today} minY={0} maxY={10} height={200} label={`Ból w czasie: ${sites.find((s) => s.key === key)?.label}`} />
      </div>
      <p className="muted small">Kreski pod wykresem to treningi. Punkt to najwyższy ból w trakcie treningu albo następnego ranka.</p>
      <div className="mp-stats">
        <div>
          <b>{ser.first != null && ser.last != null ? `${ser.first} → ${ser.last}` : 'brak'}</b>
          <span>pierwszy i ostatni wpis</span>
        </div>
        <div>
          <b>{ser.trainings.length}</b>
          <span>treningów w okresie</span>
        </div>
        <div>
          <b>{ser.stopped}</b>
          <span>przerwanych przez ból</span>
        </div>
      </div>
    </Card>
  );
}

/* ---------- 52: cel z datą ---------- */

function GoalModal({ client, goal, onClose }: { client: Client; goal: DatedGoal | null; onClose: () => void }) {
  const { apply, toast } = useStore();
  const { data, today } = useProgress(client);
  const lifts = useMemo(() => {
    const main = mainLifts(data.sessions, today, 6);
    return [...main, ...liftList(data.sessions).map((l) => l.name).filter((n) => !main.includes(n))];
  }, [data.sessions, today]);
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? 'weight');
  const [exName, setExName] = useState(goal?.exName ?? lifts[0] ?? '');
  const [field, setField] = useState<GirthField>(goal?.field ?? 'waist');
  const [target, setTarget] = useState(goal ? String(goal.target).replace('.', ',') : '');
  const [due, setDue] = useState(goal?.due ?? addDays(today, 84));
  const [show, setShow] = useState(!goal?.hideForecast);
  const shape = { kind, exName: kind === 'lift' ? exName : undefined, field: kind === 'girth' ? field : undefined };
  const probe: DatedGoal = { id: 'x', ...shape, start: 0, startDate: goal?.startDate ?? today, target: 0, due, at: '' };
  const current = goalCurrent(probe, data, today);
  const t = Number(target.replace(',', '.'));
  const valid = target.trim() !== '' && Number.isFinite(t) && t > 0;
  const start = goal && goal.kind === kind && (goal.exName ?? '') === (shape.exName ?? '') && goal.field === shape.field ? goal.start : (current ?? 0);
  const draft: DatedGoal = { ...probe, start, target: valid ? t : start };
  const p = goalProgress(draft, data, today);
  const feas = valid ? (due <= today ? { ok: false, text: 'Termin musi być w przyszłości.' } : t === start ? { ok: false, text: 'Cel jest taki sam jak wartość na starcie.' } : goalFeasibility(p, first(client.name) ?? 'podopieczny')) : null;
  const unit = goalUnit(draft);
  const problem = !valid ? 'Wpisz liczbę celu.' : current == null ? 'Brak danych na start: dodaj pomiar albo trening.' : due <= today ? 'Termin musi być w przyszłości.' : t === start ? 'Cel musi różnić się od wartości na starcie.' : kind === 'lift' && !exName ? 'Wybierz ćwiczenie.' : null;

  const save = async () => {
    if (problem) {
      toast(problem);
      return false;
    }
    const g: DatedGoal = { id: goal?.id ?? uid(), ...shape, start, startDate: goal?.startDate ?? today, target: t, due, ...(show ? {} : { hideForecast: true }), at: goal?.at ?? new Date().toISOString() };
    const list = goal ? (client.goals ?? []).map((x) => (x.id === goal.id ? g : x)) : [...(client.goals ?? []), g];
    if (!(await apply([put('clients', { ...client, goals: list })], 'Cel zapisany. Podopieczny widzi go w Postępach.'))) return false;
    onClose();
    return true;
  };

  return (
    <Modal title={goal ? 'Zmień cel' : 'Cel z datą'} onClose={onClose} onSubmit={save} submitLabel="Zapisz cel">
      <div className="field">
        <span>Czego dotyczy</span>
        <div className="chips" role="group" aria-label="Czego dotyczy cel">
          {GOAL_KINDS.map(([k, l]) => (
            <button key={k} type="button" className={`chip ${kind === k ? 'active' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {kind === 'lift' && (
        <label className="field">
          <span>Ćwiczenie</span>
          {lifts.length ? (
            <select className="input" value={exName} onChange={(e) => setExName(e.target.value)}>
              {lifts.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          ) : (
            <span className="muted small">Brak zapisanych ćwiczeń z ciężarem.</span>
          )}
        </label>
      )}
      {kind === 'girth' && (
        <label className="field">
          <span>Obwód</span>
          <select className="input" value={field} onChange={(e) => setField(e.target.value as GirthField)}>
            {GIRTHS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="mp-kvs tp-goal-form">
        <div className="mp-kv">
          <span>{goal ? 'Na starcie' : 'Dziś'}</span>
          <b>{goal ? goalValue(draft, start) : goalValue(draft, current)}</b>
        </div>
        <label className="mp-kv">
          <span>Cel{unit ? ` (${unit})` : kind === 'attendance' ? ' (treningi w tygodniu)' : ''}</span>
          <input className="input input-sm tp-num" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Wartość celu" />
        </label>
        <label className="mp-kv">
          <span>Do kiedy</span>
          <input className="input input-sm" type="date" value={due} min={addDays(today, 1)} onChange={(e) => setDue(e.target.value)} aria-label="Termin celu" />
        </label>
        <label className="mp-kv tp-check">
          <span>
            Pokaż prognozę podopiecznemu
            <span className="mp-small mp-muted"> możesz wyłączyć przy wrażliwych celach</span>
          </span>
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        </label>
      </div>
      {feas && (
        <p className={`mp-note mp-small ${feas.ok === false ? 'tp-warn' : ''}`}>
          <Rich text={feas.text.replace(/^(Realne\.|Ambitne\.)/, '*$1*')} />
        </p>
      )}
    </Modal>
  );
}

/* ---------- 149: raport miesiąca ---------- */

function ReportModal({ client, month, onClose }: { client: Client; month: string; onClose: () => void }) {
  const { apply, toast, db } = useStore();
  const { data, today } = useProgress(client);
  const { profile } = useTrainerProfile();
  const old = client.monthReports?.find((r) => r.id === month);
  const cands = useMemo(() => reportCandidates(data, month, today), [data, month, today]);
  const [on, setOn] = useState<string[]>(() => (old ? cands.filter((c) => old.picks.some((p) => p.title === c.title)).map((c) => c.key) : cands.filter((c) => c.on).map((c) => c.key)));
  const picks = cands.filter((c) => on.includes(c.key));
  const [note, setNote] = useState(old?.note ?? '');
  const [plan, setPlan] = useState<ReportPlanRow[]>(() => old?.plan ?? nextMonthPlan(data, client.goals, today));
  const [preview, setPreview] = useState(false);
  const w = useMemo(() => monthWeights(data, month), [data, month]);
  const nextYm = month.endsWith('-12') ? `${Number(month.slice(0, 4)) + 1}-01` : `${month.slice(0, 5)}${String(Number(month.slice(5)) + 1).padStart(2, '0')}`;
  const built = buildReport(month, picks, note, plan, w.delta, first(profile.name));
  const sentCount = db.clients.filter((c) => c.status === 'aktywny' && c.monthReports?.some((r) => r.id === month)).length;
  const active = db.clients.filter((c) => c.status === 'aktywny').length;
  const toggle = (k: string) => setOn((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : cur.length >= MAX_PICKS ? cur : [...cur, k]));
  const setRow = (i: number, patch: Partial<ReportPlanRow>) => setPlan((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const send = async () => {
    if (!built.picks.length && !built.note) {
      toast('Zaznacz co najmniej jedną zmianę albo dopisz zdanie.');
      return false;
    }
    if (!(await apply([put('clients', { ...client, monthReports: withReport(client.monthReports, built) })], `Raport za ${monthNameAcc(month)} wysłany. Podopieczny zobaczy go w Postępach.`))) return false;
    onClose();
    return true;
  };

  return (
    <Modal
      title={`Raport miesiąca: ${monthTitle(month)}`}
      onClose={onClose}
      onSubmit={send}
      submitLabel={old ? 'Wyślij poprawiony' : 'Wyślij raport'}
      extraActions={
        <button type="button" className="btn btn-secondary" onClick={() => setPreview(!preview)}>
          {preview ? 'Wróć do edycji' : 'Podgląd'}
        </button>
      }
    >
      {preview ? (
        <div className="mp tp-preview">
          <ReportPage report={built} firstName={first(client.name) ?? ''} weights={w.pts} nextYm={nextYm} />
        </div>
      ) : (
        <div className="mp tp-report">
          <p className="muted small">Aplikacja przygotowała dane. Wybierz najwyżej trzy zmiany i dopisz zdanie od siebie.</p>
          <div className="mp-stall-head">
            <span className="mp-eyebrow">Najważniejsze zmiany</span>
            <span className="mp-pill mp-pill-plain">
              {picks.length} z {MAX_PICKS}
            </span>
          </div>
          {cands.length ? (
            <ul className="tp-cands">
              {cands.map((c) => (
                <li key={c.key}>
                  <label>
                    <input type="checkbox" checked={on.includes(c.key)} disabled={!on.includes(c.key) && on.length >= MAX_PICKS} onChange={() => toggle(c.key)} />
                    <span className="mp-grow">
                      <b>{c.title}</b>
                      {c.sub && <span className="mp-small mp-muted">{c.sub}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">W tym miesiącu nie ma jeszcze treningów ani pomiarów. Możesz wysłać samo zdanie.</p>
          )}
          <label className="field">
            <span className="mp-eyebrow">Zdanie od Ciebie</span>
            <textarea className="input" rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Jedno, dwa zdania: co poszło dobrze i co zmieniamy." />
          </label>
          <div>
            <button type="button" className="chip" onClick={() => setNote(suggestNote(picks, month))} disabled={!picks.length}>
              podpowiedz zdanie
            </button>
          </div>
          <div className="mp-stall-head">
            <span className="mp-eyebrow">Plan na {monthNameAcc(nextYm)}</span>
            <span className="mp-small mp-muted">z planu i celów, możesz poprawić</span>
          </div>
          <ul className="tp-planrows">
            {plan.map((r, i) => (
              <li key={i}>
                <input className="input input-sm" value={r.label} onChange={(e) => setRow(i, { label: e.target.value })} aria-label={`Pozycja ${i + 1}: czego dotyczy`} placeholder="Czego dotyczy" />
                <input className="input input-sm" value={r.value} onChange={(e) => setRow(i, { value: e.target.value })} aria-label={`Pozycja ${i + 1}: cel`} placeholder="Cel" />
                <button type="button" className="link" onClick={() => setPlan((cur) => cur.filter((_x, j) => j !== i))} aria-label={`Usuń pozycję ${i + 1}`}>
                  Usuń
                </button>
              </li>
            ))}
          </ul>
          {plan.length < 5 && (
            <div>
              <button type="button" className="chip" onClick={() => setPlan((cur) => [...cur, { label: '', value: '' }])}>
                dodaj pozycję
              </button>
            </div>
          )}
          <p className="muted small">
            Raporty za {monthNameAcc(month)}: wysłane {sentCount} z {active}.{old ? ` Ten był wysłany ${dShort(localDay(old.sentAt))}; nowa wersja go zastąpi.` : ''}
          </p>
        </div>
      )}
    </Modal>
  );
}
