import { ENERGY_WORDS, FEEL_TAGS, type WorkoutFeel } from '../lib/playerFocus';
import '../styles/player-focus.css';

/**
 * Ocena treningu, część szczegółowa (pod skalą wysiłku 0–10, która zostaje bez zmian):
 * co było najtrudniejsze, energia 1–5 i krótkie dopiski jednym dotknięciem. Wszystko nieobowiązkowe.
 */
export function FinishDetail({ feel, onChange, exNames }: { feel: WorkoutFeel | undefined; onChange: (f: WorkoutFeel) => void; exNames: string[] }) {
  const f = feel ?? {};
  const tags = f.tags ?? [];
  return (
    <div className="fd">
      {exNames.length > 1 && (
        <div className="field">
          <span>Co było najtrudniejsze? (opcjonalnie)</span>
          <div className="fd-chips" role="radiogroup" aria-label="Najtrudniejsze ćwiczenie">
            {exNames.map((n) => (
              <button key={n} type="button" role="radio" aria-checked={f.hardest === n} className={`chip-btn${f.hardest === n ? ' active' : ''}`} onClick={() => onChange({ ...f, hardest: f.hardest === n ? undefined : n })}>
                {n}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="scale-h">
        <span>Energia na treningu (opcjonalnie)</span>
        <span className="muted small">1 = brak sił · 5 = pełna moc</span>
      </div>
      <div className="scale fd-energy" role="radiogroup" aria-label="Energia na treningu">
        {[1, 2, 3, 4, 5].map((v) => (
          <button key={v} type="button" role="radio" aria-checked={f.energy === v} aria-label={`${v}: ${ENERGY_WORDS[v]}`} className={f.energy === v ? 'active' : ''} onClick={() => onChange({ ...f, energy: f.energy === v ? undefined : v })}>
            {v}
          </button>
        ))}
      </div>
      {f.energy != null && <p className="srpe-word small">{f.energy}: {ENERGY_WORDS[f.energy]}</p>}
      <div className="field">
        <span>Coś jeszcze? (opcjonalnie)</span>
        <div className="fd-chips" role="group" aria-label="Dopiski do treningu">
          {FEEL_TAGS.map((t) => (
            <button key={t} type="button" aria-pressed={tags.includes(t)} className={`chip-btn${tags.includes(t) ? ' active' : ''}`} onClick={() => onChange({ ...f, tags: tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t] })}>
              {t}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
