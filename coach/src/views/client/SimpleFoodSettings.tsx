import { useState } from 'react';
import { Card, Icon } from '../../components/ui';
import { put } from '../../data/db';
import { useStore } from '../../data/store';
import type { Client } from '../../domain';
import { uid } from '../../format';
import { todayISO } from '../../lib/dates';
import { cleanSimpleFood, fmtSleep, goalRate, MAX_SIMPLE_GOALS, SIMPLE_PRESETS, sleepGoal, SLEEP_MAX, SLEEP_MIN, weekAverages, type SimpleFood, type SimpleGoal } from '../../lib/dayExtra';
import '../../styles/b5-trener.css';

/** Trener: proste cele żywieniowe dla tej osoby (bez liczenia kalorii), cel snu i wykonanie z 28 dni. */
export function SimpleFoodSettings({ client }: { client: Client }) {
  const { apply, toast } = useStore();
  const today = todayISO();
  const saved = client.simpleFood;
  const [draft, setDraft] = useState<SimpleFood>(saved ?? { on: false, goals: SIMPLE_PRESETS.slice(0, 3) });
  const [sleep, setSleep] = useState(sleepGoal(client));
  const dirty = JSON.stringify(cleanSimpleFood(draft)) !== JSON.stringify(cleanSimpleFood(saved)) || sleep !== sleepGoal(client);
  const setGoal = (i: number, g: Partial<SimpleGoal>) => setDraft({ ...draft, goals: draft.goals.map((x, n) => (n === i ? { ...x, ...g } : x)) });
  const avg = weekAverages(client.dayLog, client.dayExtra, today);
  const save = async () => {
    const clean = cleanSimpleFood(draft);
    if (draft.on && !clean?.goals.length) return toast('Dodaj przynajmniej jeden cel z nazwą.');
    const next: Client = { ...client, sleepGoalMin: sleep };
    if (clean) next.simpleFood = clean;
    else delete next.simpleFood;
    await apply([put('clients', next)], clean?.on ? 'Proste cele zapisane. Podopieczny zobaczy je na ekranie „Dziś”.' : 'Zapisane.');
  };
  return (
    <Card title="Proste cele żywieniowe" className="b5-simple">
      <label className="check">
        <input type="checkbox" role="switch" checked={draft.on} onChange={(e) => setDraft({ ...draft, on: e.target.checked })} />
        <span>
          Włącz proste cele dla: {client.name.split(' ')[0]}
          <small className="muted"> porcje i szklanki do odhaczenia, bez liczenia kalorii</small>
        </span>
      </label>
      {draft.on && (
        <>
          <ul className="b5-simple-list">
            {draft.goals.map((g, i) => (
              <li key={g.id}>
                <input className="input" value={g.title} maxLength={40} onChange={(e) => setGoal(i, { title: e.target.value })} placeholder="np. Porcja białka" aria-label={`Cel ${i + 1}: nazwa`} />
                <input className="input b5-simple-n" inputMode="numeric" value={g.target} onChange={(e) => setGoal(i, { target: Math.max(1, Math.min(12, parseInt(e.target.value, 10) || 1)) })} aria-label={`Cel ${i + 1}: ile razy dziennie`} />
                <span className="muted small">razy</span>
                <span className="small b5-simple-rate" title="Dni z wykonanym celem w ostatnich 28 dniach">{saved?.goals.some((x) => x.id === g.id) ? `${goalRate(g, client.dayExtra, today)}%` : 'nowy'}</span>
                <button type="button" className="icon-btn" aria-label={`Usuń cel: ${g.title || i + 1}`} onClick={() => setDraft({ ...draft, goals: draft.goals.filter((_, n) => n !== i) })}>
                  <Icon name="trash" size={16} />
                </button>
              </li>
            ))}
          </ul>
          {draft.goals.length < MAX_SIMPLE_GOALS && (
            <div className="repeat-chips" role="group" aria-label="Dodaj cel">
              {SIMPLE_PRESETS.filter((p) => !draft.goals.some((g) => g.id === p.id)).map((p) => (
                <button key={p.id} type="button" className="chip-btn" onClick={() => setDraft({ ...draft, goals: [...draft.goals, p] })}>
                  + {p.title}
                </button>
              ))}
              <button type="button" className="chip-btn" onClick={() => setDraft({ ...draft, goals: [...draft.goals, { id: uid().slice(0, 12), title: '', target: 1 }] })}>
                + własny
              </button>
            </div>
          )}
          <p className="muted small">Procent to dni z wykonanym celem w ostatnich 28 dniach.</p>
        </>
      )}
      <label className="b5-simple-sleep">
        <span>
          Cel snu: <b>{fmtSleep(sleep)}</b>
        </span>
        <input type="range" min={SLEEP_MIN + 120} max={SLEEP_MAX - 120} step={15} value={sleep} onChange={(e) => setSleep(Number(e.target.value))} aria-valuetext={fmtSleep(sleep)} />
      </label>
      <p className="muted small">
        Średnia z 7 dni: sen {avg.sleepMin != null ? fmtSleep(avg.sleepMin) : 'brak wpisów'}, kroki {avg.steps != null ? avg.steps.toLocaleString('pl-PL') : 'brak wpisów'}. Podopieczny wpisuje je suwakiem na ekranie „Dziś”.
      </p>
      {dirty && (
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()}>
          Zapisz
        </button>
      )}
    </Card>
  );
}
