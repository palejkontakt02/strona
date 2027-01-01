/** Podekrany: ciało na jednej osi czasu (148), porównanie wtedy i dziś (50), moje cele (52), moja droga (150). */
import { HideWeightSwitch } from './NoWeight';
import { useMemo, useState } from 'react';
import type { Client } from '../../domain';
import { plural, uid } from '../../format';
import { useStore } from '../../data/store';
import { numIn } from '../../lib/parse';
import { bodyLanes, comparison } from '../../lib/bodyTimeline';
import { addDays, todayISO } from '../../lib/dates';
import { bodyDirection, GOAL_STATE_LABEL, goalForecastText, goalKindLabel, goalProgress, goalTitle, goalUnit, goalValue } from '../../lib/goals';
import { agoRows, forecast, liftPts, nextRound, stones, togetherText, whenReached } from '../../lib/journey';
import { kgPl, liftDays, mainLifts, rangeAgo, rangeFrom, signedPl, type RangeKey } from '../../lib/progressBase';
import { firstDate } from '../../lib/progressTrend';
import { Bar, dLong, dShort, Rich, RangePick, ScreenTop } from './parts';
import { TrendChart } from './TrendChart';
import { useProgress } from './useProgress';

interface Common {
  client: Client;
  onBack: () => void;
}

const LONG: RangeKey[] = ['1m', '3m', '6m', 'start'];
const num = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 1 });

/* ---------- 148: ciało ---------- */

/** 61: pusty ekran pomiarów. Jedno pole (masa ciała) i zapis; reszta pól pod odnośnikiem. */
function FirstMeasure({ client, onMore }: { client: Client; onMore: () => void }) {
  const { addMeasurement, toast } = useStore();
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const n = numIn(v, 20, 400);
    if (n == null) return toast('Masa ciała: wpisz liczbę od 20 do 400 kg.');
    setBusy(true);
    await addMeasurement(client.id, { id: uid(), date: todayISO(), weight: Math.round(n * 10) / 10 });
    setBusy(false);
  };
  return (
    <div className="mp-card mp-first">
      <b className="mp-first-title">Dodaj pierwszy pomiar</b>
      <p className="mp-q-text">Wystarczy masa ciała. Po drugim wpisie zobaczysz tu wykres.</p>
      <form
        className="mp-first-row"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="mp-first-field">
          <input className="input" aria-label="Masa ciała w kilogramach" inputMode="decimal" value={v} placeholder="np. 81,6" maxLength={6} onChange={(e) => setV(e.target.value)} />
          <span aria-hidden="true">kg</span>
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || !v.trim()}>
          Zapisz
        </button>
      </form>
      <button type="button" className="link small" onClick={onMore}>
        Dodaj też talię i inne obwody
      </button>
      <p className="mp-muted mp-small">Najlepiej rano, raz w tygodniu, w ten sam dzień.</p>
    </div>
  );
}

export function BodyScreen({ client, onBack, onMeasure }: Common & { onMeasure: () => void }) {
  const { data, today } = useProgress(client);
  const [range, setRange] = useState<RangeKey>('3m');
  const first = firstDate(data);
  const from = rangeFrom(range, today, data.measurements.length ? [...data.measurements].sort((a, b) => a.date.localeCompare(b.date))[0].date : first);
  const lanes = useMemo(() => bodyLanes(data.measurements, client.goals, from, today), [data.measurements, client.goals, from, today]);
  const dir = bodyDirection(client.goals, client.goal);
  const tone = (field: string, delta: number | null) => {
    if (!delta) return 'muted';
    const want = field === 'weight' ? dir : field === 'waist' || field === 'hips' ? (dir === 'up' ? null : 'down') : null;
    if (!want) return 'muted';
    return (want === 'down') === delta < 0 ? 'ok' : 'bad';
  };
  return (
    <>
      <ScreenTop
        onBack={onBack}
        right={
          <button type="button" className="mp-toplink" onClick={onMeasure}>
            + Pomiar
          </button>
        }
      />
      <h2 className="mp-title">Ciało</h2>
      <RangePick keys={LONG} value={range} onChange={setRange} />
      {lanes.length ? (
        <>
          <div className="mp-card mp-lanes">
            {lanes.map((l, i) => (
              <section key={l.field} className="mp-lane" aria-label={l.label}>
                <div className="mp-lane-head">
                  <span className="mp-eyebrow">{l.label}</span>
                  {l.delta != null && l.delta !== 0 && (
                    <b className={`mp-c-${tone(l.field, l.delta)}`}>
                      {signedPl(l.delta)} {l.unit}
                    </b>
                  )}
                </div>
                <div className="mp-lane-head">
                  <span className="mp-lane-val">
                    <b>{num(l.current)}</b> {l.unit}
                  </span>
                  <span className="mp-muted mp-small">{l.target == null ? 'bez celu' : l.toTarget != null && l.toTarget > 0 ? `do celu ${num(l.toTarget)} ${l.unit}` : 'cel osiągnięty'}</span>
                </div>
                <TrendChart pts={l.trend} raw={l.raw} target={l.target} from={from} to={today} height={i === lanes.length - 1 ? 112 : 96} dots={false} label={`${l.label}: trend ${rangeAgo(range)}`} />
              </section>
            ))}
          </div>
          <ul className="mp-legend" aria-label="Legenda">
            <li>
              <i className="mp-lg-line" /> trend
            </li>
            <li>
              <i className="mp-lg-dot" /> pojedynczy pomiar
            </li>
            <li>
              <i className="mp-lg-dash" /> cel
            </li>
          </ul>
          <p className="mp-note mp-small">
            <b>Patrz na linię, nie na kropki.</b> Masa z dnia na dzień skacze nawet o kilogram. Linia to średnia z trzech kolejnych pomiarów.
          </p>
        </>
      ) : data.measurements.length === 0 ? (
        <FirstMeasure client={client} onMore={onMeasure} />
      ) : (
        <div className="mp-card">
          <b>Brak pomiarów w tym zakresie</b>
          <p className="mp-q-text">Wybierz dłuższy zakres albo dodaj nowy pomiar, a pojawi się tu linia zmian.</p>
          <button type="button" className="btn btn-primary btn-block" onClick={onMeasure}>
            Dodaj pomiar
          </button>
        </div>
      )}
      <HideWeightSwitch client={client} />
    </>
  );
}

/* ---------- 50: ja dziś i wtedy ---------- */

const CMP: RangeKey[] = ['1m', '3m', '6m', 'start'];

export function CompareScreen({ client, onBack }: Common) {
  const { data, today } = useProgress(client);
  const [range, setRange] = useState<RangeKey>('3m');
  const first = firstDate(data);
  const from = rangeFrom(range, today, first);
  const tooShort = !!first && range !== 'start' && first > addDays(from, 14);
  const c = useMemo(() => comparison(data.sessions, data.measurements, from, today, bodyDirection(client.goals, client.goal)), [data, from, today, client.goals, client.goal]);
  const groups = [
    ['Siła', c.strength],
    ['Ciało', c.body],
    ['Treningi', c.training],
  ] as const;
  const any = groups.some(([, rows]) => rows.length);
  return (
    <>
      <ScreenTop onBack={onBack} right="Porównanie" />
      <h2 className="mp-title">Ty dziś i {range === 'start' ? 'na starcie' : rangeAgo(range)}</h2>
      <RangePick keys={CMP} value={range} onChange={setRange} />
      {tooShort && <p className="mp-muted mp-small">Zapisy zaczynają się {dLong(first!, true)}, więc porównanie jest liczone od startu.</p>}
      {any ? (
        groups.map(
          ([title, rows]) =>
            rows.length > 0 && (
              <div key={title} className="mp-card">
                <span className="mp-eyebrow">{title}</span>
                <table className="mp-cmp">
                  <thead>
                    <tr>
                      <th scope="col">
                        <span className="sr-only">Co</span>
                      </th>
                      <th scope="col">wtedy</th>
                      <th scope="col">dziś</th>
                      <th scope="col">zmiana</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <th scope="row">{r.label}</th>
                        <td className="mp-muted">{r.then}</td>
                        <td>
                          <b>{r.now}</b>
                        </td>
                        <td>
                          <b className={`mp-c-${r.tone}`}>{r.change}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ),
        )
      ) : (
        <div className="mp-card">
          <b>Za mało danych do porównania</b>
          <p className="mp-q-text">Potrzebne są treningi albo pomiary z początku i z końca okresu.</p>
        </div>
      )}
      <p className="mp-muted mp-small">Zielono, gdy zmiana idzie w stronę celu. Siła: najcięższa seria z ostatnich 4 tygodni przed każdą datą.</p>
    </>
  );
}

/* ---------- 52: moje cele ---------- */

export function GoalsScreen({ client, onBack }: Common) {
  const { data, today } = useProgress(client);
  const goals = client.goals ?? [];
  return (
    <>
      <ScreenTop onBack={onBack} right="Moje cele" />
      <h2 className="mp-title">Moje cele</h2>
      {goals.map((g) => {
        const p = goalProgress(g, data, today);
        const u = goalUnit(g);
        const shown = Math.abs(p.moved);
        return (
          <article key={g.id} className="mp-card mp-goal">
            <div className="mp-stall-head">
              <span className="mp-eyebrow">Cel · {goalKindLabel(g)}</span>
              <span className={`mp-pill mp-pill-${p.state === 'onTrack' || p.state === 'done' ? 'ok' : p.state === 'late' ? 'warn' : 'plain'}`}>{GOAL_STATE_LABEL[p.state]}</span>
            </div>
            <b className="mp-goal-title">{goalTitle(g)}</b>
            {p.current != null && (
              <div className="mp-goal-big">
                <b>
                  {p.moved < 0 ? '−' : p.moved > 0 ? '+' : ''}
                  {num(shown)}
                </b>
                <span>
                  z {num(Math.abs(p.total))}
                  {u ? ` ${u}` : ''}
                </span>
              </div>
            )}
            <Bar frac={p.frac} label={`Postęp celu: ${goalTitle(g)}`} />
            <div className="mp-goal-ends">
              <span>
                start <b>{goalValue(g, g.start)}</b>
              </span>
              <span>
                dziś <b>{goalValue(g, p.current)}</b>
              </span>
              <span>
                cel <b>{goalValue(g, g.target)}</b>
              </span>
            </div>
            {!g.hideForecast && (
              <p className="mp-note mp-small">
                <Rich text={goalForecastText(p, today)} />
              </p>
            )}
          </article>
        );
      })}
      {!goals.length && (
        <div className="mp-card">
          <b>Trener nie ustawił jeszcze celu z datą</b>
          <p className="mp-q-text">{client.goal ? `Twój cel opisany słowami: ${client.goal}.` : 'Cel z liczbą i terminem ustawia trener.'} Gdy trener doda liczbę i termin, zobaczysz tu pasek postępu i prognozę.</p>
        </div>
      )}
    </>
  );
}

/* ---------- 150: moja droga ---------- */

export function JourneyScreen({ client, onBack }: Common) {
  const { data, today } = useProgress(client);
  const first = firstDate(data);
  const yearAgo = addDays(today, -365);
  const hasYear = !!first && first <= addDays(yearAgo, 21);
  const then = hasYear ? yearAgo : (first ?? today);
  const rows = useMemo(() => agoRows(data.sessions, data.measurements, today, then), [data, today, then]);
  const st = useMemo(() => stones(data.sessions, data.measurements, today), [data, today]);
  const lift = useMemo(() => mainLifts(data.sessions, today, 1)[0] ?? null, [data.sessions, today]);
  const days = useMemo(() => (lift ? liftDays(data.sessions, lift) : []), [data.sessions, lift]);
  const pts = useMemo(() => liftPts(days), [days]);
  const fc = useMemo(() => forecast(pts, today), [pts, today]);
  const round = fc ? nextRound(fc.now) : null;
  const reach = fc && round ? whenReached(fc, round, today) : null;
  const recent = pts.filter((p) => p.x >= addDays(today, -91));
  return (
    <>
      <ScreenTop onBack={onBack} right="Moja droga" />
      <h2 className="mp-title">{togetherText(first, today)}</h2>
      {rows.length > 0 && (
        <div className="mp-card">
          <span className="mp-eyebrow">{hasYear ? 'Rok temu o tej porze' : `Na starcie, ${first ? dLong(first, true) : ''}`}</span>
          <div className="mp-ago">
            <div className="mp-ago-head">
              <span>{hasYear ? dLong(then, true) : 'wtedy'}</span>
              <span>dziś</span>
            </div>
            {rows.map((r) => (
              <div key={r.label} className="mp-ago-row">
                <span className="mp-ago-label">{r.label}</span>
                <span className="mp-muted">{r.then}</span>
                <b>{r.now}</b>
              </div>
            ))}
          </div>
        </div>
      )}
      {st.length > 1 && (
        <div className="mp-card">
          <span className="mp-eyebrow">Kamienie na drodze</span>
          <ol className="mp-road">
            {st.map((s, i) => (
              <li key={`${s.date}${s.title}${i}`} className={`mp-stone mp-stone-${s.kind}`}>
                <span className="mp-stone-when">{s.kind === 'now' ? 'dziś' : s.kind === 'future' ? s.when : `${dShort(s.date)}${s.date.slice(0, 4) !== today.slice(0, 4) ? ` ${s.date.slice(0, 4)}` : ''}`}</span>
                <span className="mp-stone-dot" aria-hidden="true" />
                <span className="mp-grow">
                  <b>{s.title}</b>
                  {s.sub && <span className="mp-muted mp-small">{s.sub}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {fc && lift && fc.perMonth > 0 ? (
        <div className="mp-card">
          <span className="mp-eyebrow">Jeśli utrzymasz to tempo</span>
          <b className="mp-goal-title">
            {lift}: około {kgPl(Math.round(fc.then / 2.5) * 2.5)} kg za 3 miesiące
          </b>
          <TrendChart
            pts={recent}
            forecast={{ x: fc.date, y: fc.then }}
            from={addDays(today, -91)}
            to={fc.date}
            dots={false}
            height={150}
            marks={[
              { x: today, y: fc.now, text: `dziś ${kgPl(fc.now)} kg`, pill: true },
              { x: fc.date, y: fc.then, text: `${dShort(fc.date)}: ok. ${kgPl(Math.round(fc.then / 2.5) * 2.5)} kg`, below: true },
            ]}
            label={`${lift}: ostatnie 3 miesiące i prognoza na kolejne 3`}
          />
          <p className="mp-muted mp-small">
            Tempo z ostatnich 3 miesięcy: {signedPl(Math.round(fc.perMonth * 10) / 10)} kg na miesiąc.{round && reach ? ` ${kgPl(round)} kg wypada około ${dLong(reach)}.` : ''} To szacunek, nie obietnica: im wyżej, tym wolniej rośnie.
          </p>
        </div>
      ) : (
        lift && (
          <div className="mp-card">
            <span className="mp-eyebrow">Co dalej</span>
            <p className="mp-q-text">Prognoza pojawi się, gdy w ostatnich 3 miesiącach {lift.toLowerCase()} będzie rosnąć na co najmniej trzech treningach.</p>
          </div>
        )
      )}
      {!rows.length && st.length <= 1 && (
        <div className="mp-card">
          <b>Droga dopiero się zaczyna</b>
          <p className="mp-q-text">Po kilku tygodniach treningów zobaczysz tu, skąd startujesz i dokąd zmierzasz.</p>
        </div>
      )}
      <p className="mp-muted mp-small">
        {data.sessions.length} {plural(data.sessions.length, 'trening', 'treningi', 'treningów')} zapisanych w aplikacji.
      </p>
    </>
  );
}
