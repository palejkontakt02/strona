import { useState } from 'react';
import { Icon } from './ui';
import { addBreak, clock, DAY_FULL, DAY_KEYS, DAY_SHORT, dayProblem, hoursLabel, MAX_SPANS, spanLabel, spanPos, weekAxis, weekMinutes, type WorkSpan, type WorkWeek } from '../lib/workWeek';
import '../styles/dzien-trenera.css';

/** Obrazek tygodnia: wiersz na dzień, czarny pasek = praca, przerwa = dziura. Dotknięcie dnia otwiera jego godziny pod spodem. */
export function WorkWeekEditor({ week, onChange }: { week: WorkWeek; onChange: (w: WorkWeek) => void }) {
  const [day, setDay] = useState<string>(() => DAY_KEYS.find((k) => week[k]?.length) ?? '1');
  const axis = weekAxis(week);
  const ticks: number[] = [];
  for (let h = axis.from; h <= axis.to; h += 4) ticks.push(h);
  const spans = week[day] ?? [];
  const i = DAY_KEYS.indexOf(day as (typeof DAY_KEYS)[number]);
  const set = (next: WorkSpan[]) => onChange({ ...week, [day]: next });
  const edit = (n: number, p: Partial<WorkSpan>) => set(spans.map((s, j) => (j === n ? { ...s, ...p } : s)));
  const broken = addBreak(spans);
  const problem = dayProblem(spans);
  // ten sam dzień wczoraj / poprzedni z godzinami: najczęściej różni się tylko jednym szczegółem
  const prev = [...DAY_KEYS].slice(0, i).reverse().find((k) => week[k]?.length);
  const total = weekMinutes(Object.fromEntries(Object.entries(week).filter(([, s]) => !dayProblem(s))));
  return (
    <div className="ww">
      <div className="ww-axis" aria-hidden>
        {ticks.map((h) => (
          <span key={h} style={{ left: `${((h - axis.from) / (axis.to - axis.from)) * 100}%` }}>
            {h}
          </span>
        ))}
      </div>
      <div role="group" aria-label="Dni tygodnia">
        {DAY_KEYS.map((k, n) => {
          const s = week[k] ?? [];
          return (
            <button key={k} type="button" className={`ww-row ${k === day ? 'is-on' : ''}`} aria-pressed={k === day} aria-label={`${DAY_FULL[n]}: ${s.length ? s.map((x) => `${clock(x.from)}–${clock(x.to)}`).join(' i ') : 'wolne'}`} onClick={() => setDay(k)}>
              <span className="ww-day">{DAY_SHORT[n]}</span>
              <span className="ww-lane">
                {s.length === 0 && <span className="ww-off">wolne</span>}
                {s.map((x, j) => {
                  const p = spanPos(x, axis);
                  return p.width > 0 ? (
                    <span key={j} className="ww-bar" style={{ left: `${p.left}%`, width: `${p.width}%` }}>
                      <span>{spanLabel(x)}</span>
                    </span>
                  ) : null;
                })}
              </span>
            </button>
          );
        })}
      </div>
      <div className="ww-sum">
        <span>W tygodniu</span>
        <b>{hoursLabel(total)}</b>
      </div>
      <div className="ww-card" key={day}>
        <div className="ww-card-head">
          <b>{DAY_FULL[i]}</b>
          {spans.length > 0 && spans.length < MAX_SPANS && broken && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => set(broken)}>
              <Icon name="plus" size={14} /> {spans.length === 1 ? 'przerwa' : 'druga przerwa'}
            </button>
          )}
        </div>
        {spans.length === 0 ? (
          <div className="ww-acts">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => set([{ from: '08:00', to: '16:00' }])}>
              Pracuję w ten dzień
            </button>
            {prev && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set(week[prev].map((s) => ({ ...s })))}>
                Jak {['', 'w poniedziałek', 'we wtorek', 'w środę', 'w czwartek', 'w piątek', 'w sobotę', 'w niedzielę'][Number(prev)]}
              </button>
            )}
          </div>
        ) : (
          <>
            {spans.map((s, n) => (
              <div key={n}>
                {n > 0 && <div className="ww-break">przerwa</div>}
                <div className="ww-span">
                  <input className="input" type="time" step={900} value={s.from} aria-label={`${DAY_FULL[i]}, część ${n + 1}: od`} onChange={(e) => edit(n, { from: e.target.value })} />
                  <span aria-hidden>–</span>
                  <input className="input" type="time" step={900} value={s.to} aria-label={`${DAY_FULL[i]}, część ${n + 1}: do`} onChange={(e) => edit(n, { to: e.target.value })} />
                  {spans.length > 1 && (
                    <button type="button" className="icon-btn" aria-label={`Usuń część ${clock(s.from)}–${clock(s.to)}`} onClick={() => set(spans.filter((_, j) => j !== n))}>
                      <Icon name="x" size={16} />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => set([])}>
              Ten dzień mam wolny
            </button>
          </>
        )}
        {problem && (
          <p className="small danger-text" role="alert">
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}
