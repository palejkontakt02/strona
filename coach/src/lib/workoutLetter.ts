/** 228: nazwa treningu na dwie części, wielka litera („A”) i reszta („Dół ciała”). Bez litery w nazwie: sama nazwa. */
export function workoutLetter(name: string): { letter: string | null; title: string } {
  const n = name.trim();
  const up = (t: string) => t.charAt(0).toLocaleUpperCase('pl') + t.slice(1);
  const head = n.match(/^(?:trening|dzień|jednostka)?\s*([A-Z]\d?)\s*(?:[-–—:.,)]\s*|\s+\()(\S.*?)\)?$/i);
  // pojedyncza mała litera na początku zdania („w domu”) to nie oznaczenie treningu
  if (head && head[1][0] === head[1][0].toUpperCase()) return { letter: head[1], title: up(head[2]) };
  const tail = n.match(/^(.*\S)\s*[,–—-]\s*(?:trening|dzień)\s+([A-Z]\d?)$/i);
  if (tail && tail[2][0] === tail[2][0].toUpperCase()) return { letter: tail[2], title: up(tail[1]) };
  const only = n.match(/^(?:[Tt]rening|[Dd]zień|[Jj]ednostka)?\s*([A-Z]\d?)$/);
  if (only) return { letter: only[1], title: `Trening ${only[1]}` };
  return { letter: null, title: up(n) };
}
