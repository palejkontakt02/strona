/** Podekrany siły w Postępach: wynik postępu (142), tablica rekordów (143), wykres ćwiczenia (58), mapa siły (144). */
import { TagPath } from '../DayTags';
import { useOwnApp } from '../ownApp';
import { useDayTags } from '../../data/dayTags';
import { newStartOf } from '../../lib/athletePrefs';
import { markText, marksFor, TAG_LABEL, trendWord } from '../../lib/dayTags';
import { NewStartSetup, ReturnBoard, ReturnDetail } from './NewStart';
import { useMemo, useState } from 'react';
import type { Client } from '../../domain';
import { Icon } from '../../components/ui';
import { Sheet } from '../../components/Sheet';
import { plural } from '../../format';
import { addDays } from '../../lib/dates';
import { MUSCLE_LABEL } from '../../lib/progressMuscles';
import { kgPl, liftDays, liftList, mainLifts, rangeAgo, rangeFrom, signedPl, type RangeKey } from '../../lib/progressBase';
import { progressScore, scoreActions, scoreHistory } from '../../lib/progressTrend';
import { exerciseChart, recordBoard, repRecords, staleRepsText, timesMore, type NearRecord } from '../../lib/recordBoard';
import { MAP_TIER_NAME, mapSummary, rankedMuscles, strengthMap } from '../../lib/strengthMap';
import { Body } from './ProgressExtra';
import { Bar, SheetHead, dLong, dShort, dWeekday, Pick, RangePick, Ring, ScreenTop } from './parts';
import { TrendChart } from './TrendChart';
import { useProgress } from './useProgress';
import { bestBefore, liftAnswer } from '../../lib/liftAnswer';
import '../../styles/wykres-odpowiedz.css';
import { RecordsShareSheet } from './RecordsShare';

interface Common {
  client: Client;
  onBack: () => void;
}

const pct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`;

/* ---------- 142: wynik postępu ---------- */

export function ScoreScreen({ client, onBack, near, nextNames, onMeasure }: Common & { near: NearRecord | null; nextNames: string[]; onMeasure: () => void }) {
  const { data, today } = useProgress(client);
  const score = useMemo(() => progressScore(data, today), [data, today]);
  const hist = useMemo(() => scoreHistory(data, today, 12), [data, today]);
  const [sheet, setSheet] = useState(false);
  const act = useMemo(
    () => scoreActions(data, today, { nextNames, liftHint: near ? { title: `${near.name} ${kgPl(near.load)} kg × ${near.reps}`, sub: 'rekord w zasięgu' } : null }),
    [data, today, nextNames, near],
  );
  const weekAgo = hist.length > 1 ? hist[hist.length - 2].y : null;
  const diff = score.value != null && weekAgo != null ? score.value - weekAgo : null;
  const lo = hist.length ? Math.min(...hist.map((h) => h.y)) : 0;
  const hi = hist.length ? Math.max(...hist.map((h) => h.y)) : 0;
  return (
    <>
      <ScreenTop onBack={onBack} right="Wynik postępu" />
      <h2 className="mp-title">Wynik postępu</h2>
      {score.value == null ? (
        <div className="mp-card">
          <b>Za wcześnie na wynik</b>
          <p className="mp-q-text">Wynik pojawi się po kilku treningach z ciężarami albo po dwóch pomiarach.</p>
        </div>
      ) : (
        <>
          <div className="mp-card mp-score-top">
            <Ring value={score.value} />
            <div className="mp-grow">
              <b className="mp-score-label">{score.label}</b>
              <p className="mp-q-text">
                {diff == null ? 'Pierwszy tydzień z wynikiem.' : diff === 0 ? 'Tyle samo co tydzień temu.' : `${diff > 0 ? 'O' : 'O'} ${Math.abs(diff)} ${plural(Math.abs(diff), 'punkt', 'punkty', 'punktów')} ${diff > 0 ? 'więcej' : 'mniej'} niż tydzień temu.`} Liczy się to, co zapisane w aplikacji.
              </p>
            </div>
          </div>
          <div className="mp-card">
            <span className="mp-eyebrow">Z czego się bierze</span>
            {score.parts.map((p) => (
              <div key={p.key} className="mp-part">
                <div className="mp-part-row">
                  <span className="mp-grow">
                    <b>{p.label}</b>
                    <span className="mp-muted mp-small">{p.hint}</span>
                  </span>
                  <b className="mp-num">
                    {p.points} / {p.max}
                  </b>
                </div>
                <Bar frac={p.points / p.max} label={p.label} />
              </div>
            ))}
            {score.parts.length < 3 && <p className="mp-muted mp-small mp-gap">Brakujący składnik nie obniża wyniku: pozostałe są przeliczone do 100.</p>}
          </div>
          {hist.length > 1 && (
            <div className="mp-card">
              <span className="mp-eyebrow">Ostatnie {hist.length} tygodni</span>
              <TrendChart pts={hist} label={`Wynik postępu w ostatnich ${hist.length} tygodniach`} height={130} dots={false} />
              <p className="mp-muted mp-small">
                Najniżej {lo}, najwyżej {hi}.
              </p>
            </div>
          )}
          <button type="button" className="btn btn-primary btn-block" onClick={() => setSheet(true)}>
            Co podniesie wynik w tym tygodniu
          </button>
        </>
      )}
      {sheet && (
        <Sheet label="W tym tygodniu" onClose={() => setSheet(false)}>
          <SheetHead title="W tym tygodniu" onClose={() => setSheet(false)} />
          <p className="mp-muted mp-small">Najkrótsza droga do wyższego wyniku.</p>
          <ul className="mp-acts">
            {act.actions.map((a) => (
              <li key={a.key} className={a.done ? 'is-done' : ''}>
                <span className="mp-check" aria-hidden="true">
                  {a.done ? <Icon name="check" size={14} /> : null}
                </span>
                <span className="mp-grow">
                  <b>{a.title}</b>
                  <span className="mp-muted mp-small">{a.done ? 'zrobione' : a.sub}</span>
                </span>
                {a.kind === 'measure' && !a.done ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setSheet(false);
                      onMeasure();
                    }}
                  >
                    Dodaj
                  </button>
                ) : (
                  <b className="mp-c-ok">+{a.gain}</b>
                )}
              </li>
            ))}
            {!act.actions.length && <li className="mp-muted">Ten tydzień jest już domknięty.</li>}
          </ul>
          {act.now != null && act.reach != null && act.reach > act.now && (
            <p className="mp-note mp-small">
              Po tych krokach wynik wyniesie około <b>{act.reach}</b>. Teraz {act.now}.
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}

/* ---------- 143: tablica rekordów ---------- */

export function RecordsScreen({ client, onBack, near, nextName, onChart }: Common & { near: NearRecord | null; nextName?: string; onChart: (name: string) => void }) {
  const { data, today } = useProgress(client);
  const [mode, setMode] = useState<'top' | 'e1'>('top');
  const [detail, setDetail] = useState<string | null>(null);
  const [share, setShare] = useState(false);
  const [setup, setSetup] = useState(false);
  const [reps, setReps] = useState(false);
  const start0 = newStartOf(client);
  const rows = useMemo(() => recordBoard(data.sessions, today, 8), [data.sessions, today]);
  if (setup) return <NewStartSetup client={client} onBack={() => setSetup(false)} />;
  // 193: po nowym starcie ćwiczenie pokazuje najlepszy wynik od powrotu, rekord życia niżej
  if (detail && start0 && !reps) return <ReturnDetail name={detail} client={client} back="Moje rekordy" onBack={() => setDetail(null)} onEdit={() => setSetup(true)} onAll={() => setReps(true)} />;
  if (detail && start0) return <RepsDetail name={detail} client={client} onBack={() => setReps(false)} onChart={() => onChart(detail)} />;
  if (detail) return <RepsDetail name={detail} client={client} onBack={() => setDetail(null)} onChart={() => onChart(detail)} />;
  const start = data.sessions.length ? [...data.sessions].sort((a, b) => a.date.localeCompare(b.date))[0].date : null;
  return (
    <>
      <ScreenTop
        onBack={onBack}
        right={
          rows.length ? (
            <button type="button" className="mp-toplink" onClick={() => setShare(true)}>
              Udostępnij
            </button>
          ) : (
            'Rekordy'
          )
        }
      />
      {share && <RecordsShareSheet rows={rows} firstName={client.name.trim().split(/\s+/)[0]} onClose={() => setShare(false)} />}
      <div className="between">
        <h2 className="mp-title">Moje rekordy</h2>
        <button type="button" className="mp-toplink zd-edit" onClick={() => setSetup(true)}>
          <Icon name="edit" size={16} /> nowy start
        </button>
      </div>
      {start0 ? (
        <>
          <p className="mp-muted mp-lead">liczone od {dLong(start0.from, true)}</p>
          <ReturnBoard client={client} onPick={setDetail} />
        </>
      ) : (
        <>
      <Pick
        options={[
          ['top', 'najcięższa seria'],
          ['e1', 'szac. maksimum'],
        ]}
        value={mode}
        onChange={setMode}
        label="Rodzaj rekordu"
      />
      {rows.length ? (
        <ul className="mp-card mp-rows">
          {rows.map((r) => (
            <li key={r.name}>
              <button type="button" className="mp-rec" onClick={() => setDetail(r.name)}>
                <span className="mp-rec-l">
                  <b>{r.name}</b>
                  <span className="mp-muted mp-small">
                    {dWeekday(mode === 'top' ? r.date : r.e1Date)}
                    {mode === 'top' && r.fresh && <i className="mp-new">nowy</i>}
                  </span>
                </span>
                <span className="mp-rec-r">
                  <b className="mp-big">{mode === 'top' ? `${kgPl(r.load)} kg × ${r.reps}` : `${kgPl(Math.round(r.e1 * 2) / 2)} kg`}</b>
                  <span className="mp-small">
                    {(mode === 'top' ? r.gain : r.e1Gain) > 0 ? (
                      <>
                        <b className="mp-c-ok">{signedPl(mode === 'top' ? r.gain : Math.round(r.e1Gain * 2) / 2, 2)} kg</b> <span className="mp-muted">od startu</span>
                      </>
                    ) : (
                      <span className="mp-muted">bez zmian od startu</span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mp-card">
          <b>Jeszcze bez rekordów</b>
          <p className="mp-q-text">Tablica pojawi się, gdy zapiszesz ćwiczenie z ciężarem na co najmniej trzech treningach.</p>
        </div>
      )}
      {mode === 'e1' && rows.length > 0 && <p className="mp-muted mp-small">Szacowane maksimum to wyliczenie z ciężaru i powtórzeń najlepszej serii, nie próba na jedno powtórzenie.</p>}
        </>
      )}
      {near && (
        <div className="mp-card mp-near">
          <div className="mp-stall-head">
            <span className="mp-pill mp-pill-dark">najbliżej rekordu</span>
            {nextName && <span className="mp-muted mp-small">najbliższy: {nextName}</span>}
          </div>
          <b>
            {near.name} {kgPl(near.load)} kg × {near.reps}
          </b>
          <p className="mp-muted mp-small">
            Ostatnio {kgPl(near.lastLoad)} kg × {near.lastReps}
            {near.spare != null && near.spare > 0 ? ` z zapasem ${near.spare} ${plural(near.spare, 'powtórzenia', 'powtórzeń', 'powtórzeń')}` : ''} ({dShort(near.lastDate)}).
          </p>
          <Bar frac={near.lastLoad / near.load} label="Jak blisko rekordu" />
        </div>
      )}
      {start && <p className="mp-muted mp-small">Start: {dLong(start, true)}. Liczą się serie zapisane w aplikacji.</p>}
    </>
  );
}

function RepsDetail({ name, client, onBack, onChart }: { name: string; client: Client; onBack: () => void; onChart: () => void }) {
  const { data, today } = useProgress(client);
  const days = useMemo(() => liftDays(data.sessions, name), [data.sessions, name]);
  const recs = useMemo(() => repRecords(days, name, today), [days, name, today]);
  const first = days[0];
  const best = days.reduce((a, d) => (d.load > a.load ? d : a), days[0]);
  const months = first ? Math.max(1, Math.round((new Date(today).getTime() - new Date(first.date).getTime()) / (30.4 * 864e5))) : 0;
  const stale = staleRepsText(recs, today);
  const times = first && best ? timesMore(first.load, best.load) : null;
  return (
    <>
      <ScreenTop back="Moje rekordy" onBack={onBack} right={<button type="button" className="mp-toplink" onClick={onChart}>Wykres</button>} />
      <h2 className="mp-title">{name}</h2>
      <p className="mp-muted mp-lead">najlepszy wynik dla każdej liczby powtórzeń</p>
      <ul className="mp-card mp-rows">
        {recs.map((r) => (
          <li key={r.reps} className="mp-rep">
            <b className="mp-rep-n">{r.reps} powt.</b>
            {r.load != null ? (
              <>
                <b className="mp-big mp-rep-v">
                  {kgPl(r.load)} kg{r.fresh && <i className="mp-new">nowy</i>}
                </b>
                <span className="mp-muted mp-small">{r.date ? dShort(r.date) : ''}</span>
              </>
            ) : (
              <>
                <span className="mp-muted mp-small mp-grow">jeszcze bez próby</span>
                {r.est != null && <span className="mp-muted mp-small">szac. {kgPl(r.est)} kg</span>}
              </>
            )}
          </li>
        ))}
      </ul>
      {first && best && (
        <div className="mp-stats">
          <div>
            <b>{kgPl(first.load)} kg</b>
            <span>na starcie</span>
          </div>
          <div>
            <b>{kgPl(best.load)} kg</b>
            <span>rekord</span>
          </div>
          <div>
            <b>{times ?? `${signedPl(best.load - first.load, 2)} kg`}</b>
            <span>
              w {months} {plural(months, 'miesiąc', 'miesiące', 'miesięcy')}
            </span>
          </div>
        </div>
      )}
      {stale && <p className="mp-note mp-small">{stale}</p>}
    </>
  );
}

/* ---------- 58: wykres jednego ćwiczenia ---------- */

const CHART_RANGES: RangeKey[] = ['4w', '3m', '6m', '12m'];

export function ExerciseChartScreen({ client, onBack, name, onName }: Common & { name: string | null; onName: (n: string) => void }) {
  const { data, today } = useProgress(client);
  const [range, setRange] = useState<RangeKey>('3m');
  const [pick, setPick] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const names = useMemo(() => {
    const main = mainLifts(data.sessions, today, 5);
    const rest = liftList(data.sessions)
      .map((l) => l.name)
      .filter((n) => !main.includes(n));
    return [...main, ...rest];
  }, [data.sessions, today]);
  const ex = name && names.includes(name) ? name : (names[0] ?? null);
  const from = rangeFrom(range, today);
  const ch = useMemo(() => (ex ? exerciseChart(data.sessions, ex, from, today) : null), [data.sessions, ex, from, today]);
  const answer = useMemo(() => (ex && ch ? liftAnswer(ch.pts, bestBefore(data.sessions, ex, from)) : null), [ch, data.sessions, ex, from]);
  const day = ch?.pts.find((p) => p.date === sel) ?? null;
  // 195: znaczniki „co było inaczej” pod wykresem; trener w podglądzie widzi tylko udostępnione
  const tags = useDayTags(client.id, !useOwnApp());
  const flags = useMemo(() => marksFor(ch?.pts.map((p) => p.date) ?? [], tags), [ch, tags]);
  const flag = flags.find((f) => f.date === sel) ?? (sel ? undefined : flags[flags.length - 1]);
  return (
    <>
      <ScreenTop
        onBack={onBack}
        right={
          names.length > 1 ? (
            <button type="button" className="mp-toplink" onClick={() => setPick(true)}>
              Zmień ćwiczenie
            </button>
          ) : null
        }
      />
      <h2 className="mp-title">{ex ?? 'Wykres ćwiczenia'}</h2>
      {!ex || !ch ? (
        <div className="mp-card">
          <b>Brak ćwiczeń z ciężarem</b>
          <p className="mp-q-text">Wykres pojawi się po pierwszym zapisanym treningu z ciężarem.</p>
        </div>
      ) : (
        <>
          {ch.last && (
            <p className="mp-answer-num">
              {kgPl(ch.last.load)}
              <small>kg × {ch.last.reps}</small>
            </p>
          )}
          <div className="mp-answer">
            {flags.length > 0 && <p className="zd-trend">{trendWord(ch.pts)}</p>}
            <TrendChart
              key={`${ex}|${range}`}
              flags={flags.map((f) => ({ x: f.date, icon: <TagPath tag={f.tags[0]} />, label: f.tags.map((t) => TAG_LABEL[t]).join(', ') }))}
              onFlag={setSel}
              height={flags.length ? 262 : 226}
              pts={ch.pts.map((p) => ({ x: p.date, y: p.load }))}
              from={answer ? undefined : from}
              to={answer ? undefined : today}
              answer={answer}
              marks={!answer && ch.best ? [{ x: ch.best.date, y: ch.best.load, text: `${kgPl(ch.best.load)} kg · ${dShort(ch.best.date)}`, pill: true }] : []}
              selected={sel ?? (answer ? null : ch.best?.date)}
              onSelect={setSel}
              label={`${ex}: najcięższa seria z każdego treningu, ${rangeAgo(range)}${answer ? `. Zmiana: ${answer.text}` : ''}`}
            />
            {answer && (
              <p className="mp-answer-ends">
                <span>
                  {dLong(answer.first.date, answer.first.date.slice(0, 4) !== answer.last.date.slice(0, 4) && range === '12m')}
                  <b>{kgPl(answer.first.load)} kg</b>
                </span>
                <span>
                  {dLong(answer.last.date)}
                  <b>{kgPl(answer.last.load)} kg</b>
                </span>
              </p>
            )}
          </div>
          <RangePick
            keys={CHART_RANGES}
            value={range}
            onChange={(r) => {
              setRange(r);
              setSel(null);
            }}
          />
          {flag && (
            <div className="mp-card" key={flag.date} role="status">
              <b>
                {dLong(flag.date)}, {kgPl(ch.pts.find((p) => p.date === flag.date)!.load)} kg
              </b>
              <p className="mp-q-text">{markText(flag, ch.pts)}</p>
            </div>
          )}
          {ch.first && ch.best && ch.last ? (
            <>
              {ch.best.load > ch.last.load && (
                <div className="mp-card mp-kv-card">
                  <span>Najlepszy</span>
                  <b>
                    {kgPl(ch.best.load)} kg × {ch.best.reps} · {dShort(ch.best.date)}
                  </b>
                </div>
              )}
              <div className="mp-card mp-kv-card">
                <span>{day ? dWeekday(day.date) : 'Ostatni trening'}</span>
                <b>{day ? day.sets.map((s) => `${kgPl(s.load)} kg × ${s.reps}`).join(', ') : `${kgPl(ch.last.load)} kg × ${ch.last.reps} · ${dShort(ch.last.date)}`}</b>
              </div>
              <p className="mp-muted mp-small">Dotknij punktu, żeby zobaczyć serie z tego dnia.</p>
            </>
          ) : (
            <p className="mp-muted mp-small">W tym zakresie nie ma treningów z tym ćwiczeniem. Wybierz dłuższy zakres.</p>
          )}
        </>
      )}
      {pick && (
        <Sheet label="Wybierz ćwiczenie" onClose={() => setPick(false)}>
          <SheetHead title="Wybierz ćwiczenie" onClose={() => setPick(false)} />
          <ul className="mp-picklist">
            {names.map((n) => (
              <li key={n}>
                <button
                  type="button"
                  className={n === ex ? 'is-on' : ''}
                  onClick={() => {
                    onName(n);
                    setSel(null);
                    setPick(false);
                  }}
                >
                  {n}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}

/* ---------- 144: mapa siły ---------- */

const MAP_RANGES: RangeKey[] = ['4w', '8w', '3m'];
const MAP_WORDS: Record<string, string> = { '4w': '4 tygodnie', '8w': '8 tygodni', '3m': '3 miesiące' };

export function StrengthMapScreen({ client, onBack }: Common) {
  const { data, today } = useProgress(client);
  const [range, setRange] = useState<RangeKey>('8w');
  const rows = useMemo(() => strengthMap(data.sessions, rangeFrom(range, today), today), [data.sessions, range, today]);
  const by = useMemo(() => Object.fromEntries(rows.map((r) => [r.muscle, r])), [rows]);
  const ranked = rankedMuscles(rows);
  const max = Math.max(0.01, ...ranked.map((r) => Math.abs(r.pct!)));
  const sum = mapSummary(rows);
  const recent = data.sessions.some((s) => s.date >= addDays(today, -28));
  return (
    <>
      <ScreenTop onBack={onBack} right="Mapa siły" />
      <h2 className="mp-title">Co rośnie, co stoi</h2>
      <RangePick keys={MAP_RANGES} value={range} onChange={setRange} />
      <div className="mp-card pg mp-map">
        <Body
          paint={{
            cls: (m) => `mp-mt-${by[m]?.tier ?? 0}`,
            title: (m) => `${MUSCLE_LABEL[m]}: ${by[m]?.pct == null ? 'za mało danych' : `${pct(by[m].pct!)} (${MAP_TIER_NAME[by[m].tier]})`}`,
          }}
          legend={[3, 2, 1, 0].map((t) => [`mp-mt-${t}`, MAP_TIER_NAME[t]])}
        />
      </div>
      {ranked.length ? (
        <div className="mp-card">
          <span className="mp-eyebrow">Zmiana siły w {MAP_WORDS[range]}</span>
          <ul className="mp-mrows">
            {ranked.map((r) => (
              <li key={r.muscle} title={r.lifts.join(', ')}>
                <span>{r.label}</span>
                <span className={`mp-bar mp-bar-t${r.tier}`} aria-hidden="true">
                  <i style={{ width: `${Math.max(3, (Math.max(0, r.pct!) / max) * 100)}%` }} />
                </span>
                <b className={r.tier >= 2 ? 'mp-c-ok' : r.pct! < -0.02 ? 'mp-c-bad' : ''}>{pct(r.pct!)}</b>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mp-card">
          <b>Za mało danych</b>
          <p className="mp-q-text">{recent ? 'Mapa pokaże się, gdy to samo ćwiczenie z ciężarem pojawi się na początku i na końcu okresu.' : 'W tym okresie nie ma treningów z ciężarem.'}</p>
        </div>
      )}
      {sum && <p className="mp-note mp-small">{sum} Liczone z najlepszych serii w ćwiczeniach, w których dana partia pracuje jako główna.</p>}
    </>
  );
}
