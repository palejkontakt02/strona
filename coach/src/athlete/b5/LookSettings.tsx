import { useEffect, useState } from 'react';
import { lookAttrs, LOOK_KEY, modeOf, parseLook, TEXT_SIZES, THEME_MODES, type Look, type ThemeMode } from '../../lib/appearance';
import { clearPalette, getPalette, hasOwnPalette, setPalette } from '../../theme';
import '../../styles/b5-podopieczny.css';

const read = (): Look => {
  try {
    return parseLook(localStorage.getItem(LOOK_KEY));
  } catch {
    return parseLook(null);
  }
};
function applyLook(l: Look) {
  const a = lookAttrs(l);
  const root = document.documentElement;
  if (a.textsize) root.dataset.textsize = a.textsize;
  else delete root.dataset.textsize;
  if (a.contrast) root.dataset.contrast = a.contrast;
  else delete root.dataset.contrast;
}

/** Rozmiar tekstu i kontrast podopiecznego na <html>; po wyjściu z aplikacji podopiecznego (podgląd trenera) wracają domyślne. */
export function useAthleteLook(on: boolean) {
  useEffect(() => {
    if (!on) return;
    applyLook(read());
    return () => applyLook({ size: 0, contrast: false });
  }, [on]);
}

/** Ustawienia podopiecznego: jasny / ciemny / auto, trzy rozmiary tekstu, większy kontrast (na tym telefonie). */
export function LookSettings() {
  const [mode, setMode] = useState<ThemeMode | null>(() => modeOf(getPalette(), hasOwnPalette()));
  const [look, setLook] = useState<Look>(read);
  const pick = (m: ThemeMode) => {
    if (m === 'auto') clearPalette();
    else setPalette(m === 'light' ? 'biel' : 'mono');
    setMode(m);
  };
  const save = (l: Look) => {
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify(l));
    } catch {
      /* do zamknięcia karty */
    }
    applyLook(l);
    setLook(l);
  };
  return (
    <div className="b5-look">
      <p className="eyebrow">Motyw</p>
      <div className="seg" role="radiogroup" aria-label="Motyw">
        {THEME_MODES.map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? 'active' : ''} onClick={() => pick(k)}>
            {l}
          </button>
        ))}
      </div>
      <p className="muted small">{mode === 'auto' ? 'Auto: jak w ustawieniach telefonu.' : mode === null ? 'Masz wybrany inny motyw kolorystyczny (niżej).' : 'Zostaje tak, niezależnie od ustawień telefonu.'}</p>
      <p className="eyebrow">Rozmiar tekstu</p>
      <div className="seg b5-look-size" role="radiogroup" aria-label="Rozmiar tekstu">
        {TEXT_SIZES.map((l, i) => (
          <button key={l} type="button" role="radio" aria-checked={look.size === i} className={look.size === i ? 'active' : ''} onClick={() => save({ ...look, size: i as Look['size'] })}>
            <span style={{ fontSize: `${[13, 15, 17][i]}px` }}>A</span> {l}
          </button>
        ))}
      </div>
      <label className="check b5-look-contrast">
        <input type="checkbox" role="switch" checked={look.contrast} onChange={(e) => save({ ...look, contrast: e.target.checked })} />
        <span>
          Większy kontrast
          <small className="muted"> ciemniejsze szare napisy i wyraźniejsze linie</small>
        </span>
      </label>
    </div>
  );
}
