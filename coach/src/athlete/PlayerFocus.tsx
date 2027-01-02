import { SendMarkButton } from '../components/SendMark';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import type { SetLog } from '../domain';
import { fmtRest, plural } from '../format';
import { fillFromLast, fmtLast, resultDelta, workIndex } from '../lib/lastResult';
import { num, numIn, parseRest, secOf, sidesOf } from '../lib/parse';
import { blockLetter, focusTarget, parsePlates, runProgress, setTargetText, type FocusTarget } from '../lib/playerFocus';
import { odoColumns } from '../lib/odometer';
import { commaNum } from '../lib/playerView';
import { loadPerOf, type Run, type RunExercise, type RunSet } from '../lib/run';
import { barbellByName, loadStep, platesFor, platesText, stepLoad } from '../lib/strength';
import { RulePanel } from './plan7/RulePanel';
import { RepBlocks, SimpleSwitch, TempoDraw } from './plan7/SimpleSet';
import { tempoOf } from '../lib/simpleWords';
import { Odo } from './ruch/Odo';
import { BigSign } from './ruch/ExSign';
import { calm, setStackOn } from './ruch/motion';
import { RestScreen } from './ruch/RestScreen';
import { SetStack, type StackRow } from './ruch/SetStack';
import '../styles/player-focus.css';
import '../styles/budowa7-g.css';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const kgText = (v: number) => String(v).replace('.', ',');

/** Czas serii do stopera (s): pierwsza strona przy „30/20”, „1:30”, „2 min”. */
function holdSec(s: RunSet): number {
  const side = sidesOf(s.reps)?.[0];
  if (side != null) return Math.round(side * (s.unit === 'min' ? 60 : 1));
  if (s.unit === 'min') return Math.round((num(s.reps) ?? 0) * 60);
  return secOf(s.reps) ?? 0;
}

/* ---------- pasek postępu treningu (zawsze na górze) ---------- */

/**
 * Pasek postępu: segmenty ćwiczeń (zrobione zielone, bieżące czarne z kropką, przed Tobą szare),
 * „Ćwiczenie 3 z 7 · zostało ok. 28 min” i licznik serii. Stuknięcie w segment przechodzi do ćwiczenia.
 */
export function RunProgressBar({ run, blocks, bi, onGo, blockName }: { run: Run; blocks: number[][]; bi: number; onGo: (b: number) => void; blockName: (b: number[]) => string }) {
  const p = runProgress(run);
  if (!blocks.length) return null;
  const isDone = (b: number[]) => b.every((k) => run.ex[k].sets.every((s) => s.done));
  return (
    <div className="pf-progress" role="group" aria-label="Postęp treningu">
      <div className="pf-progress-row">
        <b className="pf-progress-ex">
          {blocks[bi]?.length > 1 ? 'Blok' : 'Ćwiczenie'} {bi + 1} z {blocks.length}
        </b>
        <span className="pf-progress-left">{p.minLeft > 0 ? `zostało ok. ${p.minLeft} min` : 'wszystko zrobione'}</span>
      </div>
      <div className="pf-segs">
        {blocks.map((b, i) => (
          <button
            key={i}
            type="button"
            aria-label={`${i + 1}: ${blockName(b)}${isDone(b) ? ', zrobione' : i === bi ? ', teraz' : ''}`}
            aria-current={i === bi ? 'step' : undefined}
            className={isDone(b) ? 'is-done' : i === bi ? 'is-now' : ''}
            onClick={() => onGo(i)}
          />
        ))}
      </div>
      <div className="pf-progress-sets">
        serie: {p.setsDone} z {p.setsTotal} zrobione
      </div>
    </div>
  );
}

/* ---------- „Cały trening”: lista do podglądu ---------- */

export function WholeWorkoutSheet({
  run,
  blocks,
  bi,
  onGo,
  onClose,
  onTable,
  onFinish,
  finishLabel,
  onCancel,
  cancelLabel,
  onAdd,
}: {
  run: Run;
  blocks: number[][];
  bi: number;
  onGo: (b: number) => void;
  onClose: () => void;
  /** Przełączenie na tabelę wszystkich serii (dotychczasowy widok). */
  onTable: () => void;
  onFinish: () => void;
  finishLabel: string;
  onCancel?: () => void;
  cancelLabel?: string;
  onAdd?: () => void;
}) {
  const p = runProgress(run);
  return (
    <Sheet label="Cały trening" onClose={onClose}>
      <div className="pf-all">
        <h2>Cały trening</h2>
        <p className="muted small">
          {run.name} · serie: {p.setsDone} z {p.setsTotal}
          {p.minLeft > 0 ? ` · zostało ok. ${p.minLeft} min` : ''}
        </p>
        <ol className="pf-all-list">
          {blocks.map((b, j) => {
            const sets = b.flatMap((k) => run.ex[k].sets.filter((s) => !s.warmup));
            const d = sets.filter((s) => s.done).length;
            const all = sets.length > 0 && d === sets.length;
            const state = all ? 'is-done' : j === bi ? 'is-now' : d > 0 ? 'is-part' : '';
            return (
              <li key={j}>
                <button type="button" className={`pf-all-item ${state}`} aria-current={j === bi ? 'step' : undefined} onClick={() => onGo(j)}>
                  <span className="pf-all-mark" aria-hidden="true">
                    {all ? <Icon name="check" size={16} /> : j === bi ? <i className="pf-dot" /> : j + 1}
                  </span>
                  <span className="pf-all-body">
                    {b.map((k) => {
                      const e = run.ex[k];
                      const work = e.sets.filter((s) => !s.warmup);
                      const first = work.find((s) => !s.done) ?? work[0];
                      return (
                        <span key={k} className="pf-all-ex">
                          <b>
                            {e.label && <span className="pf-all-label">{e.label}</span>}
                            {e.name}
                          </b>
                          <span className="muted small">
                            {work.length} {plural(work.length, 'seria', 'serie', 'serii')}
                            {first && setTargetText(first) ? ` · ${setTargetText(first)}` : ''}
                          </span>
                        </span>
                      );
                    })}
                  </span>
                  <span className="pf-all-n">
                    {all ? 'zrobione' : j === bi ? 'teraz' : `${d}/${sets.length}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="pf-all-actions">
          {onAdd && (
            <button type="button" className="btn btn-ghost btn-block" onClick={onAdd}>
              + Dodaj ćwiczenie
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-block" onClick={onTable}>
            Pokaż wszystkie serie w tabeli
          </button>
          <button type="button" className="btn btn-ghost btn-block" onClick={onFinish}>
            {finishLabel}
          </button>
          {onCancel && (
            <button type="button" className="link small btn-danger-text pf-all-cancel" onClick={onCancel}>
              {cancelLabel}
            </button>
          )}
        </div>
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onClose}>
          Wracam do ćwiczenia
        </button>
      </div>
    </Sheet>
  );
}

/* ---------- jedno ćwiczenie na ekranie ---------- */

export interface FocusProps {
  run: Run;
  blocks: number[][];
  bi: number;
  block: number[];
  /** Seria wskazana przez odtwarzacz (superseria po zaliczeniu poprzedniej). */
  nextSet: { k: number; i: number } | null;
  rest: { end: number; total: number; note?: string } | null;
  setRest: (r: { end: number; total: number; note?: string } | null) => void;
  lastOf: (name: string) => SetLog[];
  noLoad: (k: number) => boolean;
  setSet: (k: number, i: number, patch: Partial<RunSet>) => void;
  onDone: (k: number, i: number) => void | Promise<void>;
  go: (b: number) => void;
  onAll: () => void;
  onHelp: (k: number) => void;
  onAsk: (k: number, i: number) => void;
  onCant: (k: number) => void;
  onPlates: (kg: number, title: string) => void;
  /** Start dużego stopera dla serii na czas. */
  onHold: (k: number, i: number) => void;
  onAddSet: () => void;
  onFinish: () => void;
  finishLabel: string;
  /** Mały znak przy zaliczonej serii: jest w telefonie, do trenera pójdzie po zakończeniu (podopieczny). */
  marks?: boolean;
  /** Pole RPE z odtwarzacza (ta sama skala i kolory co w tabeli serii). */
  renderRpe: (k: number, i: number) => ReactNode;
  /** Dotychczasowy widok bloku (cardio: czas, dystans, tętno), gdy bloku nie da się pokazać dużymi liczbami. */
  classic?: ReactNode;
  /** Na wierzchu jest ekran rekordu: przerwa na cały ekran wchodzi dopiero po nim. */
  covered?: boolean;
  /** Czy seria z planu, zrobiona tak jak zapisana, byłaby rekordem (stos serii, 225). */
  mayRecord?: (k: number, i: number) => boolean;
  /** „Bez trudnych słów”: prosty opis włączony przez trenera (plan7/SimpleSet.tsx). */
  simple?: { on: boolean; available: boolean; flip: () => void };
}

/** Duża liczba mieści się w polu: im dłuższy wpis, tym mniejsze cyfry (przecinek liczy się za pół). */
const fitDigits = (v: string): CSSProperties | undefined => {
  const n = v.length - (v.match(/[.,:/]/g)?.length ?? 0) / 2;
  return n > 3.5 ? ({ ['--pf-k' as string]: Math.max(0.35, 3.1 / n).toFixed(2) }) : undefined;
};

export function PlayerFocus(p: FocusProps) {
  const { run, blocks, bi, block, rest } = p;
  const plain = !!p.simple?.on;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!rest) return;
    const t = setInterval(() => tick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, [rest]);
  // ostatnio zaliczona seria: RPE można dopisać w czasie przerwy, a pomyłkę cofnąć
  const [lastDone, setLastDone] = useState<{ k: number; i: number } | null>(null);
  useEffect(() => setLastDone(null), [bi]);
  // 223: cyfry ciężaru przewijają się po ±; nakładka znika sama
  const [roll, setRoll] = useState<{ from: string; to: string; n: number } | null>(null);
  useEffect(() => {
    if (!roll) return;
    const t = window.setTimeout(() => setRoll(null), 420);
    return () => window.clearTimeout(t);
  }, [roll]);
  // 226: przerwa na cały ekran; „Więcej” zostawia zwykły widok z resztą opcji do końca tej przerwy
  const [restOpen, setRestOpen] = useState(true);
  const resting = !!rest;
  useEffect(() => {
    if (!resting) setRestOpen(true);
  }, [resting]);
  // 225: seria właśnie zaliczona odjeżdża (zapis już jest, to tylko obraz)
  const [stacked] = useState(setStackOn);
  const [leave, setLeave] = useState<{ k: number; i: number } | null>(null);
  useEffect(() => {
    if (!leave) return;
    const t = window.setTimeout(() => setLeave(null), 950);
    return () => window.clearTimeout(t);
  }, [leave]);

  const t = focusTarget(run, block, p.nextSet);
  const last = bi >= blocks.length - 1;
  const multi = block.length > 1;
  const nextBlock = blocks[bi + 1];
  const nextName = nextBlock ? nextBlock.map((k) => run.ex[k].name).join(' + ') : '';
  const done = async (k: number, i: number) => {
    await p.onDone(k, i);
    setLastDone({ k, i });
    if (stacked && !multi && !calm()) setLeave({ k, i });
  };
  /** Wiersze stosu serii (225). */
  const rowsOf = (k: number, cur: number): { done: StackRow[]; next: StackRow[] } => {
    const sets = run.ex[k].sets;
    const row = (i: number): StackRow => ({ n: sets[i].warmup ? 'r' : String(sets.slice(0, i + 1).filter((x) => !x.warmup).length), text: setTargetText(sets[i], p.noLoad(k)) || '–' });
    const all = sets.map((_, i) => i);
    return {
      done: all.filter((i) => sets[i].done).map(row),
      next: all.filter((i) => !sets[i].done && i !== cur).map((i) => ({ ...row(i), hope: p.mayRecord?.(k, i) })),
    };
  };
  const undo = async () => {
    if (!lastDone || !run.ex[lastDone.k]?.sets[lastDone.i]?.done) return;
    await p.onDone(lastDone.k, lastDone.i);
    setLastDone(null);
  };

  const nav = (
    <div className="pf-nav">
      <button type="button" className="pf-nav-btn" disabled={bi === 0} aria-label="Poprzednie ćwiczenie" onClick={() => p.go(bi - 1)}>
        <Icon name="chevL" size={20} />
      </button>
      <span className="pf-nav-where">
        {multi ? `${block.length === 2 ? 'Superseria' : 'Obwód'} ${blockLetter(run.ex[block[0]].label)}`.trim() : run.name}
        {multi && t?.round != null ? ` · runda ${t.round + 1} z ${t.rounds}` : ''}
      </span>
      <button type="button" className="pf-nav-btn" disabled={last} aria-label="Następne ćwiczenie" onClick={() => p.go(bi + 1)}>
        <Icon name="chevR" size={20} />
      </button>
      <button type="button" className="btn btn-ghost btn-sm pf-nav-all" onClick={p.onAll}>
        Cały trening
      </button>
    </div>
  );

  /* cardio i inne bloki bez dużych liczb: dotychczasowe wiersze w tej samej ramie */
  if (p.classic)
    return (
      <div className="pf pf-classic">
        {nav}
        <section className="acard">{p.classic}</section>
        <div className="pf-bar">
          {last ? (
            <button type="button" className="btn btn-primary pf-done" onClick={p.onFinish}>
              {p.finishLabel}
            </button>
          ) : (
            <button type="button" className="btn btn-primary pf-done" onClick={() => p.go(bi + 1)}>
              Następne ćwiczenie
            </button>
          )}
        </div>
      </div>
    );

  /* ---------- 225: zaliczona seria odjeżdża; dotknięcie ekranu kończy ruch od razu ---------- */
  const gone = leave && run.ex[leave.k]?.sets[leave.i];
  if (leave && gone?.done) {
    const e = run.ex[leave.k];
    const rows = rowsOf(leave.k, t?.i ?? -1);
    const num = (i: number) => e.sets.slice(0, i + 1).filter((x) => !x.warmup).length;
    const all = e.sets.filter((x) => !x.warmup).length;
    return (
      <div className="pf pf-single" onPointerDown={() => setLeave(null)}>
        {nav}
        <div className="pf-head">
          <h2 className="pf-name">{e.name}</h2>
        </div>
        <SetStack done={rows.done} next={rows.next} leaving={{ title: gone.warmup ? 'Rozgrzewka' : `Seria ${num(leave.i)} z ${all}`, text: setTargetText(gone, p.noLoad(leave.k)) || 'zrobione' }}>
          <section className="pf-card g7-stack-next">
            {t && (
              <>
                <b>{t.n == null ? 'Rozgrzewka' : `Seria ${t.n} z ${t.total}`}</b>
                <span className="g7-num">{setTargetText(run.ex[t.k].sets[t.i], p.noLoad(t.k))}</span>
              </>
            )}
          </section>
        </SetStack>
      </div>
    );
  }

  /* ---------- przerwa: startuje sama po „Zrobione” ---------- */
  if (rest) {
    const left = Math.max(0, Math.round((rest.end - Date.now()) / 1000));
    const pct = Math.min(100, Math.max(0, 100 - (left / rest.total) * 100));
    const ld = lastDone && run.ex[lastDone.k]?.sets[lastDone.i]?.done ? lastDone : null;
    const lde = ld ? run.ex[ld.k] : null;
    const lds = ld && lde ? lde.sets[ld.i] : null;
    const wi = ld && lde ? workIndex(lde.sets, ld.i) : null;
    const prev = wi != null && lde ? p.lastOf(lde.name)[wi] : undefined;
    const deltas = lds && lde && prev ? resultDelta(prev, { load: p.noLoad(ld!.k) ? '' : lds.load, reps: lds.reps, unit: lds.unit }) : [];
    const then = t ? `${multi ? `${run.ex[t.k].label ?? ''} ${run.ex[t.k].name} · ` : ''}${t.n == null ? 'rozgrzewka' : `seria ${t.n} z ${t.total}`}${setTargetText(run.ex[t.k].sets[t.i], p.noLoad(t.k)) ? ` · ${setTargetText(run.ex[t.k].sets[t.i], p.noLoad(t.k))}` : ''}` : nextName ? nextName : 'koniec treningu';
    const more15 = () => p.setRest({ ...rest, end: rest.end + 15000, total: rest.total + 15 });
    const start = () => {
      p.setRest(null);
      if (!t && nextBlock) p.go(bi + 1);
    };
    const rule = !!lde?.rule && lde.rule.rule.kind !== 'manual' && lde.sets.every((x) => x.warmup || x.done);
    const lastRow = ld && lde && lds && (
      <div className="pf-last-row">
        <span className="pf-last-txt">
          <span className="pf-state is-done">
            <Icon name="check" size={14} /> zrobione
          </span>
          {setTargetText(lds, p.noLoad(ld.k)) || lde.name}
          {deltas.map((d) => (
            <span key={d.text} className={`delta ${d.dir === 'same' ? 'delta-same' : ''}`}>
              {d.text}
            </span>
          ))}
        </span>
        <span className="row-inline">
          <button type="button" className="link small" onClick={() => void undo()}>
            Cofnij
          </button>
          {p.marks && <SendMarkButton where="phone" compact />}
        </span>
      </div>
    );
    const rpeRow = ld && lde && lds && (
      <label className="pf-rpe">
        <span>{plain ? 'Jak ciężko było? (1 do 10)' : 'RPE tej serii (1 do 10)'}</span>
        {p.renderRpe(ld.k, ld.i)}
      </label>
    );
    if (restOpen && !p.covered) {
      const name = t ? run.ex[t.k].name : nextName;
      const target = t ? setTargetText(run.ex[t.k].sets[t.i], p.noLoad(t.k)) : '';
      return (
        <RestScreen
          rest={rest}
          where={rest.note ? rest.note : t ? (t.n == null ? 'rozgrzewka' : `seria ${t.n} z ${t.total}`) : nextName ? 'nowe ćwiczenie' : ''}
          then={name ? `${name}${target ? `, ${target}` : ''}` : 'koniec treningu'}
          onMore={more15}
          onStart={start}
          onDetails={() => setRestOpen(false)}
        >
          <div className="g7-rest-last">
            {lastRow}
            {rpeRow}
            <button type="button" className="link small g7-rest-more" onClick={() => setRestOpen(false)}>
              {rule ? 'Kiedy więcej kilogramów i reszta opcji' : 'Inne ćwiczenie i reszta opcji'}
            </button>
          </div>
        </RestScreen>
      );
    }
    return (
      <div className="pf pf-resting">
        {nav}
        <div className="pf-head">
          <h2 className="pf-name">Przerwa</h2>
          <p className="pf-sub">
            potem {then}
            {rest.note ? ` · ${rest.note}` : ''}
          </p>
          <button type="button" className="link small" onClick={() => setRestOpen(true)}>
            Przerwa na cały ekran
          </button>
        </div>
        <section className="pf-card pf-rest" role="timer" aria-label={`Przerwa: ${clock(left)}`}>
          <b className={`pf-rest-time ${left > 0 && left <= 3 ? 'is-last' : ''}`}>{clock(left)}</b>
          <span className="pf-rest-bar" aria-hidden="true">
            <i style={{ width: `${pct}%` }} />
          </span>
        </section>
        {lastRow && (
          <section className="pf-last">
            {lastRow}
            {rpeRow}
          </section>
        )}
        {lde?.rule && lde.sets.every((x) => x.warmup || x.done) && <RulePanel e={lde} />}
        <div className="pf-bar">
          <button type="button" className="btn btn-secondary pf-side" onClick={more15}>
            +15 s
          </button>
          <button type="button" className="btn btn-primary pf-done" onClick={start}>
            Zaczynam
          </button>
        </div>
      </div>
    );
  }

  /* ---------- blok zrobiony ---------- */
  if (!t) {
    const sets = block.flatMap((k) => run.ex[k].sets.filter((s) => !s.warmup));
    return (
      <div className="pf pf-finished">
        {nav}
        <div className="pf-head">
          <h2 className="pf-name">{block.map((k) => run.ex[k].name).join(' + ')}</h2>
          <p className="pf-sub">
            <span className="pf-state is-done">
              <Icon name="check" size={14} /> zrobione
            </span>
            {sets.length} {plural(sets.length, 'seria', 'serie', 'serii')}
          </p>
        </div>
        <section className="pf-card pf-sum">
          {block.map((k) => (
            <div key={k} className="pf-sum-ex">
              {multi && <b>{run.ex[k].label} {run.ex[k].name}</b>}
              <ul>
                {run.ex[k].sets.map((s, i) =>
                  s.done ? (
                    <li key={i}>
                      <span className="muted">{s.warmup ? 'rozgrz.' : `seria ${run.ex[k].sets.slice(0, i + 1).filter((x) => !x.warmup).length}`}</span>
                      <b>{setTargetText(s, p.noLoad(k)) || 'zrobione'}</b>
                      {s.rpe.trim() && <span className="muted">{plain ? `wysiłek ${commaNum(s.rpe)} na 10` : `RPE ${commaNum(s.rpe)}`}</span>}
                      {p.marks && <span className="pf-mark"><SendMarkButton where="phone" compact /></span>}
                    </li>
                  ) : null,
                )}
              </ul>
            </div>
          ))}
        </section>
        {block.map((k) => run.ex[k].rule && <RulePanel key={k} e={run.ex[k]} />)}
        <div className="pf-links">
          {lastDone && run.ex[lastDone.k]?.sets[lastDone.i]?.done && (
            <button type="button" className="link small" onClick={() => void undo()}>
              Cofnij ostatnią serię
            </button>
          )}
          <button type="button" className="link small" onClick={p.onAddSet}>
            {multi ? '+ runda' : '+ seria'}
          </button>
        </div>
        <div className="pf-bar">
          {last ? (
            <button type="button" className="btn btn-primary pf-done" onClick={p.onFinish}>
              {p.finishLabel}
            </button>
          ) : (
            <button type="button" className="btn btn-primary pf-done pf-done-2" onClick={() => p.go(bi + 1)}>
              <span>Następne ćwiczenie</span>
              <small>{nextName}</small>
            </button>
          )}
        </div>
      </div>
    );
  }

  /* ---------- seria teraz ---------- */
  const e = run.ex[t.k];
  const s = e.sets[t.i];
  const bare = multi ? block.every((k) => p.noLoad(k)) : p.noLoad(t.k);
  const timed = s.unit === 's' || s.unit === 'min';
  const wi = workIndex(e.sets, t.i);
  const lastLog = p.lastOf(e.name);
  const lastSet = wi != null ? lastLog[wi] : undefined;
  const lastText = fmtLast(lastSet);
  const kgNow = num(s.load);
  const kgBase = kgNow ?? (wi != null ? lastLog[wi]?.load : undefined) ?? lastLog.find((x) => x.load != null)?.load ?? 0;
  const per = loadPerOf(e);
  const step = loadStep(kgBase, e.name, per);
  const plainReps = /^\d*$/.test(s.reps.trim());
  const rStep = timed ? 5 : 1;
  const repsNow = Number(s.reps.trim() || 0);
  const setReps = (d: number) => {
    const v = Math.max(0, repsNow + d);
    p.setSet(t.k, t.i, { reps: v > 0 ? String(v) : '', entered: true });
  };
  const setKg = (d: number) => {
    const v = kgNow == null && kgBase > 0 ? kgBase : stepLoad(kgBase, e.name, per, d);
    if (!calm() && v > 0) setRoll({ from: commaNum(s.load) || kgText(kgBase), to: kgText(v), n: Date.now() });
    p.setSet(t.k, t.i, { load: v > 0 ? String(v) : '', edited: true });
  };
  const kgCap = per === 'one' ? 'kg, jeden hantel' : per === 'sum' ? 'kg, suma obu' : 'kg';
  const repsCap = timed ? (s.unit === 'min' ? 'minut' : 'sekund') : e.perSide ? 'powt. na stronę' : 'powtórzeń';
  const barKg = numIn(s.load, 20.01, 2000);
  const plates = !bare && barKg != null && barbellByName(e.name) ? barKg : null;
  const platesShort = (() => {
    if (plates == null) return '';
    let bar = 20;
    let mine: number[] | undefined;
    try {
      bar = localStorage.getItem('fitowa-bar') === '15' ? 15 : 20;
      mine = parsePlates(localStorage.getItem('fitowa-plates'));
    } catch {
      // domyślny zestaw
    }
    const r = platesFor(plates, bar, mine);
    return r.diff < 0 ? '' : platesText(r.perSide);
  })();
  const hs = timed && !e.cardio ? holdSec(s) : 0;
  const sub = [t.n == null ? 'rozgrzewka' : `seria ${t.n} z ${t.total}`, e.perSide && 'na każdą stronę', !plain && e.tempoStr && `tempo ${e.tempoStr}`].filter(Boolean).join(' · ');

  const how = plain ? tempoOf(e) : null;
  /** Prosty opis: kratki powtórzeń z zapasem i ruch zamiast RPE i tempa. */
  const words = plain && !s.warmup && (
    <>
      <RepBlocks reps={s.reps} rpe={s.tRpe} unit={s.unit} />
      <TempoDraw tempo={how?.tempo ?? null} />
    </>
  );

  const inStack = stacked && !multi;
  const lastBtn = lastText ? (
    <button
      type="button"
      className="last-btn"
      aria-label={`Wpisz wynik z ostatniego razu: ${lastText}`}
      onClick={() => {
        const f = fillFromLast(lastSet!);
        p.setSet(t.k, t.i, { reps: f.reps || s.reps, entered: true, ...(bare || !f.load ? {} : { load: f.load, edited: true }) });
      }}
    >
      ostatnio <b>{lastText}</b>
    </button>
  ) : null;

  /** Duże liczby bieżącej serii: ciężar × powtórzenia (do poprawienia dotknięciem), pod spodem „ostatnio”. */
  const numbers = (
    <>
      <div className={`pf-nums ${bare ? 'is-bare' : ''}`}>
        {!bare && (
          <label className="pf-num">
            <span className="g7-roll">
            <input
              className={`pf-in ${s.sug && !s.edited ? 'is-sug' : ''} ${roll && odoColumns(roll.from, roll.to) ? 'is-rolling' : ''}`}
              inputMode="decimal"
              style={fitDigits(commaNum(s.load) || (kgBase > 0 ? kgText(kgBase) : ''))}
              value={commaNum(s.load)}
              placeholder={kgBase > 0 ? kgText(kgBase) : '0'}
              onFocus={(ev) => ev.currentTarget.select()}
              onChange={(ev) => p.setSet(t.k, t.i, { load: ev.target.value, edited: true })}
              aria-label={`Ciężar, ${e.name}`}
            />
            {roll && <Odo key={roll.n} from={roll.from} to={roll.to} style={fitDigits(roll.to)} />}
            </span>
            <span className="pf-cap">{kgCap}</span>
          </label>
        )}
        {!bare && (
          <span className="pf-x" aria-hidden="true">
            ×
          </span>
        )}
        <label className="pf-num">
          <input
            className="pf-in"
            inputMode={plainReps && !e.perSide ? 'numeric' : 'text'}
            style={fitDigits(s.reps)}
            value={s.reps}
            placeholder="0"
            onFocus={(ev) => ev.currentTarget.select()}
            onChange={(ev) => p.setSet(t.k, t.i, { reps: ev.target.value, entered: true })}
            aria-label={`${timed ? 'Czas' : 'Powtórzenia'}, ${e.name}`}
          />
          <span className="pf-cap">{repsCap}</span>
        </label>
      </div>
      {!bare && (
        <span className="g7-sr" role="status">
          {roll ? `${roll.to} kg` : ''}
        </span>
      )}
      {!bare && (
        <div className="pf-kgstep" role="group" aria-label="Zmień ciężar">
          <button type="button" className="pf-chip" disabled={kgBase <= 0} aria-label={`Ciężar minus ${kgText(step)} kg`} onClick={() => setKg(-1)}>
            − {kgText(step)} kg
          </button>
          <button type="button" className="pf-chip" aria-label={`Ciężar plus ${kgText(step)} kg`} onClick={() => setKg(1)}>
            + {kgText(step)} kg
          </button>
          {plates != null && (
            <button type="button" className="pf-chip pf-plates" aria-label={`Talerze na sztangę: ${platesShort || 'pokaż'}`} onClick={() => p.onPlates(plates, e.name)}>
              <Icon name="dumbbell" size={14} /> {platesShort || 'talerze'}
            </button>
          )}
        </div>
      )}
      {words}
      {((lastText && !inStack) || s.sug) && (
        <div className="pf-hints">
          {!inStack && lastBtn}
          {s.sug && !(plain && /RPE|1RM|RIR/i.test(s.sug)) && <span className="pf-sug">{commaNum(s.sug)}</span>}
        </div>
      )}
      <label className="pf-rpe">
        <span>
          {plain ? 'Jak ciężko było? (1 do 10)' : `RPE (jak ciężko, 1 do 10)${s.tRpe ? ` · cel ${commaNum(s.tRpe)}` : ''}`}
        </span>
        {p.renderRpe(t.k, t.i)}
      </label>
    </>
  );

  const tools = (
    <div className="pf-tools">
      <button type="button" className="pf-chip" onClick={() => p.onHelp(t.k)}>
        <Icon name="play" size={14} /> Film i wskazówka
      </button>
      <button type="button" className="pf-chip" onClick={() => p.onAsk(t.k, t.i)}>
        <Icon name="chat" size={14} /> Zapytaj trenera
      </button>
      <button type="button" className="pf-chip" onClick={() => p.onCant(t.k)}>
        Nie dam rady
      </button>
    </div>
  );

  const bar = (
    <div className="pf-bar">
      {plainReps && (
        <button type="button" className="btn btn-secondary pf-side" disabled={repsNow <= 0} aria-label={`${timed ? 'Czas' : 'Powtórzenia'} minus ${rStep}`} onClick={() => setReps(-rStep)}>
          <b>−</b>
          <small>{timed ? `${rStep} s` : 'powt.'}</small>
        </button>
      )}
      {hs > 0 && (
        <button type="button" className="btn btn-secondary pf-side pf-timer" aria-label={`Stoper ${clock(hs)}`} onClick={() => p.onHold(t.k, t.i)}>
          <Icon name="timer" size={18} />
          <small>{clock(hs)}</small>
        </button>
      )}
      <button type="button" className="btn btn-primary pf-done" onClick={() => void done(t.k, t.i)}>
        Zrobione{multi && e.label ? ` ${e.label}` : ''}
      </button>
      {plainReps && (
        <button type="button" className="btn btn-secondary pf-side" aria-label={`${timed ? 'Czas' : 'Powtórzenia'} plus ${rStep}`} onClick={() => setReps(rStep)}>
          <b>+</b>
          <small>{timed ? `${rStep} s` : 'powt.'}</small>
        </button>
      )}
    </div>
  );

  if (multi) {
    // reszta rundy po bieżącym ćwiczeniu, potem przerwa po rundzie
    const pos = block.indexOf(t.k);
    const round = t.round ?? 0;
    const after = t.n == null ? [] : block.slice(pos + 1).flatMap((k) => {
      const w = run.ex[k].sets.filter((x) => !x.warmup)[round];
      return w && !w.done ? [{ k, w }] : [];
    });
    const lastRound = t.rounds != null && round >= t.rounds - 1;
    const restSec = parseRest(run.ex[block[block.length - 1]].rest) || 120;
    const gap = parseRest(e.rest);
    return (
      <div className="pf pf-super">
        {nav}
        <section className="pf-card pf-now">
          <div className="pf-now-top">
            <span className="pf-state is-now">
              <i className="pf-dot" /> {e.label ?? ''} teraz
            </span>
            <span className="muted small">{after.length ? (gap > 0 && pos < block.length - 1 ? `potem ${fmtRest(e.rest)} przerwy` : 'bez przerwy') : sub}</span>
          </div>
          <h2 className="pf-name pf-name-sm">{e.name}</h2>
          {after.length > 0 && <p className="pf-sub">{sub}</p>}
          {numbers}
        </section>
        {after.map(({ k, w }, j) => (
          <div key={k} className="pf-then">
            <div className="pf-arrow" aria-hidden="true">
              <Icon name="chevD" size={16} /> {j === 0 && !(gap > 0) ? 'od razu' : ''}
            </div>
            <section className="pf-card pf-next">
              <span className="pf-state">{run.ex[k].label ?? ''} potem</span>
              <b className="pf-next-name">{run.ex[k].name}</b>
              <span className="muted small">{setTargetText(w, bare)}</span>
            </section>
          </div>
        ))}
        <div className="pf-arrow" aria-hidden="true">
          <Icon name="chevD" size={16} />
        </div>
        <div className="pf-restrow">
          <span>{lastRound ? 'Koniec bloku, przerwa' : 'Przerwa po rundzie'}</span>
          <b>{clock(restSec)}</b>
        </div>
        {tools}
        {bar}
      </div>
    );
  }

  return (
    <div className="pf pf-single">
      {nav}
      <div className="pf-head">
        <h2 className="pf-name">{e.name}</h2>
        <p className="pf-sub">{inStack ? sub.split(' · ').slice(1).join(' · ') : sub}</p>
        {(how?.notes ?? e.notes) && <p className="pf-plan-note">{how?.notes ?? e.notes}</p>}
      </div>
      {inStack ? (
        <SetStack {...rowsOf(t.k, t.i)}>
          <section className="pf-card pf-set">
            <div className="g7-stack-head">
              <b>{t.n == null ? 'Rozgrzewka' : `Seria ${t.n} z ${t.total}`}</b>
              {lastBtn}
            </div>
            {numbers}
          </section>
        </SetStack>
      ) : (
        <>
          {/* prosty opis ma własny rysunek tempa, więc sam znak bez paska */}
          <BigSign name={e.name} tempo={plain ? null : tempoOf(e).tempo} again={`${t.k}-${t.i}`} />
          <section className="pf-card pf-set">{numbers}</section>
        </>
      )}
      {e.rule && <RulePanel e={e} />}
      {tools}
      <div className="pf-links">
        <button type="button" className="link small" onClick={p.onAddSet}>
          + seria
        </button>
        {p.simple?.available && <SimpleSwitch on={plain} flip={p.simple.flip} />}
      </div>
      {bar}
    </div>
  );
}

export type { FocusTarget, RunExercise };
