import { useState } from 'react';
import { useStore } from '../../data/store';
import type { PlanExercise } from '../../domain';
import { uid } from '../../format';
import { dropOwnRule, ownRules, RULE_PRESETS, RULE_SHAPE, ruleName, ruleSentence, saveOwnRule, type LoadRule } from '../../lib/loadRule';
import { mainKg, repRange } from '../../lib/loadSuggest';
import { loadPerOf } from '../../lib/run';
import { loadStep } from '../../lib/strength';
import { isWork, workCount } from '../../lib/workSets';
import { Sheet } from '../Sheet';
import { Icon } from '../ui';
import { useCan } from '../../data/access';
import '../../styles/plan-b7.css';

const nf = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const STEPS = [0.25, 0.5, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10];
const NEED: [LoadRule['need'], string][] = [
  ['top', 'Pełny zakres we wszystkich seriach'],
  ['min', 'Zaplanowane powtórzenia'],
  ['none', 'Sam trening wystarczy'],
];
const hint: Record<string, (g: { sets: number; hi: number } | null) => string> = {
  every: () => 'stały krok',
  full: (g) => (g ? `wszystkie ${g.sets} × ${g.hi}` : 'wszystkie serie pełne'),
  rpe: () => 'gdy RPE do 7',
  manual: () => 'tylko Ty zmieniasz',
};

/**
 * „Kiedy dokładać”: zasada przy ćwiczeniu (gotowa albo własna, z nazwą i do ponownego użycia). Zapis trafia do
 * edytowanego planu; zasadę widzą propozycje ciężaru trenera i odtwarzacz podopiecznego.
 */
export function RuleSheet({ exercise, onClose, onSave }: { exercise: PlanExercise; onClose: () => void; onSave: (r: LoadRule | undefined) => void }) {
  const { db, latestDb, apply, ask } = useStore();
  const own = ownRules(db);
  const canOwn = !useCan().staff;
  const [rule, setRule] = useState<LoadRule | undefined>(exercise.rule);
  const [edit, setEdit] = useState<LoadRule | null>(null);
  const range = exercise.groups.filter(isWork).map((g) => repRange(g.reps));
  const r0 = range.find(Boolean);
  const goal = r0 && range.every((x) => x && x[0] === r0[0] && x[1] === r0[1]) ? { sets: workCount(exercise), lo: r0[0], hi: r0[1] } : null;
  const natural = loadStep(mainKg(exercise.groups) ?? 20, exercise.name, loadPerOf(exercise));
  const cur = edit ?? rule;
  const step = cur?.step ?? natural;
  const change = (patch: Partial<LoadRule>) => (edit ? setEdit({ ...edit, ...patch }) : setRule((r) => (r ? { ...r, ...patch } : r)));
  const move = (d: number) => {
    const list = STEPS.includes(step) ? STEPS : [...STEPS, step].sort((a, b) => a - b);
    change({ step: list[Math.max(0, Math.min(list.length - 1, list.indexOf(step) + d))] });
  };
  const isOn = (x: LoadRule) => !!rule && (x.kind === 'custom' ? rule.kind === 'custom' && rule.id === x.id : rule.kind === x.kind);
  // gotowa zasada wraca z krokiem ustawionym w tym ćwiczeniu, dopiero inna zaczyna od zera
  const pick = (x: LoadRule) => !isOn(x) && setRule({ ...x, ...(x.kind !== 'custom' && rule?.step ? { step: rule.step } : {}) });
  const saveOwn = async () => {
    if (!edit) return;
    const r: LoadRule = { ...edit, name: edit.name!.trim().slice(0, 40), step };
    if (!(await apply(saveOwnRule(latestDb(), r), 'Zasada zapisana. Znajdziesz ją przy każdym ćwiczeniu.'))) return;
    setRule(r);
    setEdit(null);
  };

  const stepper = (
    <div className="p7-step">
      <span className="muted small">o ile</span>
      <div className="p7-step-row">
        <button type="button" className="btn btn-secondary p7-sq" aria-label="Mniejszy krok" disabled={step <= STEPS[0]} onClick={() => move(-1)}>
          −
        </button>
        <b className="p7-step-n" aria-live="polite">
          <span key={step}>+{nf(step)} kg</span>
        </b>
        <button type="button" className="btn btn-secondary p7-sq" aria-label="Większy krok" disabled={step >= STEPS[STEPS.length - 1]} onClick={() => move(1)}>
          +
        </button>
      </div>
    </div>
  );

  return (
    <Sheet label="Kiedy dokładać" onClose={onClose}>
      <div className="p7 p7-rule" onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && e.preventDefault()}>
        <div className="between">
          <span className="eyebrow">{edit ? 'Własna zasada' : 'Kiedy dokładać'}</span>
          <button type="button" className="icon-btn" aria-label={edit ? 'Wróć do listy zasad' : 'Zamknij'} onClick={() => (edit ? setEdit(null) : onClose())}>
            <Icon name="x" />
          </button>
        </div>
        <h2 className="p7-disp">{exercise.name || 'Ćwiczenie'}</h2>
        {edit ? (
          <>
            <label className="field">
              <span>Nazwa zasady</span>
              <input className="input" value={edit.name ?? ''} maxLength={40} placeholder="np. Barki po dwóch pełnych" autoFocus onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </label>
            <label className="field">
              <span>Co musi się udać</span>
              <select className="input" value={edit.need} onChange={(e) => setEdit({ ...edit, need: e.target.value as LoadRule['need'] })}>
                {NEED.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <div className="p7-two">
              <label className="field">
                <span>Wysiłek najwyżej (RPE)</span>
                <select className="input" value={edit.rpe ?? ''} onChange={(e) => setEdit({ ...edit, rpe: e.target.value ? Number(e.target.value) : undefined })}>
                  <option value="">bez znaczenia</option>
                  {[6, 7, 7.5, 8, 8.5, 9].map((v) => (
                    <option key={v} value={v}>
                      {nf(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Ile razy z rzędu</span>
                <select className="input" value={edit.times ?? 1} onChange={(e) => setEdit({ ...edit, times: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map((v) => (
                    <option key={v} value={v}>
                      {v === 1 ? '1 trening' : `${v} treningi`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Gdy nie idzie</span>
                <select className="input" value={edit.back?.after ?? ''} onChange={(e) => setEdit({ ...edit, back: e.target.value ? { after: Number(e.target.value), pct: edit.back?.pct ?? 5 } : undefined })}>
                  <option value="">ciężar zostaje</option>
                  <option value="1">cofnij po 1 razie</option>
                  <option value="2">cofnij po 2 razach</option>
                  <option value="3">cofnij po 3 razach</option>
                </select>
              </label>
              {edit.back && (
                <label className="field">
                  <span>O ile cofnąć</span>
                  <select className="input" value={edit.back.pct} onChange={(e) => setEdit({ ...edit, back: { ...edit.back!, pct: Number(e.target.value) } })}>
                    {[2.5, 5, 10, 15].map((v) => (
                      <option key={v} value={v}>
                        {nf(v)}%
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {stepper}
            <p className="muted small p7-sentence">„{ruleSentence(edit, step, goal)}”</p>
            <button type="button" className="btn btn-primary btn-block" disabled={!edit.name?.trim()} onClick={() => void saveOwn()}>
              Zapisz zasadę
            </button>
          </>
        ) : (
          <>
            <div className="p7-rules" role="radiogroup" aria-label="Zasada dokładania">
              {[...RULE_PRESETS.map((p) => p.rule), ...own, ...(rule?.kind === 'custom' && !own.some((o) => o.id === rule.id) ? [rule] : [])].map((x) => (
                <div key={x.id ?? x.kind} className={`p7-rule-row ${isOn(x) ? 'is-on' : ''}`}>
                  <button type="button" role="radio" aria-checked={isOn(x)} className="p7-rule-pick" onClick={() => pick(x)}>
                    <span>
                      <b>{ruleName(x)}</b>
                      <small>{x.kind === 'custom' ? 'Twoja zasada' : hint[x.kind](goal)}</small>
                    </span>
                    <svg className={`p7-stairs ${x.kind === 'manual' ? 'is-dash' : ''}`} viewBox="0 0 74 36" aria-hidden="true">
                      <path d={RULE_SHAPE[x.kind]} pathLength={x.kind === 'manual' ? undefined : 100} />
                    </svg>
                  </button>
                  {x.kind === 'custom' && canOwn && own.some((o) => o.id === x.id) && (
                    <span className="p7-rule-acts">
                      <button type="button" className="icon-btn" aria-label={`Popraw zasadę ${ruleName(x)}`} onClick={() => setEdit({ ...x })}>
                        <Icon name="edit" size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Usuń zasadę ${ruleName(x)}`}
                        onClick={async () => {
                          if (await ask(`Usunąć zasadę „${ruleName(x)}” z listy? Ćwiczenia, które już ją mają, zostają bez zmian.`, { confirm: 'Usuń' })) await apply(dropOwnRule(latestDb(), x.id!), 'Zasada usunięta z listy.');
                        }}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </div>
            {canOwn && (
              <button type="button" className="btn btn-ghost btn-sm p7-own" onClick={() => setEdit({ kind: 'custom', id: uid(), name: '', need: rule?.need ?? 'top', rpe: rule?.rpe, times: rule?.times ?? 1, step: rule?.step, back: rule?.back })}>
                <Icon name="plus" size={16} /> Ułóż własną zasadę
              </button>
            )}
            {rule && rule.kind !== 'manual' && stepper}
            <p className="muted small p7-sentence">{rule ? `„${ruleSentence(rule, step, goal)}”` : 'Bez zasady aplikacja podpowiada tak jak dotąd: gdy wszystkie serie dojdą do górnej granicy.'}</p>
            {rule && <p className="p7-mini p7-sentence">Działa w tym treningu we wszystkich tygodniach planu.</p>}
            <button type="button" className="btn btn-primary btn-block" onClick={() => onSave(rule && rule.kind !== 'manual' ? { ...rule, step } : rule)}>
              Zapisz
            </button>
            {rule && (
              <button type="button" className="link small p7-clear" onClick={() => setRule(undefined)}>
                Bez zasady, jak dotąd
              </button>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
