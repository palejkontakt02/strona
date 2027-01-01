/**
 * Stoper trybów w prowadzeniu treningu: EMOM, AMRAP, tabata i tempo. Stan liczony z czasu, który upłynął
 * (pauza nie gubi sekund, zegar nie „pływa”). Czyste funkcje (testy: modeTimer.test.ts).
 */

export type TimerMode = 'emom' | 'amrap' | 'tabata' | 'tempo';

export const TIMER_MODES: [TimerMode, string][] = [
  ['emom', 'EMOM'],
  ['amrap', 'AMRAP'],
  ['tabata', 'Tabata'],
  ['tempo', 'Tempo'],
];

export interface TimerState {
  /** Mała linia nad cyframi: „minuta 4 z 10”, „praca · runda 3 z 8”. */
  label: string;
  /** Duże cyfry: sekundy do końca bieżącego odcinka. */
  left: number;
  /** Numer bieżącego odcinka (zmiana = sygnał). */
  step: number;
  /** Rodzaj odcinka do koloru i sygnału. */
  kind: 'work' | 'rest' | 'phase';
  done: boolean;
}

export interface EmomCfg {
  /** Długość rundy (s), zwykle 60. */
  every: number;
  rounds: number;
}
export interface AmrapCfg {
  minutes: number;
}
export interface TabataCfg {
  work: number;
  rest: number;
  rounds: number;
}
export interface TempoCfg {
  /** Opuszczanie, pauza w dole, podnoszenie, pauza w górze (s). */
  phases: [number, number, number, number];
  reps: number;
}

export const clampInt = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number.isFinite(v) ? v : min)));

const DONE = (label: string): TimerState => ({ label, left: 0, step: -1, kind: 'work', done: true });

/** EMOM: co `every` sekund nowa runda. */
export function emomAt(t: number, c: EmomCfg): TimerState {
  const every = clampInt(c.every, 10, 600);
  const rounds = clampInt(c.rounds, 1, 99);
  if (t >= every * rounds) return DONE(`${rounds} z ${rounds} rund`);
  const r = Math.floor(t / every);
  const unit = every === 60 ? 'minuta' : 'runda';
  return { label: `${unit} ${r + 1} z ${rounds}`, left: Math.ceil(every - (t - r * every)), step: r, kind: 'work', done: false };
}

/** AMRAP: jedno odliczanie w dół; rundy trener dolicza dotknięciem. */
export function amrapAt(t: number, c: AmrapCfg, rounds = 0): TimerState {
  const total = clampInt(c.minutes, 1, 90) * 60;
  if (t >= total) return DONE(`koniec · ${rounds} ${rounds === 1 ? 'runda' : rounds >= 2 && rounds <= 4 ? 'rundy' : 'rund'}`);
  return { label: `rundy: ${rounds}`, left: Math.ceil(total - t), step: 0, kind: 'work', done: false };
}

/** Tabata: praca i przerwa na zmianę; po ostatniej pracy nie ma już przerwy. */
export function tabataAt(t: number, c: TabataCfg): TimerState {
  const work = clampInt(c.work, 5, 300);
  const rest = clampInt(c.rest, 0, 300);
  const rounds = clampInt(c.rounds, 1, 50);
  const total = rounds * work + (rounds - 1) * rest;
  if (t >= total) return DONE(`${rounds} z ${rounds} rund`);
  const cyc = work + rest;
  const r = Math.floor(t / cyc);
  const into = t - r * cyc;
  const inWork = into < work;
  return {
    label: `${inWork ? 'praca' : 'przerwa'} · runda ${r + 1} z ${rounds}`,
    left: Math.ceil(inWork ? work - into : cyc - into),
    step: r * 2 + (inWork ? 0 : 1),
    kind: inWork ? 'work' : 'rest',
    done: false,
  };
}

export const TEMPO_PHASES = ['opuszczanie', 'pauza w dole', 'podnoszenie', 'pauza w górze'] as const;

/** Tempo: prowadzi fazę ruchu w każdym powtórzeniu (fazy o długości 0 są pomijane). */
export function tempoAt(t: number, c: TempoCfg): TimerState & { phase: number; rep: number } {
  const ph = c.phases.map((x) => clampInt(x, 0, 30));
  const reps = clampInt(c.reps, 1, 50);
  const per = ph.reduce((a, b) => a + b, 0);
  if (per <= 0 || t >= per * reps) return { ...DONE(`${reps} z ${reps} powtórzeń`), phase: 0, rep: reps };
  const rep = Math.floor(t / per);
  let into = t - rep * per;
  let phase = 0;
  while (phase < 3 && into >= ph[phase]) {
    into -= ph[phase];
    phase++;
  }
  return { label: `powtórzenie ${rep + 1} z ${reps}`, left: Math.ceil(ph[phase] - into), step: rep * 4 + phase, kind: 'phase', done: false, phase, rep: rep + 1 };
}

/** Zapis tempa „3-1-X-0” → sekundy faz (X = 1 s, dynamicznie). */
export function parseTempoStr(s: string): [number, number, number, number] | null {
  const m = s.trim().match(/^([0-9xX])\s*-?\s*([0-9xX])\s*-?\s*([0-9xX])\s*-?\s*([0-9xX])$/);
  if (!m) return null;
  const v = m.slice(1, 5).map((x) => (/x/i.test(x) ? 1 : Number(x)));
  return [v[0], v[1], v[2], v[3]];
}

/** Łączny czas trybu (s), do paska postępu. */
export function timerTotal(mode: TimerMode, c: { emom: EmomCfg; amrap: AmrapCfg; tabata: TabataCfg; tempo: TempoCfg }): number {
  if (mode === 'emom') return clampInt(c.emom.every, 10, 600) * clampInt(c.emom.rounds, 1, 99);
  if (mode === 'amrap') return clampInt(c.amrap.minutes, 1, 90) * 60;
  if (mode === 'tabata') return clampInt(c.tabata.rounds, 1, 50) * clampInt(c.tabata.work, 5, 300) + (clampInt(c.tabata.rounds, 1, 50) - 1) * clampInt(c.tabata.rest, 0, 300);
  return c.tempo.phases.reduce((a, b) => a + clampInt(b, 0, 30), 0) * clampInt(c.tempo.reps, 1, 50);
}

/** Stoper w toku zapamiętany na urządzeniu: po odświeżeniu albo zamknięciu okna liczy dalej od swojego startu. */
export interface TimerRun {
  mode: TimerMode;
  /** Chwila startu (ms), sekundy sprzed pauzy, czy teraz odlicza. */
  t0: number;
  base: number;
  on: boolean;
  /** AMRAP: policzone rundy. */
  rounds: number;
  /** Chwila ostatniej zmiany (ms). */
  at: number;
}

/** Zapisany stoper, jeśli jeszcze ma sens: odlicza albo skończył się najwyżej 30 min temu; wstrzymany do 3 godzin. */
export function timerToResume(v: Partial<TimerRun> | null | undefined, total: (m: TimerMode) => number, now: number): TimerRun | null {
  if (!v || !TIMER_MODES.some(([m]) => m === v.mode) || ![v.t0, v.base, v.rounds, v.at].every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
  const r = v as TimerRun;
  if (!r.on) return r.base > 0 && now - r.at < 3 * 3600_000 ? r : null;
  const elapsed = r.base + (now - r.t0) / 1000;
  return elapsed >= 0 && elapsed < total(r.mode) + 1800 ? r : null;
}
