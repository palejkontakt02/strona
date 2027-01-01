import { amrapAt, clampInt, emomAt, tabataAt, type AmrapCfg, type EmomCfg, type TabataCfg } from './modeTimer';

/*
 * Wspólny stoper zajęć grupowych (obwód ze stacjami, EMOM, AMRAP, tabata). Stan liczony z pozycji w programie
 * (sekundy od startu), więc telefon trenera, telefony uczestników i ekran sali pokazują to samo: wystarczy im
 * ustawienie (`SharedCfg`) i zegar (`Clock`). EMOM, AMRAP i tabata liczy istniejący stoper trybów (lib/modeTimer.ts).
 * Czyste funkcje (testy: classTimer.test.ts).
 */

export type SharedMode = 'circuit' | 'emom' | 'amrap' | 'tabata';

export const SHARED_MODES: [SharedMode, string][] = [
  ['circuit', 'Obwód'],
  ['emom', 'EMOM'],
  ['amrap', 'AMRAP'],
  ['tabata', 'Tabata'],
];

export interface CircuitCfg {
  /** Praca na stacji (s). */
  work: number;
  /** Przerwa i zmiana stacji (s). */
  rest: number;
  rounds: number;
  /** Liczba stacji: jedna runda to przejście wszystkich stacji. */
  stations: number;
  /** true: po pracy przerwa rusza sama; false: stoper czeka na dotknięcie trenera. */
  auto: boolean;
}

export interface SharedCfg {
  mode: SharedMode;
  circuit: CircuitCfg;
  emom: EmomCfg;
  amrap: AmrapCfg;
  tabata: TabataCfg;
}

export const DEFAULT_SHARED: SharedCfg = {
  mode: 'circuit',
  circuit: { work: 40, rest: 20, rounds: 3, stations: 4, auto: true },
  emom: { every: 60, rounds: 10 },
  amrap: { minutes: 12 },
  tabata: { work: 20, rest: 10, rounds: 8 },
};

/** Zegar: pozycja `pos` (s) zapisana w chwili `at` (ms); `hold`: pozycja, na której stoper czeka na trenera. */
export interface Clock {
  pos: number;
  at: number;
  on: boolean;
  hold?: number;
}

export const ZERO_CLOCK: Clock = { pos: 0, at: 0, on: false };

/** Pozycja w programie teraz. */
export function clockPos(c: Clock, now: number): number {
  const p = Math.max(0, c.pos + (c.on ? (now - c.at) / 1000 : 0));
  return c.hold != null ? Math.min(p, c.hold) : p;
}

export interface SharedState {
  kind: 'work' | 'rest';
  /** „Praca”, „Przerwa”, „Zmiana stacji”. */
  title: string;
  /** Sekundy do końca odcinka. */
  left: number;
  /** Długość odcinka (s) i ile z niego minęło (0–1). */
  total: number;
  frac: number;
  round: number;
  rounds: number;
  /** Obwód: która stacja z kolei w tej rundzie (od 1) i ile zmian stacji już było. */
  station: number;
  stations: number;
  shift: number;
  /** Zmienia się przy każdym nowym odcinku (sygnał). */
  step: number;
  /** Co będzie potem: „potem przerwa 0:20 i zmiana stacji”. */
  next: string;
  /** Stoper stoi na końcu pracy i czeka na dotknięcie trenera. */
  waiting: boolean;
  done: boolean;
}

const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.round(s)) % 60).padStart(2, '0')}`;

export function normCircuit(c: CircuitCfg): CircuitCfg {
  return { work: clampInt(c.work, 5, 600), rest: clampInt(c.rest, 0, 300), rounds: clampInt(c.rounds, 1, 20), stations: clampInt(c.stations, 1, 12), auto: c.auto !== false };
}

/** Łączny czas programu (s). */
export function sharedTotal(cfg: SharedCfg): number {
  if (cfg.mode === 'emom') return clampInt(cfg.emom.every, 10, 600) * clampInt(cfg.emom.rounds, 1, 99);
  if (cfg.mode === 'amrap') return clampInt(cfg.amrap.minutes, 1, 90) * 60;
  if (cfg.mode === 'tabata') {
    const r = clampInt(cfg.tabata.rounds, 1, 50);
    return r * clampInt(cfg.tabata.work, 5, 300) + (r - 1) * clampInt(cfg.tabata.rest, 0, 300);
  }
  const c = normCircuit(cfg.circuit);
  const n = c.rounds * c.stations;
  return n * c.work + (n - 1) * c.rest;
}

const DONE = (rounds: number, stations: number, shift: number): SharedState => ({ kind: 'work', title: 'Koniec', left: 0, total: 0, frac: 1, round: rounds, rounds, station: stations, stations, shift, step: -1, next: '', waiting: false, done: true });

/** Stan stopera w pozycji `pos` (s). `held`: zegar stoi na `hold` (czeka na trenera). */
export function sharedAt(cfg: SharedCfg, pos: number, held = false): SharedState {
  const t = Math.max(0, pos);
  if (cfg.mode === 'circuit') {
    const c = normCircuit(cfg.circuit);
    const n = c.rounds * c.stations;
    const cyc = c.work + c.rest;
    const total = n * c.work + (n - 1) * c.rest;
    // czekanie na trenera dokładnie na końcu pracy: jeszcze ten sam odcinek, 0:00 na liczniku
    const tt = held ? Math.max(0, t - 1e-6) : t;
    if (tt >= total) return DONE(c.rounds, c.stations, n - 1);
    const k = Math.min(n - 1, Math.floor(tt / cyc));
    const into = tt - k * cyc;
    const inWork = into < c.work;
    const round = Math.floor(k / c.stations) + 1;
    const station = (k % c.stations) + 1;
    const last = k === n - 1;
    if (inWork) {
      const waiting = held && c.work - into < 1e-3;
      const left = waiting ? 0 : Math.max(0, Math.ceil(c.work - into - 1e-9));
      return {
        kind: 'work',
        title: waiting ? 'Koniec pracy' : 'Praca',
        left,
        total: c.work,
        frac: Math.min(1, into / c.work),
        round,
        rounds: c.rounds,
        station,
        stations: c.stations,
        shift: k,
        step: k * 2,
        next: last ? 'ostatnia stacja' : waiting ? 'dotknij, żeby zmienić stacje' : c.rest > 0 ? `potem przerwa ${mmss(c.rest)} i zmiana stacji` : 'potem zmiana stacji',
        waiting,
        done: false,
      };
    }
    const nextRound = Math.floor((k + 1) / c.stations) + 1;
    return {
      kind: 'rest',
      title: c.stations > 1 ? 'Zmiana stacji' : 'Przerwa',
      left: Math.ceil(cyc - into - 1e-9),
      total: c.rest,
      frac: Math.min(1, (into - c.work) / Math.max(1, c.rest)),
      round,
      rounds: c.rounds,
      station,
      stations: c.stations,
      shift: k + 1,
      step: k * 2 + 1,
      next: nextRound !== round ? `za chwilę runda ${nextRound} z ${c.rounds}` : `za chwilę stacja ${station + 1} z ${c.stations}`,
      waiting: false,
      done: false,
    };
  }
  if (cfg.mode === 'emom') {
    const every = clampInt(cfg.emom.every, 10, 600);
    const rounds = clampInt(cfg.emom.rounds, 1, 99);
    const s = emomAt(t, cfg.emom);
    if (s.done) return DONE(rounds, 1, 0);
    return { kind: 'work', title: every === 60 ? 'Minuta' : 'Runda', left: s.left, total: every, frac: 1 - s.left / every, round: s.step + 1, rounds, station: 1, stations: 1, shift: 0, step: s.step, next: s.step + 1 < rounds ? 'potem następna runda' : 'ostatnia runda', waiting: false, done: false };
  }
  if (cfg.mode === 'amrap') {
    const total = clampInt(cfg.amrap.minutes, 1, 90) * 60;
    const s = amrapAt(t, cfg.amrap);
    if (s.done) return DONE(1, 1, 0);
    return { kind: 'work', title: 'AMRAP', left: s.left, total, frac: t / total, round: 1, rounds: 1, station: 1, stations: 1, shift: 0, step: 0, next: 'jak najwięcej rund do końca czasu', waiting: false, done: false };
  }
  const work = clampInt(cfg.tabata.work, 5, 300);
  const rest = clampInt(cfg.tabata.rest, 0, 300);
  const rounds = clampInt(cfg.tabata.rounds, 1, 50);
  const s = tabataAt(t, cfg.tabata);
  if (s.done) return DONE(rounds, 1, 0);
  const round = Math.floor(s.step / 2) + 1;
  const len = s.kind === 'work' ? work : rest;
  return {
    kind: s.kind === 'rest' ? 'rest' : 'work',
    title: s.kind === 'rest' ? 'Przerwa' : 'Praca',
    left: s.left,
    total: len,
    frac: len ? 1 - s.left / len : 1,
    round,
    rounds,
    station: 1,
    stations: 1,
    shift: 0,
    step: s.step,
    next: s.kind === 'work' ? (round < rounds ? (rest > 0 ? `potem przerwa ${mmss(rest)}` : 'potem następna runda') : 'ostatnia runda') : `za chwilę runda ${round + 1} z ${rounds}`,
    waiting: false,
    done: false,
  };
}

/** Stan z zegara. */
export const sharedNow = (cfg: SharedCfg, c: Clock, now: number) => {
  const pos = clockPos(c, now);
  return sharedAt(cfg, pos, c.hold != null && pos >= c.hold - 1e-6);
};

/** Granice bieżącego odcinka: [początek, koniec) w sekundach programu. */
export function phaseBounds(cfg: SharedCfg, pos: number): [number, number] {
  const t = Math.max(0, pos);
  if (cfg.mode === 'circuit') {
    const c = normCircuit(cfg.circuit);
    const cyc = c.work + c.rest;
    const k = Math.min(c.rounds * c.stations - 1, Math.floor(t / cyc));
    return t - k * cyc < c.work ? [k * cyc, k * cyc + c.work] : [k * cyc + c.work, (k + 1) * cyc];
  }
  if (cfg.mode === 'emom') {
    const e = clampInt(cfg.emom.every, 10, 600);
    const k = Math.floor(t / e);
    return [k * e, (k + 1) * e];
  }
  if (cfg.mode === 'amrap') return [0, sharedTotal(cfg)];
  const w = clampInt(cfg.tabata.work, 5, 300);
  const cyc = w + clampInt(cfg.tabata.rest, 0, 300);
  const k = Math.floor(t / cyc);
  return t - k * cyc < w ? [k * cyc, k * cyc + w] : [k * cyc + w, (k + 1) * cyc];
}

/** Obwód „na przycisk”: stoper zatrzyma się na końcu bieżącej pracy (w przerwie: na końcu następnej). */
function holdFor(cfg: SharedCfg, pos: number): number | undefined {
  if (cfg.mode !== 'circuit' || cfg.circuit.auto !== false) return undefined;
  const c = normCircuit(cfg.circuit);
  const cyc = c.work + c.rest;
  const n = c.rounds * c.stations;
  const k = Math.min(n - 1, Math.floor(Math.max(0, pos) / cyc));
  const kk = pos - k * cyc < c.work ? k : Math.min(n - 1, k + 1);
  return kk * cyc + c.work;
}

const isWaiting = (c: Clock, pos: number) => c.hold != null && pos >= c.hold - 1e-6;

const at = (cfg: SharedCfg, pos: number, now: number, on: boolean): Clock => {
  const hold = holdFor(cfg, pos);
  return { pos, at: now, on, ...(hold != null ? { hold } : {}) };
};

/** Start albo wznowienie / pauza. */
export function toggleClock(cfg: SharedCfg, c: Clock, now: number): Clock {
  const pos = clockPos(c, now);
  if (pos >= sharedTotal(cfg) && !isWaiting(c, pos)) return at(cfg, 0, now, true);
  if (isWaiting(c, pos)) return { ...c, pos, at: now, on: !c.on };
  return at(cfg, pos, now, !c.on);
}

/** Następny odcinek teraz (z pracy do przerwy i zmiany stacji, z przerwy do pracy). */
export function skipPhase(cfg: SharedCfg, c: Clock, now: number): Clock {
  const pos = clockPos(c, now);
  const total = sharedTotal(cfg);
  const next = isWaiting(c, pos) ? pos : phaseBounds(cfg, pos)[1];
  if (next >= total) return { pos: total, at: now, on: false };
  return at(cfg, next, now, true);
}

/** Początek następnej rundy (obwód: następna stacja). */
export function nextRound(cfg: SharedCfg, c: Clock, now: number): Clock {
  const pos = clockPos(c, now);
  const waiting = isWaiting(c, pos);
  let p = waiting ? pos : phaseBounds(cfg, pos)[1];
  // z pracy przeskakujemy też przerwę
  if (cfg.mode === 'circuit' || cfg.mode === 'tabata') {
    const st = sharedAt(cfg, pos, waiting);
    if (st.kind === 'work' && !st.done && sharedAt(cfg, p).kind === 'rest') p = phaseBounds(cfg, p)[1];
  }
  const total = sharedTotal(cfg);
  if (p >= total) return { pos: total, at: now, on: false };
  return at(cfg, p, now, true);
}

/** +10 s / −10 s do bieżącego odcinka (nie wychodzi poza odcinek). */
export function nudge(cfg: SharedCfg, c: Clock, now: number, addSec: number): Clock {
  const pos = clockPos(c, now);
  if (isWaiting(c, pos) && addSec <= 0) return c;
  const [start, end] = phaseBounds(cfg, isWaiting(c, pos) ? pos - 1e-3 : pos);
  const p = Math.min(Math.max(start, pos - addSec), Math.max(start, end - 1));
  return at(cfg, p, now, c.on);
}

/** Obwód po zmianie długości pracy albo przerwy: to samo miejsce w programie (ta sama stacja i runda), inny czas. */
function keepPlace(cfg: SharedCfg, prev: SharedCfg, c: Clock, now: number): Clock {
  const pos = clockPos(c, now);
  if (cfg.mode !== 'circuit' || prev.mode !== 'circuit' || pos <= 0) return c;
  const a = normCircuit(prev.circuit);
  const b = normCircuit(cfg.circuit);
  if (a.work === b.work && a.rest === b.rest && a.rounds === b.rounds) return c;
  const n = a.rounds * a.stations;
  const ended = pos >= sharedTotal(prev) && !isWaiting(c, pos);
  const k = Math.min(n - 1, Math.floor((isWaiting(c, pos) ? pos - 1e-3 : pos) / (a.work + a.rest)));
  const into = pos - k * (a.work + a.rest);
  // koniec obwodu: po dodaniu rundy stoper stoi i czeka na wznowienie
  if (ended) return { pos: k * (b.work + b.rest) + b.work, at: now, on: false };
  const inWork = isWaiting(c, pos) || into < a.work;
  const next = k * (b.work + b.rest) + (isWaiting(c, pos) ? b.work : inWork ? Math.min(into, b.work - 1) : b.work + Math.min(into - a.work, b.rest));
  return { pos: next, at: now, on: c.on, ...(isWaiting(c, pos) ? { hold: next } : {}) };
}

/** Zmiana ustawień w trakcie: zostaje to samo miejsce w programie (`prev` to ustawienia sprzed zmiany). */
export function reclock(cfg: SharedCfg, c0: Clock, now: number, prev?: SharedCfg): Clock {
  const c = prev ? keepPlace(cfg, prev, c0, now) : c0;
  const pos = clockPos(c, now);
  if (isWaiting(c, pos) && holdFor(cfg, pos) != null) return { ...c, pos, at: now };
  return at(cfg, pos, now, c.on);
}

/** Na której stacji (od 0) stoi osoba po `shift` zmianach, gdy zaczynała na stacji `start`. */
export const stationAt = (start: number, shift: number, stations: number) => (stations > 0 ? (((start + shift) % stations) + stations) % stations : 0);
