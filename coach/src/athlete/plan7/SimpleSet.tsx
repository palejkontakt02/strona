import { useState, type CSSProperties } from 'react';
import { useStore } from '../../data/store';
import type { Client, PlanExercise, PlanWorkout } from '../../domain';
import { plural } from '../../format';
import { parseTempo } from '../../lib/parse';
import { cardioByName } from '../../lib/run';
import { repBlocks, reserveText, simpleOn, tempoOf, tempoWords } from '../../lib/simpleWords';
import { uiPref } from '../../lib/uiPrefs';
import { isWork, workCount } from '../../lib/workSets';
import { useOwnApp } from '../ownApp';
import '../../styles/plan-b7.css';

/**
 * Prosty opis albo pełny zapis. Podopieczny przełącza sam i zapisuje się to na jego koncie; w podglądzie trenera
 * przełącznik działa tylko na ekranie. `available`: trener włączył prosty opis.
 */
export function useSimpleWords(client: Client | undefined): { on: boolean; available: boolean; flip: () => void } {
  const { saveClientEntry } = useStore();
  const own = useOwnApp();
  const [local, setLocal] = useState<boolean | null>(null);
  const available = !!client?.simpleWords?.on;
  const on = available && (local ?? simpleOn(client));
  return {
    on,
    available,
    flip: () => {
      if (!client) return;
      if (own) void saveClientEntry(client.id, 'uiPrefs', { id: 'fullWords', value: uiPref(client, 'fullWords') === '1' ? '0' : '1' });
      else setLocal(!on);
    },
  };
}

export const SimpleSwitch = ({ on, flip }: { on: boolean; flip: () => void }) => (
  <button type="button" className="link small p7-simple-sw" onClick={flip}>
    {on ? 'Pokaż pełny zapis trenera' : 'Pokaż prosty opis'}
  </button>
);

/** Powtórzenia jako kratki: pełne do zrobienia, puste w zapasie. */
export function RepBlocks({ reps, rpe, unit }: { reps: string; rpe?: string; unit?: string }) {
  const b = unit ? null : repBlocks(reps, rpe);
  const spare = reserveText(rpe);
  if (!b && !spare) return null;
  return (
    <div className="p7 p7-reps">
      {b && (
        <div className="p7-rep" role="img" aria-label={`${b.todo} ${plural(b.todo, 'powtórzenie', 'powtórzenia', 'powtórzeń')}${b.spare ? ` i ${b.spare} w zapasie` : ''}`} style={{ gridTemplateColumns: `repeat(${Math.max(10, b.todo + b.spare) > 10 ? Math.ceil((b.todo + b.spare) / 2) : Math.max(6, b.todo + b.spare)}, minmax(0, 1fr))` }}>
          {Array.from({ length: b.todo + b.spare }, (_, i) => (
            <i key={i} className={i >= b.todo ? 'is-spare' : ''} style={{ '--i': i } as CSSProperties} />
          ))}
        </div>
      )}
      <div className="p7-rep-txt">
        <b>{b ? `Zrób ${b.todo}` : ''}</b>
        <b>{spare}</b>
      </div>
    </div>
  );
}

/** Tempo jako ruch: w dół, zatrzymanie, w górę. */
export function TempoDraw({ tempo }: { tempo: [number, number, number, number] | null }) {
  const t = tempoWords(tempo);
  if (!t) return null;
  return (
    <svg className="p7 p7-tem" viewBox="0 0 302 158" role="img" aria-label={t.label}>
      <path pathLength="1" d={t.top ? 'M22 28L130 122H176L220 28H280' : t.bottom ? 'M22 28L150 122H200L240 28' : 'M22 28L165 122L240 28'} />
      <circle cx={t.top ? 280 : 240} cy="28" r="8" />
      <text x={t.top ? 84 : 96} y="56">
        {t.down}
      </text>
      {t.bottom && (
        <text x={t.top ? 153 : 175} y="148" textAnchor="middle">
          {t.bottom}
        </text>
      )}
      <text x={t.top ? 206 : 231} y="86">
        {t.up}
      </text>
      {t.top && (
        <text x="296" y="14" textAnchor="end">
          {t.top}
        </text>
      )}
    </svg>
  );
}

const one = (e: PlanExercise, k: 'reps' | 'rpe' | 'load') => {
  const v = [...new Set(e.groups.filter(isWork).map((g) => g[k].trim()).filter(Boolean))];
  return v.length === 1 ? v[0] : '';
};

/** Podgląd treningu zwykłymi zdaniami (zamiast tabeli z RPE i tempem). */
export function SimpleWorkout({ workout }: { workout: PlanWorkout }) {
  return (
    <ol className="p7 p7-plain">
      {workout.exercises
        .filter((e) => e.name.trim())
        .map((e) => {
          const n = workCount(e);
          const reps = one(e, 'reps');
          const load = one(e, 'load');
          const t = tempoOf({ tempo: parseTempo(e.notes), notes: e.notes });
          const words = tempoWords(t.tempo);
          const note = t.notes.replace(/(tempo\s*:?\s*)?\b[0-9x]\s*-\s*[0-9x]\s*-\s*[0-9x](\s*-\s*[0-9x])?/gi, '').replace(/^[\s.,;·-]+|[\s,;·-]+$/g, '');
          const cardio = e.cardio ?? cardioByName(e.name);
          return (
            <li key={e.id}>
              <b>{e.name}</b>
              <span>
                {cardio ? (reps ? `${n > 1 ? `${n} razy po ` : ''}${reps}${/^\d+$/.test(reps) ? ' min' : ''}` : 'odcinki zobaczysz w treningu') : `${n} ${plural(n, 'seria', 'serie', 'serii')}${reps ? ` po ${reps}` : ', powtórzenia zobaczysz w treningu'}${/^\d+([.,]\d+)?$/.test(load) ? `, ${load.replace('.', ',')} kg` : ''}`}
              </span>
              {!cardio && reserveText(one(e, 'rpe')) && <span>{reserveText(one(e, 'rpe'))}</span>}
              {words && <span>{words.label}</span>}
              {note && <span className="muted">{note}</span>}
            </li>
          );
        })}
    </ol>
  );
}
