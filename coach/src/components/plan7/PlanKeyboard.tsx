import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { PlanExercise } from '../../domain';
import { uid } from '../../format';
import { cardioByName } from '../../lib/run';
import { looksShorthand, parseShorthand } from '../../lib/shorthand';
import { commonOf, withCommon, withWorkCount, workCount } from '../../lib/workSets';
import { Sheet } from '../Sheet';
import { Icon, IconBtn } from '../ui';
import '../../styles/plan-b7.css';

const COLS = ['name', 'sets', 'reps', 'load'] as const;
type Col = (typeof COLS)[number];
const HEAD: Record<Col, string> = { name: 'Ćwiczenie', sets: 'serie', reps: 'powt.', load: 'ciężar' };
const isCardio = (e: PlanExercise) => !!(e.cardio ?? cardioByName(e.name));

/**
 * Plan pisany z klawiatury: tabela ćwiczeń jednej jednostki. „4x8 80” w polu serii, powtórzeń albo ciężaru wypełnia
 * trzy pola naraz, strzałki chodzą po tabeli, Enter dodaje wiersz, Shift i Enter go powiela, „?” otwiera ściągę.
 * Tab działa jak w zwykłym formularzu. Zwykły widok z seriami zostaje, to tylko drugi sposób wpisywania.
 */
export function PlanKeyboard({ exercises, make, onChange, onName }: { exercises: PlanExercise[]; make: () => PlanExercise; onChange: (fn: (list: PlanExercise[]) => void) => void; /** Zmiana nazwy (domyślny typ z biblioteki, jak w zwykłym widoku). */ onName: (x: PlanExercise, name: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ id: string; col: Col; text: string; dirty: boolean } | null>(null);
  const [fill, setFill] = useState<{ id: string; text: string; n: number } | null>(null);
  const [help, setHelp] = useState(false);
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (!next.current) return;
    const el = box.current?.querySelector<HTMLInputElement>(`[data-kb="${next.current}"]`);
    next.current = null;
    el?.focus();
    el?.select();
  });
  const focus = (id: string, col: Col) => {
    const el = box.current?.querySelector<HTMLInputElement>(`[data-kb="${id}|${col}"]`);
    el?.focus();
    el?.select();
    return !!el;
  };
  const edit = (id: string, fn: (x: PlanExercise) => void) =>
    onChange((list) => {
      const x = list.find((e) => e.id === id);
      if (x) fn(x);
    });

  const valueOf = (e: PlanExercise, col: Col): string => {
    if (draft && draft.id === e.id && draft.col === col) return draft.text;
    if (col === 'name') return e.name;
    if (col === 'sets') return String(workCount(e));
    return commonOf(e, col) ?? '';
  };
  const type = (e: PlanExercise, col: Col, text: string) => {
    setDraft({ id: e.id, col, text, dirty: true });
    if (col === 'name') return edit(e.id, (x) => onName(x, text));
    const s = parseShorthand(text);
    if (s) {
      setFill({ id: e.id, text, n: (fill?.n ?? 0) + 1 });
      return edit(e.id, (x) => {
        x.groups = withCommon(withWorkCount(x.groups, Number(s.sets)), 'reps', s.reps);
        if (s.load != null) x.groups = withCommon(x.groups, 'load', s.load);
        if (s.rpe != null) x.groups = withCommon(x.groups, 'rpe', s.rpe);
      });
    }
    if (looksShorthand(text)) return;
    if (col === 'sets') {
      const n = /^\s*\d{1,2}\s*$/.test(text) ? Number(text) : 0;
      if (n >= 1 && n <= 20) edit(e.id, (x) => void (x.groups = withWorkCount(x.groups, n)));
      return;
    }
    edit(e.id, (x) => void (x.groups = withCommon(x.groups, col, text)));
  };
  /** Nowy wiersz pod bieżącym; blok (superseria) zostaje w całości, więc wiersz idzie za jego koniec. */
  const addAfter = (id: string | null, copy?: PlanExercise) => {
    const x: PlanExercise = copy ? { ...structuredClone(copy), id: uid(), linked: undefined, kgAt: undefined } : make();
    onChange((list) => {
      let i = id == null ? list.length : list.findIndex((e) => e.id === id) + 1;
      while (i < list.length && list[i].linked) i++;
      if (!list.some((e) => e.id === x.id)) list.splice(i, 0, x);
    });
    next.current = `${x.id}|${copy ? 'sets' : 'name'}`;
  };
  const onKey = (ev: KeyboardEvent<HTMLInputElement>, e: PlanExercise, row: number, col: Col) => {
    if (ev.nativeEvent.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const el = ev.currentTarget;
    const dirty = !!draft?.dirty && draft.id === e.id && draft.col === col;
    if (ev.key === 'Enter') {
      ev.preventDefault(); // Enter w edytorze zapisywałby cały plan
      if (ev.shiftKey) return e.name.trim() ? addAfter(e.id, e) : undefined;
      if (col === 'name') return e.name.trim() ? void focus(e.id, 'sets') : undefined;
      return addAfter(e.id);
    }
    if (ev.key === '?' && col !== 'name') {
      ev.preventDefault();
      return setHelp(true);
    }
    if (ev.shiftKey) return;
    const at = el.selectionStart ?? 0;
    const to = el.selectionEnd ?? 0;
    const all = at === 0 && to === el.value.length;
    const ci = COLS.indexOf(col);
    if (ev.key === 'ArrowLeft' && ci > 0 && (all || (at === 0 && to === 0)) && focus(e.id, COLS[ci - 1])) return ev.preventDefault();
    if (ev.key === 'ArrowRight' && ci < 3 && (all || at === el.value.length) && focus(e.id, COLS[ci + 1])) return ev.preventDefault();
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      // w trakcie wpisywania nazwy strzałki wybierają podpowiedź z biblioteki
      if (col === 'name' && dirty) return;
      const d = ev.key === 'ArrowUp' ? -1 : 1;
      for (let r = row + d; r >= 0 && r < exercises.length; r += d)
        if (focus(exercises[r].id, col) || focus(exercises[r].id, 'name')) return ev.preventDefault();
      if (d > 0) box.current?.querySelector<HTMLButtonElement>('.p7-kb-add')?.focus();
      ev.preventDefault();
    }
  };
  const echo = draft && draft.col !== 'name' && (looksShorthand(draft.text) || parseShorthand(draft.text)) ? draft.text : (fill?.text ?? '');
  return (
    <div className="p7 p7-kb" ref={box}>
      <div className="p7-kb-top">
        <div className={`p7-kb-echo ${echo.length > 9 ? 'is-long' : ''}`} aria-hidden="true">
          {echo ? (
            <>
              {echo.replace(/\s*[x*]\s*/gi, '×').split('×').map((t, i) => (
                <span key={i}>
                  {i > 0 && <em>×</em>}
                  {t}
                </span>
              ))}
              <u />
            </>
          ) : (
            <small>Wpisz „4x8 80” w polu serie</small>
          )}
        </div>
        <span className="muted small p7-kb-sub">
          jeden wpis,
          <br />
          trzy pola
        </span>
      </div>
      <div className="p7-kb-grid" role="group" aria-label="Ćwiczenia, wpisywanie z klawiatury">
        {COLS.map((c) => (
          <span key={c} className="p7-kb-h">
            {HEAD[c]}
          </span>
        ))}
        <span />
        {exercises.map((e, row) => {
          const cardio = isCardio(e);
          return (
            <div key={e.id} className="p7-kb-row">
              {COLS.map((c) =>
                c !== 'name' && cardio ? (
                  c === 'sets' ? (
                    <span key={c} className="muted small p7-kb-cardio">
                      odcinki w zwykłym widoku
                    </span>
                  ) : null
                ) : (
                  <input
                    key={c}
                    className={`input ${c === 'name' ? 'p7-kb-name' : 'p7-kb-num'} ${c !== 'name' && fill?.id === e.id ? 'is-fill' : ''}`}
                    data-kb={`${e.id}|${c}`}
                    data-fill={fill?.id === e.id ? fill.n : undefined}
                    list={c === 'name' ? 'lib-exercises' : undefined}
                    value={valueOf(e, c)}
                    placeholder={c === 'name' ? 'Ćwiczenie' : c !== 'sets' && commonOf(e, c) == null ? 'różne' : undefined}
                    title={c !== 'name' && c !== 'sets' && commonOf(e, c) == null ? 'Serie mają różne wartości. Wpis ustawi je wszystkie.' : undefined}
                    aria-label={`${HEAD[c]}${c === 'name' ? '' : `, ${e.name || `wiersz ${row + 1}`}`}`}
                    autoComplete="off"
                    onFocus={(ev) => {
                      setDraft(null);
                      ev.currentTarget.select();
                    }}
                    onBlur={() => setDraft(null)}
                    onChange={(ev) => type(e, c, ev.target.value)}
                    onKeyDown={(ev) => onKey(ev, e, row, c)}
                  />
                ),
              )}
              <IconBtn icon="trash" label={`Usuń ${e.name || 'pusty wiersz'}`} onClick={() => onChange((list) => {
                const i = list.findIndex((x) => x.id === e.id);
                if (i < 0) return;
                // pierwsze ćwiczenie bloku znika: następne zaczyna blok od nowa
                if (!list[i].linked && list[i + 1]?.linked) list[i + 1].linked = undefined;
                list.splice(i, 1);
              })} />
            </div>
          );
        })}
        <button type="button" className="p7-kb-add" onClick={() => addAfter(null)} onKeyDown={(ev) => {
          const last = exercises[exercises.length - 1];
          if (ev.key === 'ArrowUp' && last && focus(last.id, 'name')) ev.preventDefault();
        }}>
          Dopisz ćwiczenie
        </button>
      </div>
      <div className="p7-kb-keys">
        <span>
          <kbd>← ↑ ↓ →</kbd>po polach
        </span>
        <span>
          <kbd>Enter</kbd>nowy wiersz
        </span>
        <span>
          <kbd>Shift</kbd>
          <kbd>Enter</kbd>powiel wiersz
        </span>
        <button type="button" onClick={() => setHelp(true)}>
          <kbd>?</kbd>ściąga
        </button>
      </div>
      {help && (
        <Sheet label="Ściąga z klawiatury" onClose={() => setHelp(false)}>
          <div className="p7 p7-cheat">
            <div className="between">
              <h2 className="p7-disp">Ściąga</h2>
              <button type="button" className="icon-btn" aria-label="Zamknij" onClick={() => setHelp(false)}>
                <Icon name="x" />
              </button>
            </div>
            <dl>
              {[
                ['4x8 80', '4 serie po 8, 80 kg'],
                ['4x8', '4 serie po 8, ciężar bez zmian'],
                ['3x8-12 20 @8', 'zakres powtórzeń i wysiłek 8 na 10'],
                ['5x5 75%', 'ciężar jako procent maksa'],
                ['3x30s', '3 serie po 30 sekund'],
              ].map(([a, b]) => (
                <div key={a}>
                  <dt>{a}</dt>
                  <dd>{b}</dd>
                </div>
              ))}
            </dl>
            <p className="muted small">Skrót działa w polach serie, powt. i ciężar. Rozgrzewkę, różne serie, przerwy i uwagi ustawisz w zwykłym widoku.</p>
          </div>
        </Sheet>
      )}
    </div>
  );
}
