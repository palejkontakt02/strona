/**
 * Licznik powtórzeń z kamery: czysta logika (bez kamery i bez MediaPipe).
 * Wejście: punkty sylwetki (33 punkty jak w MediaPipe Pose, współrzędne 0–1 względem kadru).
 * Z punktów liczymy jedną miarę ruchu (kąt kolana, kąt łokcia albo wysokość nadgarstków nad barkami),
 * zamieniamy ją na „postęp” 0 (pozycja startowa) … 1 (pełny zakres) i prowadzimy maszynę stanów z histerezą.
 */

export interface Pt {
  x: number;
  y: number;
  z?: number;
  /** Pewność, że punkt jest widoczny (0–1). */
  visibility?: number;
}

export type RepKind = 'squat' | 'pushup' | 'press' | 'pullup';

export const REP_KINDS: { kind: RepKind; label: string; hint: string }[] = [
  { kind: 'squat', label: 'Przysiad', hint: 'kąt kolana, telefon z boku' },
  { kind: 'pushup', label: 'Pompki', hint: 'kąt łokcia, telefon z boku' },
  { kind: 'press', label: 'Wyciskanie', hint: 'wyciskanie nad głowę: nadgarstki względem barków, telefon z przodu' },
  { kind: 'pullup', label: 'Podciąganie', hint: 'barki względem nadgarstków, telefon z przodu' },
];

/** Indeksy punktów MediaPipe Pose. */
export const LM = { lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28 } as const;

/** Rodzaj ruchu z nazwy ćwiczenia (null — nie umiemy zgadnąć, użytkownik wybiera). */
export function repKindByName(name: string): RepKind | null {
  const n = name.toLowerCase();
  if (/podciąg|podciag|pull[- ]?up|chin[- ]?up/.test(n)) return 'pullup';
  if (/pompk|push[- ]?up|pompa/.test(n)) return 'pushup';
  if (/nad głow|nad glow|żołniersk|zolniersk|overhead|\bohp\b|military|wyciskanie stojąc|push press|barki.*wyciskan|wyciskan.*barki|arnold/.test(n)) return 'press';
  if (/przysiad|squat|goblet|pistolet|pistol/.test(n)) return 'squat';
  return null;
}

/** Kąt ABC w stopniach (wierzchołek w B). `aspect` = szerokość / wysokość kadru (x i y w innych skalach). */
export function angleAt(a: Pt, b: Pt, c: Pt, aspect = 1): number {
  const ux = (a.x - b.x) * aspect;
  const uy = a.y - b.y;
  const vx = (c.x - b.x) * aspect;
  const vy = c.y - b.y;
  const nu = Math.hypot(ux, uy);
  const nv = Math.hypot(vx, vy);
  if (!nu || !nv) return NaN;
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (nu * nv)));
  return (Math.acos(cos) * 180) / Math.PI;
}

const dist = (a: Pt, b: Pt, aspect: number) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
const vis = (p: Pt | undefined) => (p ? p.visibility ?? 1 : 0);
const MIN_VIS = 0.5;

/** Strona ciała (lewa / prawa) z lepiej widocznymi punktami; null gdy żadna nie jest pewna. */
function bestSide(lm: Pt[], left: number[], right: number[]): number[] | null {
  const score = (ix: number[]) => Math.min(...ix.map((i) => vis(lm[i])));
  const l = score(left);
  const r = score(right);
  const best = l >= r ? left : right;
  return Math.max(l, r) >= MIN_VIS ? best : null;
}

/**
 * Miara ruchu dla jednej klatki:
 * - przysiad: kąt kolana (biodro–kolano–kostka), stopnie,
 * - pompki: kąt łokcia (bark–łokieć–nadgarstek), stopnie,
 * - wyciskanie i podciąganie: (y barku − y nadgarstka) / długość ręki — 1 to ręka wyprostowana nad barkiem, 0 to nadgarstek na wysokości barku.
 * null — sylwetka niewidoczna.
 */
export function repMetric(kind: RepKind, lm: Pt[], aspect = 1): number | null {
  if (!lm || lm.length < 29) return null;
  if (kind === 'squat') {
    const s = bestSide(lm, [LM.lHip, LM.lKn, LM.lAn], [LM.rHip, LM.rKn, LM.rAn]);
    if (!s) return null;
    const a = angleAt(lm[s[0]], lm[s[1]], lm[s[2]], aspect);
    return Number.isFinite(a) ? a : null;
  }
  if (kind === 'pushup') {
    const s = bestSide(lm, [LM.lSh, LM.lEl, LM.lWr], [LM.rSh, LM.rEl, LM.rWr]);
    if (!s) return null;
    const a = angleAt(lm[s[0]], lm[s[1]], lm[s[2]], aspect);
    return Number.isFinite(a) ? a : null;
  }
  // wyciskanie / podciąganie: średnia z widocznych stron
  const sides = [
    [LM.lSh, LM.lEl, LM.lWr],
    [LM.rSh, LM.rEl, LM.rWr],
  ].filter((ix) => ix.every((i) => vis(lm[i]) >= MIN_VIS));
  if (!sides.length) return null;
  const vals = sides
    .map(([sh, el, wr]) => {
      const len = dist(lm[sh], lm[el], aspect) + dist(lm[el], lm[wr], aspect);
      return len > 0.01 ? (lm[sh].y - lm[wr].y) / len : NaN;
    })
    .filter(Number.isFinite);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

/** Pozycja startowa i pełny zakres dla każdego ruchu (w jednostkach `repMetric`). */
export const REP_RANGE: Record<RepKind, { start: number; full: number }> = {
  squat: { start: 165, full: 100 }, // stoisz ~170°, pełny przysiad ~90–100° (udo równolegle)
  pushup: { start: 160, full: 95 }, // ręce proste ~170°, klatka nisko ~90°
  press: { start: 0.1, full: 0.9 }, // sztanga przy barkach → ręce wyprostowane nad głową
  pullup: { start: 0.9, full: 0.3 }, // zwis na prostych rękach → broda nad drążkiem
};

/** Progi histerezy na skali postępu 0–1. */
export const REP_TH = { back: 0.25, leave: 0.4, full: 0.85 } as const;

export const progressOf = (kind: RepKind, m: number) => {
  const r = REP_RANGE[kind];
  return (m - r.start) / (r.full - r.start);
};

export type RepPhase = 'wait' | 'top' | 'moving';

export interface RepState {
  kind: RepKind;
  phase: RepPhase;
  reps: number;
  shallow: number;
  /** Największy postęp w bieżącym ruchu. */
  peak: number;
  /** Wygładzony postęp (EMA). */
  p: number | null;
  /** Klatki bez sylwetki z rzędu. */
  lost: number;
  /** Ostatnie zdarzenie (do komunikatu na ekranie). */
  last?: 'rep' | 'shallow';
}

export const initRep = (kind: RepKind): RepState => ({ kind, phase: 'wait', reps: 0, shallow: 0, peak: 0, p: null, lost: 0 });

/** Wygładzanie postępu (0 = brak, 1 = tylko bieżąca klatka). */
const ALPHA = 0.5;
/** Po tylu klatkach bez sylwetki zaczynamy od pozycji startowej (bez liczenia rozpoczętego ruchu). */
const LOST_RESET = 45;

/**
 * Jeden krok maszyny stanów.
 * wait — czekamy na pozycję startową (bez niej nic nie liczymy),
 * top — w pozycji startowej; wyjście ponad `leave` zaczyna ruch,
 * moving — w ruchu, pamiętamy największy zakres; powrót poniżej `back` kończy powtórzenie:
 * pełne (szczyt ≥ `full`) dolicza powtórzenie, krótsze to płytkie powtórzenie (nie liczy się).
 */
export function stepRep(s: RepState, metric: number | null): { state: RepState; event?: 'rep' | 'shallow' } {
  if (metric == null || !Number.isFinite(metric)) {
    const lost = s.lost + 1;
    if (lost >= LOST_RESET && s.phase !== 'wait') return { state: { ...s, lost, phase: 'wait', peak: 0, p: null } };
    return { state: { ...s, lost } };
  }
  const raw = progressOf(s.kind, metric);
  const p = s.p == null ? raw : s.p + ALPHA * (raw - s.p);
  const base = { ...s, p, lost: 0 };
  if (s.phase === 'wait') return { state: p <= REP_TH.back ? { ...base, phase: 'top', peak: 0 } : base };
  if (s.phase === 'top') return { state: p >= REP_TH.leave ? { ...base, phase: 'moving', peak: p } : base };
  // moving
  const peak = Math.max(s.peak, p);
  if (p > REP_TH.back) return { state: { ...base, peak } };
  if (peak >= REP_TH.full) return { state: { ...base, phase: 'top', peak: 0, reps: s.reps + 1, last: 'rep' }, event: 'rep' };
  return { state: { ...base, phase: 'top', peak: 0, shallow: s.shallow + 1, last: 'shallow' }, event: 'shallow' };
}

/** Cały przebieg naraz (testy, nagrany przebieg). */
export function countReps(kind: RepKind, frames: (Pt[] | null)[], aspect = 1): RepState {
  let s = initRep(kind);
  for (const f of frames) s = stepRep(s, f ? repMetric(kind, f, aspect) : null).state;
  return s;
}

/** Podpowiedź na ekranie licznika. */
export function repHint(s: RepState, visible: boolean): string {
  if (!visible) return 'Nie widzę sylwetki. Ustaw telefon tak, żeby było widać całe ciało.';
  if (s.phase === 'wait') return s.kind === 'pullup' ? 'Zawiśnij na prostych rękach, żeby zacząć.' : s.kind === 'press' ? 'Ustaw sztangę przy barkach, żeby zacząć.' : 'Ustaw się w pozycji startowej, żeby zacząć.';
  if (s.last === 'shallow') return s.kind === 'squat' ? 'Płytkie powtórzenie, nie liczę. Zejdź niżej.' : s.kind === 'pushup' ? 'Płytkie powtórzenie, nie liczę. Opuść klatkę niżej.' : 'Niepełny zakres, nie liczę.';
  return 'Liczę. Rób powtórzenia w pełnym zakresie.';
}
