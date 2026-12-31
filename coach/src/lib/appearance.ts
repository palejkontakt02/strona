/*
 * Wygląd aplikacji podopiecznego: jasny, ciemny albo jak w telefonie oraz trzy rozmiary tekstu i wyższy kontrast.
 * Wybór zapisuje się na tym telefonie (localStorage). Motyw korzysta z istniejących motywów „Biały” i „Czarny”.
 */

export type ThemeMode = 'light' | 'dark' | 'auto';
export const THEME_MODES: [ThemeMode, string][] = [
  ['light', 'Jasny'],
  ['dark', 'Ciemny'],
  ['auto', 'Auto'],
];
export const TEXT_SIZES = ['standardowy', 'większy', 'największy'] as const;
/** Skala kroju dla kolejnych rozmiarów (procent rozmiaru bazowego). */
export const TEXT_SCALE = [100, 112.5, 125] as const;

export interface Look {
  /** 0 standardowy, 1 większy, 2 największy. */
  size: 0 | 1 | 2;
  contrast: boolean;
}

export const LOOK_KEY = 'fitowa-ath-look';

export function parseLook(raw: string | null | undefined): Look {
  try {
    const v = JSON.parse(raw ?? '') as Partial<Look>;
    return { size: v.size === 1 || v.size === 2 ? v.size : 0, contrast: v.contrast === true };
  } catch {
    return { size: 0, contrast: false };
  }
}

/** Motyw z identyfikatora palety: własny wybór „Biały” = jasny, „Czarny” = ciemny, brak wyboru = auto. */
export function modeOf(palette: string, own: boolean): ThemeMode | null {
  if (!own) return 'auto';
  return palette === 'biel' ? 'light' : palette === 'mono' ? 'dark' : null;
}

/** Atrybuty na <html>: rozmiar tekstu i kontrast (CSS: styles/b5-podopieczny.css). */
export function lookAttrs(l: Look): { textsize?: string; contrast?: string } {
  return { ...(l.size ? { textsize: String(l.size) } : {}), ...(l.contrast ? { contrast: '1' } : {}) };
}
