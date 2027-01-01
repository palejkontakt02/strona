import { useState } from 'react';
import type { PlanWorkout, RunProfile } from '../../domain';
import { plural } from '../../format';
import { timeFixes, workoutTime, type TimeFix } from '../../lib/planTime';
import { Icon } from '../ui';
import '../../styles/plan-b7.css';

const OPEN = 'fitowa-pe-time';
const minW = (n: number) => `${n} ${plural(n, 'minuta', 'minuty', 'minut')}`;

/**
 * „Ile potrwa ten trening”: liczba przy nazwie i linijka z kawałkiem na każde ćwiczenie; kreska to koniec wizyty.
 * Podpowiedzi skrócenia naprawdę zmieniają plan (z „Cofnij”).
 */
export function WorkoutTime({ workout, factor, from, visit, run, onFix }: { workout: PlanWorkout; factor: number; /** Z ilu zapisanych treningów jest poprawka. */ from: number; /** Długość wizyty; null: trening bez wizyty (szablon). */ visit: number | null; run?: RunProfile; onFix: (f: TimeFix) => void }) {
  const [open, setOpenState] = useState(() => {
    try {
      return localStorage.getItem(OPEN) === '1';
    } catch {
      return false;
    }
  });
  const setOpen = (v: boolean) => {
    setOpenState(v);
    try {
      localStorage.setItem(OPEN, v ? '1' : '0');
    } catch {
      // tylko w pamięci
    }
  };
  const t = workoutTime(workout, factor, run);
  if (!t) return null;
  const over = visit == null ? 0 : t.min - visit;
  const scale = Math.max(t.min, visit ?? 0);
  const top = [...t.rows].sort((a, b) => b.min - a.min)[0];
  const fixes = over > 0 ? timeFixes(workout, factor, run) : [];
  let sum = 0;
  return (
    <div className="p7 p7-time">
      <button type="button" className="p7-time-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b className="p7-time-n">{t.min}</b>
        <span>
          około {t.min === 1 ? 'minuty' : 'minut'}
          {over > 0 ? <b className="is-over">o {over} za długo</b> : <small>{from ? `z ${from} ${from === 1 ? 'zapisanego treningu' : 'zapisanych treningów'}` : 'z serii i przerw'}</small>}
        </span>
        <Icon name={open ? 'chevD' : 'chevR'} size={18} />
      </button>
      <div className="p7-rul" role="img" aria-label={`Czas ćwiczeń: ${t.rows.map((r) => `${r.name} ${minW(r.min)}`).join(', ')}${visit != null ? `. Koniec wizyty po ${minW(visit)}` : ''}`}>
        <div className="p7-rul-sg">
          {t.rows.map((r, i) => {
            const start = sum;
            sum += r.min;
            return (
              <i key={r.id} className={`${r.id === top.id ? 'is-max' : ''} ${visit != null && start >= visit ? 'is-ov' : ''}`} style={{ width: `${(r.min / scale) * 100}%`, ['--i' as string]: i }} title={`${r.name}: ${minW(r.min)}`}>
                {r.min / scale > 0.06 ? r.min : ''}
              </i>
            );
          })}
        </div>
        {visit != null && (
          <>
            <u style={{ left: `${(visit / scale) * 100}%` }} />
            <span style={{ right: `${100 - (visit / scale) * 100}%` }}>koniec wizyty, {visit} min</span>
          </>
        )}
      </div>
      {open && (
        <div className="p7-sl">
          {t.rows.map((r) => (
            <div key={r.id}>
              <b>{r.name}</b>
              <span>{r.desc}</span>
              <em>{r.min} min</em>
            </div>
          ))}
        </div>
      )}
      {(open || over > 0) && t.rows.length > 1 && (
        <div className="p7-fix">
          <p>
            <b>Najwięcej zabiera {top.name}</b>
            {top.restMin > 0 ? `${top.restMin} z ${minW(top.min)} to przerwy` : minW(top.min)}
          </p>
          {fixes.length > 0 && (
            <div className="chips">
              {fixes.map((f) => (
                <button key={f.kind} type="button" className="chip" onClick={() => onFix(f)}>
                  {f.label} <b>−{f.save} min</b>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
