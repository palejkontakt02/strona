/**
 * Skrót z klawiatury w edytorze planu: „4x8 80” → 4 serie, 8 powtórzeń, 80 kg. Także „4x8”, „3x30s”, „5x5 75%”,
 * „4x8-10 80 @8”, „3 x 10 x 20”. Cokolwiek innego → null (wpis zostaje zwykłym tekstem).
 */
export interface Shorthand {
  sets: string;
  reps: string;
  load?: string;
  rpe?: string;
}

const REPS = String.raw`\d{1,3}(?:\s*[-–]\s*\d{1,3})?(?:\s*\/\s*str\.?)?|\d{1,2}:\d{2}|\d{1,3}\s*(?:s|min)|amrap|max`;
const RE = new RegExp(String.raw`^\s*(\d{1,2})\s*[x×*]\s*(${REPS})(?:(?:\s*[x×*]\s*|\s+)([+-]?\d{1,3}(?:[.,]\d{1,2})?)\s*(kg|%)?)?(?:\s*(?:@|rpe)\s*(\d{1,2}(?:[.,]\d)?))?\s*$`, 'i');

export function parseShorthand(text: string): Shorthand | null {
  const m = text.match(RE);
  if (!m) return null;
  const sets = Number(m[1]);
  if (sets < 1 || sets > 20) return null;
  const rpe = m[5] ? Number(m[5].replace(',', '.')) : null;
  if (rpe != null && (rpe < 1 || rpe > 10)) return null;
  return {
    sets: String(sets),
    reps: m[2].replace(/\s*[-–]\s*/, '-').replace(/\s+(?=s$|min$)/i, ' ').trim(),
    ...(m[3] ? { load: `${m[3]}${m[4] === '%' ? '%' : ''}` } : {}),
    ...(m[5] ? { rpe: m[5] } : {}),
  };
}

/** Wpis wygląda na początek skrótu („4x”, „4x8 ”) i pole nie powinno go jeszcze traktować jak zwykłej liczby. */
export const looksShorthand = (text: string) => /^\s*\d{1,2}\s*[x×*]/i.test(text);
