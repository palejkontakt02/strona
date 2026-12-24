/**
 * Prędkość sztangi z kamery (VBT, wersja beta): czysta logika.
 *
 * Śledzenie: dopasowanie wzorca. Użytkownik wskazuje talerz (górna i dolna krawędź) na podglądzie,
 * wycinamy kwadrat wokół środka talerza z obrazu w odcieniach szarości i na każdej kolejnej klatce szukamy
 * najlepiej pasującego miejsca w okolicy poprzedniej pozycji (suma różnic bezwzględnych po odjęciu średniej
 * jasności, więc zmiana oświetlenia mniej przeszkadza). Wzorzec powoli się odświeża, gdy dopasowanie jest dobre.
 * Wybraliśmy to zamiast nadgarstka z wykrywania sylwetki: talerz to duży, kontrastowy, sztywny obiekt i ma
 * znaną średnicę (skala w metrach), a nadgarstek w przysiadzie czy martwym ciągu bywa zasłonięty.
 *
 * Analiza: wysokość w metrach (skala z średnicy talerza, domyślnie 45 cm), wygładzenie, wykrycie punktów
 * zwrotnych z histerezą, faza koncentryczna = ruch w górę od dołu do góry; średnia prędkość fazy (MCV).
 */

/* ---------- obraz ---------- */

/** RGBA (ImageData.data) → jasność 0–255. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return g;
}

export interface Patch {
  /** Połowa boku kwadratu (bok = 2r + 1). */
  r: number;
  /** Jasność pikseli po odjęciu średniej. */
  data: Float32Array;
}

/** Wycina wzorzec wokół (cx, cy). null, gdy kwadrat wychodzi poza kadr. */
export function cutPatch(gray: Uint8Array, w: number, h: number, cx: number, cy: number, r: number): Patch | null {
  cx = Math.round(cx);
  cy = Math.round(cy);
  if (cx - r < 0 || cy - r < 0 || cx + r >= w || cy + r >= h) return null;
  const side = 2 * r + 1;
  const data = new Float32Array(side * side);
  let sum = 0;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) sum += data[y * side + x] = gray[(cy - r + y) * w + (cx - r + x)];
  const mean = sum / data.length;
  for (let i = 0; i < data.length; i++) data[i] -= mean;
  return { r, data };
}

/** Średni błąd dopasowania wzorca w punkcie (mniej = lepiej); Infinity poza kadrem. Co `step` piksel dla szybkości. */
function sadAt(gray: Uint8Array, w: number, h: number, p: Patch, cx: number, cy: number, step: number): number {
  const { r, data } = p;
  if (cx - r < 0 || cy - r < 0 || cx + r >= w || cy + r >= h) return Infinity;
  const side = 2 * r + 1;
  let sum = 0;
  let n = 0;
  for (let y = 0; y < side; y += step) for (let x = 0; x < side; x += step) (sum += gray[(cy - r + y) * w + (cx - r + x)]), n++;
  const mean = sum / n;
  let err = 0;
  for (let y = 0; y < side; y += step) {
    const row = (cy - r + y) * w + (cx - r);
    for (let x = 0; x < side; x += step) err += Math.abs(gray[row + x] - mean - data[y * side + x]);
  }
  return err / n;
}

export interface Match {
  x: number;
  y: number;
  /** Średni błąd na piksel (0 = idealnie). */
  err: number;
}

/**
 * Szuka wzorca w promieniu `search` wokół (cx, cy): najpierw co 2 piksele, potem dokładnie wokół najlepszego.
 */
export function matchPatch(gray: Uint8Array, w: number, h: number, p: Patch, cx: number, cy: number, search: number): Match {
  cx = Math.round(cx);
  cy = Math.round(cy);
  let best = { x: cx, y: cy, err: Infinity };
  for (let dy = -search; dy <= search; dy += 2)
    for (let dx = -search; dx <= search; dx += 2) {
      const e = sadAt(gray, w, h, p, cx + dx, cy + dy, 2);
      if (e < best.err) best = { x: cx + dx, y: cy + dy, err: e };
    }
  const c = { ...best };
  best = { ...c, err: Infinity };
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const e = sadAt(gray, w, h, p, c.x + dx, c.y + dy, 1);
      if (e < best.err) best = { x: c.x + dx, y: c.y + dy, err: e };
    }
  return best;
}

/** Odświeżenie wzorca (wolne, żeby nie „odpływał”): 80% starego + 20% nowego. */
export function blendPatch(old: Patch, fresh: Patch | null, k = 0.2): Patch {
  if (!fresh || fresh.r !== old.r) return old;
  const data = new Float32Array(old.data.length);
  for (let i = 0; i < data.length; i++) data[i] = old.data[i] * (1 - k) + fresh.data[i] * k;
  return { r: old.r, data };
}

/** Dopasowanie uznajemy za zgubione powyżej tego średniego błędu (jasność 0–255). */
export const LOST_ERR = 38;

/* ---------- kalibracja ---------- */

export const PLATE_DEFAULT_CM = 45;

/** Piksele na metr z dwóch dotknięć (górna i dolna krawędź talerza) i średnicy talerza. */
export function pxPerMeter(a: { x: number; y: number }, b: { x: number; y: number }, plateCm = PLATE_DEFAULT_CM): number | null {
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  if (!(plateCm >= 10 && plateCm <= 60) || d < 8) return null;
  return d / (plateCm / 100);
}

/* ---------- trajektoria ---------- */

export interface Sample {
  /** Czas w sekundach. */
  t: number;
  /** Pozycja środka talerza w pikselach obrazu (y rośnie w dół). */
  y: number;
}

/** Średnia ruchoma (okno nieparzyste, przy brzegach krótsze). */
export function smooth(v: number[], win = 5): number[] {
  const k = Math.max(0, Math.floor(win / 2));
  return v.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(v.length - 1, i + k); j++) (s += v[j]), n++;
    return s / n;
  });
}

export interface BarRep {
  /** Średnia prędkość fazy koncentrycznej (m/s). */
  mcv: number;
  /** Największa prędkość w fazie (m/s). */
  peak: number;
  /** Zakres ruchu (m). */
  rom: number;
  t0: number;
  t1: number;
}

export interface BarOpts {
  /** Histereza punktów zwrotnych (m). */
  hyst?: number;
  /** Najmniejszy zakres liczony jako powtórzenie (m). */
  minRom?: number;
  /** Ile sekund sztanga musi stać na górze, żeby zamknąć ostatnie powtórzenie bez opuszczenia. */
  hold?: number;
  /** Koniec serii — zamknij otwartą fazę w górę. */
  final?: boolean;
}

/**
 * Powtórzenia z trajektorii: punkty zwrotne (zygzak z histerezą), faza koncentryczna = dół → góra.
 * Prędkość średnia liczona bez 2% zakresu na początku i końcu (sztanga dopiero rusza i hamuje).
 */
export function barReps(samples: Sample[], pxPerM: number, o: BarOpts = {}): BarRep[] {
  const hyst = o.hyst ?? 0.04;
  const minRom = o.minRom ?? 0.12;
  const hold = o.hold ?? 0.5;
  if (samples.length < 5 || !(pxPerM > 0)) return [];
  const t = samples.map((s) => s.t);
  const y0 = samples[0].y;
  const hgt = smooth(samples.map((s) => (y0 - s.y) / pxPerM), 5);

  // punkty zwrotne: typ i indeks
  const turns: { kind: 'min' | 'max'; i: number }[] = [];
  let mode: 'unknown' | 'findMax' | 'findMin' = 'unknown';
  let lo = 0;
  let hi = 0;
  for (let i = 1; i < hgt.length; i++) {
    const v = hgt[i];
    if (mode === 'unknown') {
      if (v < hgt[lo]) lo = i;
      if (v > hgt[hi]) hi = i;
      if (v - hgt[lo] >= hyst) (turns.push({ kind: 'min', i: lo }), (mode = 'findMax'), (hi = i));
      else if (hgt[hi] - v >= hyst) (turns.push({ kind: 'max', i: hi }), (mode = 'findMin'), (lo = i));
    } else if (mode === 'findMax') {
      if (v > hgt[hi]) hi = i;
      else if (hgt[hi] - v >= hyst) (turns.push({ kind: 'max', i: hi }), (mode = 'findMin'), (lo = i));
    } else {
      if (v < hgt[lo]) lo = i;
      else if (v - hgt[lo] >= hyst) (turns.push({ kind: 'min', i: lo }), (mode = 'findMax'), (hi = i));
    }
  }
  // ostatnia faza w górę bez opuszczenia: sztanga stoi na górze (np. koniec przysiadu) albo koniec serii
  // (postój liczony od chwili, gdy sztanga doszła blisko góry — szum nie przesuwa go w nieskończoność)
  if (mode === 'findMax') {
    let near = hi;
    while (near > 0 && hgt[near - 1] >= hgt[hi] - hyst / 2) near--;
    if (o.final || t[t.length - 1] - t[near] >= hold) turns.push({ kind: 'max', i: hi });
  }

  const reps: BarRep[] = [];
  for (let k = 0; k + 1 < turns.length; k++) {
    const a = turns[k];
    const b = turns[k + 1];
    if (a.kind !== 'min' || b.kind !== 'max') continue;
    const rom = hgt[b.i] - hgt[a.i];
    if (rom < minRom) continue;
    let s = a.i;
    while (s < b.i && hgt[s] < hgt[a.i] + 0.02 * rom) s++;
    let e = b.i;
    while (e > s && hgt[e] > hgt[b.i] - 0.02 * rom) e--;
    if (e <= s) continue;
    const dt = t[e] - t[s];
    if (!(dt > 0)) continue;
    let peak = 0;
    for (let i = a.i + 1; i <= b.i; i++) {
      const d = t[i] - t[i - 1];
      if (d > 0) peak = Math.max(peak, (hgt[i] - hgt[i - 1]) / d);
    }
    reps.push({ mcv: (hgt[e] - hgt[s]) / dt, peak, rom, t0: t[a.i], t1: t[b.i] });
  }
  return reps;
}

/* ---------- seria ---------- */

export const DROP_DEFAULT = 25;

/** Próg spadku prędkości (%) ustawiony przez trenera; domyślnie 25%. */
export const dropLimit = (v?: number) => (typeof v === 'number' && v >= 5 && v <= 60 ? Math.round(v) : DROP_DEFAULT);

export interface BarSet {
  first: number | null;
  last: number | null;
  best: number | null;
  /** Średnia z powtórzeń (do zapisu w serii). */
  avg: number | null;
  /** Spadek ostatniego powtórzenia względem pierwszego (%), 0 gdy szybciej. */
  drop: number;
  /** Spadek każdego powtórzenia względem pierwszego (%). */
  drops: number[];
  /** Spadek osiągnął próg trenera — kończ serię. */
  stop: boolean;
}

export function barSet(mcv: number[], limitPct = DROP_DEFAULT): BarSet {
  const v = mcv.filter((x) => Number.isFinite(x) && x > 0);
  if (!v.length) return { first: null, last: null, best: null, avg: null, drop: 0, drops: [], stop: false };
  const first = v[0];
  const drops = v.map((x) => Math.max(0, Math.round(((first - x) / first) * 100)));
  const drop = drops[drops.length - 1];
  return {
    first,
    last: v[v.length - 1],
    best: Math.max(...v),
    avg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100,
    drop,
    drops,
    stop: v.length > 1 && drop >= limitPct,
  };
}

/** „0,52 m/s”. */
export const fmtVel = (v: number | null | undefined) => (v == null ? '–' : `${v.toFixed(2).replace('.', ',')} m/s`);
