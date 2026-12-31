import { useState } from 'react';
import { DARK_ONLY_LOOKBOOK, getPalette, getStyle, PALETTES, setPalette, setStyle, STYLES, type PaletteId, type StyleId } from '../theme';

/** Wybór motywu kolorystycznego (zapisywany na tym urządzeniu) — u trenera w ustawieniach, u podopiecznego w „Ustawienia”. */
export function PalettePicker() {
  const [palette, setPal] = useState<PaletteId>(getPalette());
  const [style, setSt] = useState<StyleId>(getStyle());
  return (
    <>
    <div className="seg style-pick" role="radiogroup" aria-label="Wygląd">
      {STYLES.map((x) => (
        <button key={x.id} type="button" role="radio" aria-checked={style === x.id} className={style === x.id ? 'active' : ''} onClick={() => (setStyle(x.id), setSt(x.id))}>
          {x.name}
        </button>
      ))}
    </div>
    <div className="palettes" role="radiogroup" aria-label="Motyw kolorystyczny">
      {PALETTES.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={palette === p.id}
          className={`palette ${palette === p.id ? 'active' : ''}`}
          onClick={() => {
            setPalette(p.id);
            setPal(p.id);
          }}
        >
          <span className="swatch" style={{ background: p.bg }}>
            <i style={{ background: p.accent }} />
          </span>
          {p.name}
        </button>
      ))}
    </div>
    {style !== 'lookbook' && DARK_ONLY_LOOKBOOK.includes(palette) && (
      <p className="muted small palette-note">Ten motyw działa w wyglądzie „Kanciasty”. W wyglądzie „Nowoczesny” i „Sportowy” aplikacja zostaje jasna, jak w motywie „Biały”.</p>
    )}
    </>
  );
}
