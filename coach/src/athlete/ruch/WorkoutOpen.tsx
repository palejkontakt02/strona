import { useCallback, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/ui';
import { useDialog } from '../../components/useDialog';
import type { PlanWorkout } from '../../domain';
import { workoutLetter } from '../../lib/workoutLetter';
import { exerciseSummary } from '../../lib/plan';
import { isTimed } from '../../lib/run';
import { commaNum } from '../../lib/playerView';
import '../../styles/budowa7-g.css';
import { calm, EASE } from './motion';

/** „5 × 5” i „85 kg” do wiersza ćwiczenia; to, czego plan nie podaje, zostaje puste. */
function rowOf(e: PlanWorkout['exercises'][number]): { sets: string; load: string } {
  const s = exerciseSummary(e.groups);
  const spec = e.groups.find((g) => g.type !== 'Rozgrzewka')?.load?.trim() ?? '';
  const unit = isTimed(e) && /^\d+$/.test(s.reps) ? ' s' : '';
  return {
    sets: s.reps ? `${s.sets} × ${s.reps}${unit}` : s.sets,
    load: /^\d+([.,]\d+)?$/.test(spec) ? `${commaNum(spec)} kg` : commaNum(spec),
  };
}

/**
 * 228: karta „Dziś” rozwija się w trening. Rośnie z miejsca, w którym leży; zamknięcie zwija ją z powrotem.
 * `from`: karta na ekranie (jej położenie mierzymy przy otwarciu i przy zamknięciu).
 */
export function WorkoutOpen({ workout, meta, from, changed, startLabel, onStart, onTable, onClose }: { workout: PlanWorkout; meta: string; from: () => HTMLElement | null; changed?: ReadonlySet<string>; startLabel: string; onStart: () => void; /** Pełna tabela planu z ostatnim wynikiem. */ onTable: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const { letter, title } = workoutLetter(workout.name || 'Trening');
  const list = workout.exercises.filter((e) => e.name);
  const run = useCallback((back: boolean): Animation | null => {
    const el = ref.current;
    const card = from()?.getBoundingClientRect();
    if (!el || !card || !card.width || calm()) return null;
    const box = el.getBoundingClientRect();
    const t = { duration: back ? 320 : 560, easing: EASE, fill: 'both' as const, direction: (back ? 'reverse' : 'normal') as PlaybackDirection };
    const bg = el.querySelector<HTMLElement>('.g7-open-bg')!;
    const main = bg.animate([{ transform: `translate(${card.left - box.left}px, ${card.top - box.top}px) scale(${card.width / box.width}, ${card.height / box.height})` }, { transform: 'none' }], t);
    // litera i nazwa jadą ze swojego miejsca na karcie
    const src = from()?.querySelector<HTMLElement>('.today-name')?.getBoundingClientRect();
    const head = el.querySelector<HTMLElement>('.g7-open-head');
    if (src && head) {
      const to = head.getBoundingClientRect();
      head.animate([{ transform: `translate(${src.left - to.left}px, ${src.top - to.top}px) scale(${Math.min(1, src.height / Math.max(1, to.height))})` }, { transform: 'none' }], t);
    }
    el.querySelectorAll<HTMLElement>('.g7-open-in').forEach((x, i) => x.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], back ? { ...t, duration: 140 } : { duration: 260, delay: 180 + Math.min(i, 8) * 40, easing: EASE, fill: 'both' }));
    return main;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    run(false);
  }, [run]);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const a = run(true);
    if (!a) return onClose();
    a.onfinish = onClose;
  };
  useDialog(ref, close, '.g7-open-go');
  return createPortal(
    <div ref={ref} className="g7-full g7-open" role="dialog" aria-modal="true" aria-label={workout.name} tabIndex={-1}>
      <div className="g7-open-bg" aria-hidden="true" />
      <div className="g7-open-scroll">
        <button type="button" className="icon-btn g7-open-x g7-open-in" aria-label="Zamknij" onClick={close}>
          <Icon name="x" />
        </button>
        <div className={`g7-open-head ${letter ? '' : 'no-letter'}`}>
          {letter && <span className="g7-num g7-open-letter">{letter}</span>}
          <h2>{title}</h2>
        </div>
        <p className="g7-open-meta g7-open-in">{meta}</p>
        {workout.warmup && workout.warmup.items.length > 0 && (
          <p className="g7-open-warm g7-open-in">
            Na start rozgrzewka: <b>{workout.warmup.name}</b>
            {workout.warmup.min ? `, ok. ${workout.warmup.min} min` : ''}
          </p>
        )}
        <ol className="g7-open-list">
          {list.map((e) => {
            const r = rowOf(e);
            return (
              <li key={e.id} className="g7-open-in">
                <b>
                  {e.name}
                  {changed?.has(e.id) && <i className="p7-sky" role="img" aria-label="zmienione" title="Zmienione w planie" />}
                </b>
                <span>{r.sets}</span>
                <span>{r.load}</span>
              </li>
            );
          })}
        </ol>
        <button type="button" className="link small g7-open-table g7-open-in" onClick={onTable}>
          Pokaż całą tabelę planu
        </button>
      </div>
      <div className="g7-open-foot g7-open-in">
        <button type="button" className="btn btn-primary btn-lg btn-block g7-open-go" onClick={onStart}>
          <Icon name="play" /> {startLabel}
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** Nazwa na karcie „Dziś”: wielka litera treningu i reszta nazwy. */
export function WorkoutName({ name }: { name: string }) {
  const { letter, title } = workoutLetter(name);
  return letter ? (
    <>
      <span className="g7-num g7-letter">{letter}</span>
      <span className="g7-title">{title}</span>
    </>
  ) : (
    <>{name}</>
  );
}
