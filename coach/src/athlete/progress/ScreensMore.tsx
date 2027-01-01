/** Podekrany: regularność (145), odznaki (48), raport miesiąca od trenera (149, strona podopiecznego). */
import { useMemo, useState } from 'react';
import type { Client } from '../../domain';
import { plural } from '../../format';
import { absentWeek } from '../../lib/absence';
import { badges } from '../../lib/badges';
import { addDays, localDay } from '../../lib/dates';
import { monthTitle, monthWeights, type MonthReport } from '../../lib/monthReport';
import { signedPl } from '../../lib/progressBase';
import { attendance, mostMissed, quarterGrid, weekRun, yearGrid, type DayState, type YearWeekState } from '../../lib/regularity';
import { weekStreak } from '../../lib/weekStreak';
import { Bar, dLong, dShort, Medal, Pick, ScreenTop } from './parts';
import { TrendChart } from './TrendChart';
import { useProgress } from './useProgress';

interface Common {
  client: Client;
  onBack: () => void;
}

const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const DAYS = ['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'];
const DAY_WORD: Record<DayState, string> = { done: 'trening zrobiony', missed: 'trening opuszczony', absent: 'zgłoszona przerwa', planned: 'trening w planie', none: 'dzień bez planu', future: '' };
const WEEK_WORD: Record<YearWeekState, string> = { full: 'pełny tydzień', part: 'tydzień niepełny', none: 'tydzień bez treningu', absent: 'zgłoszona przerwa', before: 'przed startem' };

/* ---------- 145: regularność ---------- */

export function RegularityScreen({ client, onBack }: Common) {
  const { data, today } = useProgress(client);
  const [view, setView] = useState<'q' | 'y'>('q');
  const abs = client.absences;
  const run = useMemo(() => weekRun(data.sessions, today, abs), [data.sessions, today, abs]);
  const grid = useMemo(() => quarterGrid(data.plans, data.sessions, today, abs), [data, today, abs]);
  const cells = useMemo(() => weekStreak(data.plans, data.sessions, today, abs?.length ? absentWeek(abs) : undefined, 60, data.liveGoal ?? 0).cells, [data, today, abs]);
  const year = useMemo(() => yearGrid(cells, today, abs), [cells, today, abs]);
  const att = useMemo(() => attendance(cells, grid.from, today), [cells, grid.from, today]);
  const missed = useMemo(() => mostMissed(data.plans, data.sessions, grid.from, today, abs), [data, grid.from, today, abs]);
  const absDays = grid.weeks.flat().filter((d) => d.state === 'absent').length;
  const lastAbs = [...(abs ?? [])].filter((a) => a.from <= today && a.to >= grid.from).sort((a, b) => b.from.localeCompare(a.from))[0];
  return (
    <>
      <ScreenTop onBack={onBack} right="Regularność" />
      <h2 className="mp-title">Regularność</h2>
      <Pick
        options={[
          ['q', 'kwartał'],
          ['y', 'rok'],
        ]}
        value={view}
        onChange={setView}
        label="Okres"
      />
      {view === 'q' ? (
        <>
          <div className="mp-card mp-runs">
            <div>
              <span className="mp-eyebrow">Seria teraz</span>
              <b className="mp-run-num">
                {run.current} <small>tyg.</small>
              </b>
              <span className="mp-muted mp-small">{run.currentFrom ? `od ${dLong(run.currentFrom)}` : 'zacznie się od najbliższego treningu'}</span>
            </div>
            <div>
              <span className="mp-eyebrow">Najdłuższa</span>
              <b className="mp-run-num">
                {run.longest} <small>tyg.</small>
              </b>
              <span className="mp-muted mp-small">{run.longest > 0 && run.longest === run.current ? 'trwa teraz' : run.longestFrom && run.longestTo ? `${dShort(run.longestFrom)} – ${dShort(addDays(run.longestTo, 6))}` : 'jeszcze przed Tobą'}</span>
            </div>
          </div>
          <div className="mp-card">
            <div className="mp-cal" role="img" aria-label={`Kalendarz treningów od ${dLong(grid.from)} do ${dLong(grid.to)}: ${att.done} z ${att.planned} treningów`}>
              <div className="mp-cal-months" style={{ gridTemplateColumns: `22px repeat(${grid.weeks.length}, 1fr)` }}>
                <span />
                {grid.weeks.map((_w, i) => {
                  const m = grid.months.find((x) => x.col === i);
                  return <span key={i}>{m ? MONTHS[m.month - 1] : ''}</span>;
                })}
              </div>
              {DAYS.map((d, row) => (
                <div key={d} className="mp-cal-row" style={{ gridTemplateColumns: `22px repeat(${grid.weeks.length}, 1fr)` }}>
                  <span className="mp-cal-day">{row % 2 === 0 ? d : ''}</span>
                  {grid.weeks.map((w) => (
                    <i key={w[row].date} className={`mp-day mp-day-${w[row].state}${w[row].date === today ? ' is-today' : ''}`} title={w[row].state === 'future' ? undefined : `${dShort(w[row].date)}: ${DAY_WORD[w[row].state]}`} />
                  ))}
                </div>
              ))}
            </div>
            <ul className="mp-legend">
              <li>
                <i className="mp-day mp-day-done" /> trening
              </li>
              <li>
                <i className="mp-day mp-day-missed" /> opuszczony
              </li>
              <li>
                <i className="mp-day mp-day-absent" /> zgłoszona przerwa
              </li>
            </ul>
          </div>
          <div className="mp-stats">
            <div>
              <b>{att.pct == null ? 'brak' : `${att.done} z ${att.planned}`}</b>
              <span>treningów</span>
            </div>
            <div>
              <b>{missed ? missed.name : 'żaden'}</b>
              <span>najczęściej wypada</span>
            </div>
            <div>
              <b>
                {absDays} {plural(absDays, 'dzień', 'dni', 'dni')}
              </b>
              <span>przerwy</span>
            </div>
          </div>
          {lastAbs && run.bridged.length > 0 && (
            <p className="mp-note mp-small">
              <b>Seria trwa mimo przerwy.</b> Zgłoszona nieobecność ({dShort(lastAbs.from)} – {dShort(lastAbs.to)}) nie zrywa serii tygodni.
            </p>
          )}
        </>
      ) : (
        <>
          <div className="mp-card">
            <span className="mp-eyebrow">52 tygodnie, każdy kwadrat to tydzień</span>
            <div className="mp-year" role="img" aria-label={`Ostatnie 52 tygodnie: ${year.full} pełnych z ${year.counted}`}>
              {year.rows.map((r, i) => (
                <div key={i} className="mp-year-row">
                  {r.map((w) => (
                    <i key={w.monday} className={`mp-wk mp-wk-${w.state}`} title={`tydzień od ${dShort(w.monday)}: ${WEEK_WORD[w.state]}`} />
                  ))}
                </div>
              ))}
            </div>
            <ul className="mp-legend">
              <li>
                <i className="mp-wk mp-wk-full" /> pełny
              </li>
              <li>
                <i className="mp-wk mp-wk-part" /> niepełny
              </li>
              <li>
                <i className="mp-wk mp-wk-none" /> bez treningu
              </li>
              <li>
                <i className="mp-wk mp-wk-absent" /> przerwa
              </li>
            </ul>
          </div>
          <div className="mp-stats mp-stats-2">
            <div>
              <b>
                {year.full} z {year.counted}
              </b>
              <span>pełnych tygodni</span>
            </div>
            <div>
              <b>{year.empty}</b>
              <span>bez treningu</span>
            </div>
          </div>
          <p className="mp-muted mp-small">Pełny tydzień to wszystkie treningi z planu. Tygodnie sprzed pierwszego treningu i zgłoszone przerwy się nie liczą.</p>
        </>
      )}
    </>
  );
}

/* ---------- 48: odznaki ---------- */

export function BadgesScreen({ client, onBack }: Common) {
  const { data, today } = useProgress(client);
  const b = useMemo(() => badges(data.sessions, today, client.absences), [data.sessions, today, client.absences]);
  return (
    <>
      <ScreenTop onBack={onBack} right="Odznaki" />
      <h2 className="mp-title">Odznaki</h2>
      <div className="mp-card">
        <div className="mp-stall-head">
          <span className="mp-eyebrow">Zdobyte</span>
          <span className="mp-muted mp-small">
            {b.earned.length} z {b.total}
          </span>
        </div>
        {b.earned.length ? (
          <ul className="mp-medals">
            {b.earned.map((x) => (
              <li key={x.id}>
                <Medal badge={x} />
                <b>{x.title}</b>
                <span className="mp-muted mp-small">{x.earned ? dShort(x.earned) : ''}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mp-q-text">Pierwsza odznaka przyjdzie po 10 treningach albo po 4 tygodniach z rzędu.</p>
        )}
      </div>
      {b.next.length > 0 && (
        <div className="mp-card">
          <span className="mp-eyebrow">Następne</span>
          <ul className="mp-rows">
            {b.next.map((x) => (
              <li key={x.id} className="mp-nextbadge">
                <Medal badge={x} />
                <span className="mp-grow">
                  <b>{x.title}</b>
                  <span className="mp-muted mp-small">{x.left}</span>
                  {x.frac != null && <Bar frac={x.frac} label={x.title} />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mp-muted mp-small">Odznaki są za kamienie milowe: liczbę treningów, tygodnie z rzędu i okrągłe ciężary. Zgłoszona przerwa nie zrywa serii tygodni.</p>
    </>
  );
}

/* ---------- 149: raport miesiąca (podopieczny) ---------- */

export function ReportScreen({ client, onBack, report, read, onRead, onReply }: Common & { report: MonthReport; read: boolean; onRead: () => void; onReply: () => void }) {
  const { data } = useProgress(client);
  const w = useMemo(() => monthWeights(data, report.id), [data, report.id]);
  const first = client.name.trim().split(/\s+/)[0];
  const nextYm = (() => {
    const [y, m] = report.id.split('-').map(Number);
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  })();
  return (
    <ReportPage
      top={<ScreenTop onBack={onBack} right="Raport od trenera" />}
      report={report}
      firstName={first}
      weights={w.pts}
      nextYm={nextYm}
      foot={
        <div className="mp-two">
          <button type="button" className="btn btn-secondary" onClick={onReply}>
            Odpisz
          </button>
          <button type="button" className="btn btn-primary" onClick={onRead} disabled={read}>
            {read ? 'Przeczytane' : 'Oznacz jako przeczytane'}
          </button>
        </div>
      }
    />
  );
}

/** Strona raportu: ta sama u podopiecznego i w podglądzie u trenera. */
export function ReportPage({ top, report, firstName, weights, nextYm, foot }: { top?: React.ReactNode; report: MonthReport; firstName: string; weights: { x: string; y: number }[]; nextYm: string; foot?: React.ReactNode }) {
  return (
    <>
      {top}
      <span className="mp-eyebrow mp-up">{monthTitle(report.id)}</span>
      <h2 className="mp-title">Twój miesiąc, {firstName}</h2>
      {report.picks.length > 0 && (
        <div className="mp-card">
          <span className="mp-eyebrow">{report.picks.length === 3 ? 'Trzy najważniejsze zmiany' : 'Najważniejsze zmiany'}</span>
          <ol className="mp-picks">
            {report.picks.map((p, i) => (
              <li key={p.title}>
                <span className="mp-pick-n" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="mp-grow">
                  <b>{p.title}</b>
                  {p.sub && <span className="mp-small">{p.sub}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {weights.length > 1 && (
        <div className="mp-card">
          <div className="mp-stall-head">
            <span className="mp-eyebrow">Masa ciała w miesiącu</span>
            {report.weightDelta != null && <b>{signedPl(report.weightDelta)} kg</b>}
          </div>
          <TrendChart
            pts={weights}
            height={130}
            marks={[
              { x: weights[0].x, y: weights[0].y, text: weights[0].y.toLocaleString('pl-PL') },
              { x: weights[weights.length - 1].x, y: weights[weights.length - 1].y, text: weights[weights.length - 1].y.toLocaleString('pl-PL') },
            ]}
            label={`Masa ciała: ${monthTitle(report.id)}`}
          />
        </div>
      )}
      {report.note && (
        <div className="mp-card">
          <span className="mp-eyebrow">Od trenera</span>
          <p className="mp-quote">{report.note}</p>
          <p className="mp-sign">
            {report.by ? `${report.by} · ` : ''}
            {dLong(localDay(report.sentAt))}
          </p>
        </div>
      )}
      {report.plan.length > 0 && (
        <div className="mp-card">
          <span className="mp-eyebrow">Plan na {monthNameAcc(nextYm)}</span>
          <div className="mp-kvs">
            {report.plan.map((r) => (
              <div key={r.label} className="mp-kv">
                <span>{r.label}</span>
                <b>{r.value}</b>
              </div>
            ))}
          </div>
        </div>
      )}
      {foot}
    </>
  );
}

const ACC = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
export const monthNameAcc = (ym: string) => ACC[Number(ym.slice(5, 7)) - 1];
