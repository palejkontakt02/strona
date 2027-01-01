import { useMemo, useState } from 'react';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import { applyCut, canPair, cutGroups, minutesToEnd, pairable, proposeCut, remainingRows, restoreCut, rowName, SHORT_MINUTES, toMin, totalSec, type CutRow } from '../lib/shortTime';
import type { Run } from '../lib/run';
import '../styles/budowa7-a.css';

const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * „Mało czasu” (152): ile minut zostało, co robicie bez zmian, co na zmianę i co odpada. Każdą pozycję można zmienić.
 * Zmienia tylko trening w toku tej osoby (lib/shortTime.ts), plan zostaje.
 */
export function ShortTimeSheet({ name, run, visit, stars, onApply, onClose }: { name: string; run: Run; /** Umówiona wizyta: do podpowiedzi minut i napisu „koniec wizyty”. */ visit?: { date: string; time: string; duration?: number }; /** planExId ćwiczeń z gwiazdką w planie. */ stars: ReadonlySet<string>; onApply: (r: Run) => void; onClose: () => void }) {
  const [now] = useState(() => new Date());
  const full = useMemo(() => restoreCut(run), [run]);
  const plan = useMemo(() => remainingRows(full), [full]);
  const [min, setMin] = useState(() => run.cut?.min ?? minutesToEnd(now, visit));
  const [rows, setRows] = useState<CutRow[]>(() => proposeCut(full, min, stars));
  const [edit, setEdit] = useState(false);
  const pick = (m: number) => {
    setMin(m);
    setRows(proposeCut(full, m, stars));
  };
  const patch = (i: number, p: Partial<CutRow>) => setRows((cur) => cur.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const groups = cutGroups(full, rows);
  const planMin = toMin(totalSec(full, plan));
  const cutMin = toMin(groups.reduce((a, g) => a + g.sec, 0));
  const workOf = (r: CutRow) => Math.max(0, ...r.idx.map((k) => full.ex[k].sets.filter((s) => !s.done && !s.warmup).length));
  const same = rows.every((r) => r.keep && !r.pair && r.sets == null);
  const end = new Date(now.getTime() + min * 60000);
  // „koniec wizyty”, gdy wybrane minuty wypadają przy umówionym końcu (± 4 min, bo minuty są co 5)
  const visitEnd = visit ? new Date(new Date(`${visit.date}T${visit.time}:00`).getTime() + (visit.duration ?? 60) * 60000) : null;
  const atVisit = visitEnd && Math.abs(visitEnd.getTime() - end.getTime()) <= 4 * 60000;
  const h = (m: number) => ({ minHeight: Math.max(44, Math.min(120, m * 6)) });
  const meta = (r: CutRow) => (r.sets != null && r.sets < workOf(r) ? `${r.sets} z ${workOf(r)} serii` : '');

  return (
    <Sheet label="Mało czasu" onClose={onClose}>
      <div className="a7-short">
        <div className="a7-bar">
          <span>{name}</span>
          <span>{hm(now)}</span>
        </div>
        <h2 className="a7-disp">Mało czasu</h2>
        <div className="a7-min" role="radiogroup" aria-label="Ile minut zostało">
          {SHORT_MINUTES.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={m === min} className={m === min ? 'on' : ''} onClick={() => pick(m)}>
              {m}
            </button>
          ))}
          <em>minut</em>
        </div>
        {plan.length === 0 ? (
          <p className="muted">Wszystkie serie są już zrobione. Możesz zakończyć trening.</p>
        ) : edit ? (
          <ul className="a7-edit">
            {rows.map((r, i) => {
              const w = workOf(r);
              const n = Math.min(r.sets ?? w, w);
              const title = rowName(full, r);
              return (
                <li key={r.idx.join('-')} className={r.keep ? '' : 'off'}>
                  <b>{title}</b>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={r.keep ? `Odpuść: ${title}` : `Przywróć: ${title}`} onClick={() => patch(i, { keep: !r.keep, pair: false, sets: undefined })}>
                    {r.keep ? 'Odpuść' : 'Przywróć'}
                  </button>
                  {r.keep && (
                    <span className="a7-edit-tools">
                      {w > 1 && (
                        <span className="a7-step" role="group" aria-label={`Serie: ${title}`}>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={n <= 1} aria-label="Mniej serii" onClick={() => patch(i, { sets: n - 1 })}>
                            <Icon name="minus" size={16} />
                          </button>
                          <b>
                            {n} z {w}
                          </b>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={n >= w} aria-label="Więcej serii" onClick={() => patch(i, { sets: n + 1 >= w ? undefined : n + 1 })}>
                            <Icon name="plus" size={16} />
                          </button>
                        </span>
                      )}
                      {canPair(full, r) && (r.pair || pairable(full, rows, i)) && (
                        <button type="button" className={`chip ${r.pair ? 'active' : ''}`} aria-pressed={r.pair} onClick={() => patch(i, { pair: !r.pair })}>
                          na zmianę z poprzednim
                        </button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="a7-cols">
            <span className="a7-cols-h">W planie, {planMin} min</span>
            <span className="a7-cols-h b">Propozycja, {cutMin} min</span>
            <div className="a7-col">
              {cutGroups(full, plan).map((g) => (
                <div key={g.rows[0]} className="a7-blk" style={h(toMin(g.sec))}>
                  <b>{rowName(full, plan[g.rows[0]])}</b>
                  {toMin(g.sec)} min
                </div>
              ))}
            </div>
            <div className="a7-col">
              {groups.map((g) => {
                const paired = g.rows.length > 1;
                const m = [...new Set(g.rows.map((i) => meta(rows[i])).filter(Boolean))].join(', ');
                return (
                  <div key={g.rows[0]} className="a7-blk k" style={h(toMin(g.sec))}>
                    {g.rows.map((i, j) => (
                      <b key={i}>
                        {j ? '+ ' : ''}
                        {rowName(full, rows[i])}
                      </b>
                    ))}
                    {[paired ? 'na zmianę' : m ? '' : 'bez zmian', m, `${toMin(g.sec)} min`].filter(Boolean).join(', ')}
                  </div>
                );
              })}
              <div className="a7-endline">
                <Icon name="calendar" size={16} /> {atVisit ? `${hm(visitEnd)}, koniec wizyty` : `${hm(end)}, koniec`}
              </div>
              {rows.map((r, i) =>
                r.keep ? null : (
                  <button key={i} type="button" className="a7-drop" aria-label={`Przywróć: ${rowName(full, r)}`} onClick={() => patch(i, { keep: true, pair: false, sets: undefined })}>
                    <s>{rowName(full, r)}</s>
                    <Icon name="plus" size={18} />
                  </button>
                ),
              )}
            </div>
          </div>
        )}
        {plan.length > 0 && cutMin > min && <p className="small warn-text">To ok. {cutMin} min, więcej niż {min}. Odpuść coś jeszcze albo zmniejsz liczbę serii.</p>}
        {plan.length > 0 && <p className="muted small">Zmiana dotyczy tylko dzisiejszej wizyty. Plan na kolejne tygodnie zostaje.</p>}
        {plan.length > 0 && (
          <div className="a7-two">
            <button type="button" className="btn btn-secondary" onClick={() => setEdit(!edit)}>
              {edit ? 'Pokaż podział' : 'Popraw'}
            </button>
            <button type="button" className="btn btn-primary" disabled={!groups.length} onClick={() => onApply(same ? full : applyCut(run, rows, min))}>
              Zastosuj
            </button>
          </div>
        )}
        {run.cut && (
          <button type="button" className="btn btn-ghost btn-block" onClick={() => onApply(full)}>
            Przywróć pełny trening
          </button>
        )}
      </div>
    </Sheet>
  );
}
