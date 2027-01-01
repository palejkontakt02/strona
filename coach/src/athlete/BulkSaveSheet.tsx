import { useState, type CSSProperties } from 'react';
import { Sheet } from '../components/Sheet';
import { plural } from '../format';
import { applyBulk, bulkCount, bulkRows, cellKey, changeText, type BulkCell, type BulkEdits } from '../lib/bulkSave';
import { parseDur } from '../lib/running';
import { num, secOf, sidesOf, sumReps } from '../lib/parse';
import type { Run, RunExercise } from '../lib/run';
import '../styles/budowa7-a.css';

const comma = (v: string) => v.trim().replace('.', ',');

/** „80 × 5”, „40 s”, „20 min”, „12 powt.”. */
function cellText(e: RunExercise, c: BulkCell, dist?: string): string {
  if (e.cardio) return [c.reps && (/:/.test(c.reps) ? c.reps : `${comma(c.reps)} min`), dist && (/[a-z]/i.test(dist) ? dist : `${comma(dist)} km`)].filter(Boolean).join(' · ');
  const r = e.sets[c.i].unit === 's' ? `${c.reps} s` : c.reps;
  if (c.load.trim()) return `${comma(c.load)} × ${r}`;
  return e.sets[c.i].unit === 's' ? r : `${c.reps} powt.`;
}

/** Czy poprawka ma sens (null = tak): te same zasady co przy zaliczaniu pojedynczej serii. */
function problem(e: RunExercise, c: BulkCell): string | null {
  if (c.load.trim() && (num(c.load) == null || (num(c.load) ?? 0) < 0 || (num(c.load) ?? 0) > 500)) return 'Ciężar: sama liczba, od 0 do 500 kg.';
  if (!c.reps.trim()) return null;
  if (e.cardio) return parseDur(c.reps) == null ? 'Czas: minuty albo m:ss.' : null;
  if (e.sets[c.i].unit === 's') return !sidesOf(c.reps) && !secOf(c.reps) ? 'Czas: sekundy albo m:ss.' : null;
  const n = sumReps(c.reps) ?? 0;
  return !/\d/.test(c.reps) || n === 0 || n > 1000 ? 'Powtórzenia: liczba od 1.' : null;
}

/**
 * „Wszystko zgodnie z planem” (159): tabela wszystkich serii do zapisania naraz. Trener dotyka tylko tych, które poszły
 * inaczej. Zapis dostaje dopisek „zapisane zbiorczo” (lib/bulkSave.ts).
 */
export function BulkSaveSheet({ run, title, onSave, onClose }: { run: Run; title: string; onSave: (next: Run, sets: number) => void; onClose: () => void }) {
  const [edits, setEdits] = useState<BulkEdits>({});
  const [open, setOpen] = useState<string | null>(null);
  const rows = bulkRows(run, edits);
  const n = bulkCount(run, edits);
  const all = n.asPlan + n.changed;
  const cols = Math.min(6, Math.max(1, ...rows.map((r) => r.cells.length)));
  const changes = rows.flatMap((r) => r.cells.filter((c) => c.was && !c.empty).map((c) => changeText(c, run.ex[r.k].sets[c.i].unit === 's')));
  const bad = rows.flatMap((r) => r.cells.filter((c) => c.was).map((c) => problem(run.ex[r.k], c))).find(Boolean);
  const set = (key: string, p: { load?: string; reps?: string }) => setEdits((cur) => ({ ...cur, [key]: { ...cur[key], ...p } }));
  return (
    <Sheet label="Wszystko zgodnie z planem" onClose={onClose}>
      <div className="a7-bulk">
        <div className="a7-bar">
          <span>{title}</span>
        </div>
        <div className="a7-bulk-top" aria-live="polite">
          <div>
            <span className="a7-disp">{n.asPlan}</span>
            <p>
              {plural(n.asPlan, 'seria', 'serie', 'serii')}
              <br />
              jak w planie
            </p>
          </div>
          {n.changed > 0 && (
            <div>
              <span className="a7-disp">{n.changed}</span>
              <p>
                inaczej,
                <br />
                {changes.length === 1 ? changes[0] : plural(n.changed, 'seria', 'serie', 'serii')}
              </p>
            </div>
          )}
        </div>
        <div className="a7-tbl">
          <div className="a7-tr hd">
            <b>Ciężar w kg × powtórzenia</b>
            <div className="a7-cells" style={{ '--n': cols } as CSSProperties} aria-hidden="true">
              {Array.from({ length: cols }, (_, i) => (
                <span key={i}>{i + 1}</span>
              ))}
            </div>
          </div>
          {rows.map((r) => {
            const e = run.ex[r.k];
            const sel = r.cells.find((c) => cellKey(c.k, c.i) === open);
            return (
              <div key={r.k} className="a7-tr">
                <b>{r.name}</b>
                <div className="a7-cells" style={{ '--n': cols } as CSSProperties}>
                  {r.cells.map((c) => {
                    const key = cellKey(c.k, c.i);
                    const txt = c.empty ? 'wpisz' : cellText(e, c, e.sets[c.i].dist);
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`a7-cell ${c.was ? 'x' : ''} ${c.empty ? 'empty' : ''} ${open === key ? 'sel' : ''}`}
                        disabled={c.done}
                        aria-expanded={open === key}
                        aria-label={`${r.name}, seria ${c.n}: ${c.empty ? 'brak wyniku, dotknij, żeby wpisać' : txt}${c.done ? ', zapisana wcześniej' : ''}`}
                        onClick={() => setOpen(open === key ? null : key)}
                      >
                        {txt}
                        {c.was && !c.empty && <s>{comma(c.was.reps) !== comma(c.reps) ? c.was.reps : comma(c.was.load)}</s>}
                        {c.done && <span aria-hidden="true">✓</span>}
                      </button>
                    );
                  })}
                </div>
                {sel && (
                  <div className="a7-fix">
                    {!e.cardio && (
                      <label>
                        kg
                        <input className="input" inputMode="decimal" value={comma(sel.load)} onChange={(x) => set(open!, { load: x.target.value })} aria-label={`Ciężar, ${r.name}, seria ${sel.n}`} />
                      </label>
                    )}
                    <label>
                      {e.cardio ? 'czas (min)' : e.sets[sel.i].unit === 's' ? 'sekundy' : 'powtórzenia'}
                      <input className="input" inputMode="text" autoFocus value={sel.reps} onChange={(x) => set(open!, { reps: x.target.value })} aria-label={`${e.sets[sel.i].unit === 's' ? 'Czas' : 'Powtórzenia'}, ${r.name}, seria ${sel.n}`} />
                    </label>
                    {sel.was && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          setEdits((cur) => {
                            const x = { ...cur };
                            delete x[open!];
                            return x;
                          })
                        }
                      >
                        Jak w planie
                      </button>
                    )}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(null)}>
                      Gotowe
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {(n.before > 0 || n.empty > 0) && (
          <p className="muted small">
            {[
              n.before > 0 && `Zapisane wcześniej: ${n.before} ${plural(n.before, 'seria', 'serie', 'serii')} (✓), bez zmian.`,
              n.empty > 0 && `Bez wyniku: ${n.empty} ${plural(n.empty, 'seria', 'serie', 'serii')}. Wpisz wynik albo zostaną niezaliczone.`,
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        )}
        <div className="a7-bulk-foot">
          <p className={bad ? 'small warn-text' : 'muted small'}>{bad ?? 'Dotknij serii, która poszła inaczej.'}</p>
          <button type="button" className="btn btn-primary" disabled={!all || !!bad} onClick={() => onSave(applyBulk(run, edits), all)}>
            Zapisz {all} {plural(all, 'serię', 'serie', 'serii')}
          </button>
        </div>
        <p className="muted small">Trening dostanie dopisek „zapisane zbiorczo”.</p>
      </div>
    </Sheet>
  );
}
