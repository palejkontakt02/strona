/**
 * 223: ciężar przewija się jak licznik. Kolumny cyfr między starą a nową wartością, ustawione względem przecinka.
 * Czysta logika; rysuje athlete/ruch/Odo.tsx.
 */
export interface OdoColumn {
  /** Znaki od góry do dołu taśmy. */
  strip: string[];
  /** Pozycja na taśmie przed ruchem i po nim. */
  from: number;
  to: number;
}

const split = (v: string): [string, string] => {
  const [a, b = ''] = v.trim().replace('.', ',').split(',');
  return [a, b];
};

const plain = (v: string) => /^\d{1,4}([.,]\d{1,2})?$/.test(v.trim());

/** Kolumny licznika albo `null`, gdy nie ma czego przewijać (ta sama wartość, wpis inny niż liczba). */
export function odoColumns(from: string, to: string): { dir: 1 | -1; columns: OdoColumn[] } | null {
  if (!plain(from) || !plain(to)) return null;
  const a = Number(from.trim().replace(',', '.'));
  const b = Number(to.trim().replace(',', '.'));
  if (a === b) return null;
  const dir = b > a ? 1 : -1;
  const [ai, af] = split(from);
  const [bi, bf] = split(to);
  const n = Math.max(ai.length, bi.length);
  const m = Math.max(af.length, bf.length);
  const left = [...ai.padStart(n, ' ')].map((c, i) => [c, bi.padStart(n, ' ')[i]]);
  const right = m ? [[af ? ',' : ' ', bf ? ',' : ' '], ...[...af.padEnd(m, ' ')].map((c, i) => [c, bf.padEnd(m, ' ')[i]])] : [];
  const columns = [...left, ...right].map(([x, y]): OdoColumn => {
    if (x === y) return { strip: [y], from: 0, to: 0 };
    const path = [x];
    if (/\d/.test(x) && /\d/.test(y)) for (let d = Number(x); d !== Number(y); ) path.push(String((d = (d + dir + 10) % 10)));
    else path.push(y);
    // w górę: nowa cyfra wjeżdża z dołu; w dół: z góry
    return dir > 0 ? { strip: path, from: 0, to: path.length - 1 } : { strip: path.reverse(), from: path.length - 1, to: 0 };
  });
  return { dir, columns };
}
