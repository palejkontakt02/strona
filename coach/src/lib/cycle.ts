/**
 * Cykl menstruacyjny (dobrowolnie, tylko gdy podopieczna sama włączy śledzenie).
 * Dane o zdrowiu (art. 9 RODO): trzymane osobno od danych klienta (tabela client_cycle, sekcja 50
 * w hardening.sql; lokalnie localStorage). Trener widzi fazę tylko po osobnej zgodzie „Pokaż trenerowi”.
 *
 * Faza jest SZACUNKIEM z kalendarza (bez pomiarów temperatury / testów owulacyjnych):
 * - długość cyklu = średnia z ostatnich (do 6) odstępów między wpisanymi początkami, tylko odstępy 21–45 dni;
 *   bez historii 28 dni,
 * - miesiączka: dni 1–5 (albo średnia długość wpisana przez podopieczną),
 * - owulacja: ok. 14 dni przed następną miesiączką (faza lutealna jest najstalsza, ~14 dni), okno ±1 dzień,
 * - folikularna: między końcem miesiączki a oknem owulacji; lutealna: po owulacji do następnej miesiączki.
 * Testy: cycle.test.ts.
 */
import type { ISODate } from '../domain';
import { addDays, daysBetween } from './dates';

export type CyclePhase = 'menstruacja' | 'folikularna' | 'owulacja' | 'lutealna';

export const PHASE_LABEL: Record<CyclePhase, string> = {
  menstruacja: 'Miesiączka',
  folikularna: 'Faza folikularna',
  owulacja: 'Owulacja (okolice)',
  lutealna: 'Faza lutealna',
};

/** Krótki, rzeczowy opis fazy (bez obietnic co do formy: każda osoba ma inaczej). */
export const PHASE_TEXT: Record<CyclePhase, string> = {
  menstruacja: 'Pierwsze dni cyklu. Trenuj według samopoczucia, przy silnych dolegliwościach lżej albo krócej.',
  folikularna: 'Po miesiączce do okolic owulacji. U wielu osób energia rośnie.',
  owulacja: 'Okolice owulacji, liczone z kalendarza.',
  lutealna: 'Druga połowa cyklu. Część osób czuje się bardziej zmęczona, zwłaszcza w ostatnich dniach.',
};

export interface CycleSymptoms {
  date: ISODate;
  /** Dolegliwości (ból, skurcze): 1 = brak, 5 = bardzo silne. */
  pain?: number;
  /** Energia: 1 = bardzo niska, 5 = bardzo dobra. */
  energy?: number;
}

export interface CycleData {
  /** Daty początku miesiączki (rosnąco, bez powtórzeń, najwyżej 24). */
  starts: ISODate[];
  /** Typowa długość miesiączki w dniach (2–10), opcjonalnie. */
  periodDays?: number;
  /** Objawy dzień po dniu (najwyżej 120 ostatnich). */
  symptoms: CycleSymptoms[];
  /** Zgoda „Pokaż trenerowi” (fazę i dzień cyklu; bez objawów i dat). */
  share: boolean;
}

export const DEFAULT_LENGTH = 28;
export const DEFAULT_PERIOD = 5;
const isDate = (x: unknown): x is ISODate => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
const scale = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 5 ? x : undefined);

/** Porządkuje zapis (z bazy, z formularza). */
export function normalizeCycle(raw: unknown): CycleData {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const starts = [...new Set((Array.isArray(r.starts) ? r.starts : []).filter(isDate))].sort().slice(-24);
  const byDate = new Map<string, CycleSymptoms>();
  for (const s of Array.isArray(r.symptoms) ? r.symptoms : []) {
    if (!s || typeof s !== 'object' || !isDate((s as CycleSymptoms).date)) continue;
    const x = s as CycleSymptoms;
    const pain = scale(x.pain);
    const energy = scale(x.energy);
    if (pain == null && energy == null) continue;
    byDate.set(x.date, { date: x.date, ...(pain != null ? { pain } : {}), ...(energy != null ? { energy } : {}) });
  }
  const symptoms = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-120);
  const pd = r.periodDays;
  return {
    starts,
    symptoms,
    share: r.share === true,
    ...(typeof pd === 'number' && Number.isInteger(pd) && pd >= 2 && pd <= 10 ? { periodDays: pd } : {}),
  };
}

/** Średnia długość cyklu z wpisanych początków (odstępy 21–45 dni, do 6 ostatnich); bez danych 28. */
export function cycleLength(starts: ISODate[]): number {
  const s = [...starts].sort();
  const gaps: number[] = [];
  for (let i = 1; i < s.length; i++) {
    const g = daysBetween(s[i - 1], s[i]);
    if (g >= 21 && g <= 45) gaps.push(g);
  }
  const last = gaps.slice(-6);
  return last.length ? Math.round(last.reduce((a, b) => a + b, 0) / last.length) : DEFAULT_LENGTH;
}

export interface CycleState {
  /** Dzień cyklu (1 = pierwszy dzień miesiączki). */
  day: number;
  length: number;
  /** null = cykl wyraźnie dłuższy niż zwykle (szacunek fazy niepewny). */
  phase: CyclePhase | null;
  /** Szacowany początek następnej miesiączki. */
  nextStart: ISODate;
  /** Ostatni wpisany początek. */
  lastStart: ISODate;
}

/** Faza dla dnia cyklu (dzień 1 = początek miesiączki). */
export function phaseForDay(day: number, length = DEFAULT_LENGTH, periodDays = DEFAULT_PERIOD): CyclePhase {
  const ov = Math.max(periodDays + 2, length - 14);
  if (day <= periodDays) return 'menstruacja';
  if (day >= ov - 1 && day <= ov + 1) return 'owulacja';
  if (day < ov - 1) return 'folikularna';
  return 'lutealna';
}

/** Stan cyklu na dziś; null = brak wpisu albo ostatni początek w przyszłości. */
export function cycleState(data: Pick<CycleData, 'starts' | 'periodDays'> | null | undefined, today: ISODate): CycleState | null {
  const past = (data?.starts ?? []).filter((d) => d <= today).sort();
  const lastStart = past.at(-1);
  if (!lastStart) return null;
  const length = cycleLength(past);
  const day = daysBetween(lastStart, today) + 1;
  // dzień wyraźnie po spodziewanej miesiączce (> 10 dni): nie zgadujemy fazy, prosimy o nowy wpis
  const phase = day > length + 10 ? null : phaseForDay(Math.min(day, length), length, data?.periodDays ?? DEFAULT_PERIOD);
  return { day, length, phase, nextStart: addDays(lastStart, length), lastStart };
}

/** Najdalej wstecz można wpisać początek sprzed 120 dni (starsze wpisy nic nie wnoszą do szacunku). */
export const START_BACK_DAYS = 120;

/** Czy datę da się wpisać jako początek miesiączki: poprawna, nie z przyszłości i nie starsza niż 120 dni. */
export function validStart(date: string, today: ISODate): boolean {
  return isDate(date) && !Number.isNaN(Date.parse(date)) && date <= today && date >= addDays(today, -START_BACK_DAYS);
}

/** Dodanie początku miesiączki (np. „Dziś zaczęła się miesiączka”); ten sam dzień bez zmian. */
export function addStart(data: CycleData, date: ISODate): CycleData {
  return normalizeCycle({ ...data, starts: [...data.starts, date] });
}

export function removeStart(data: CycleData, date: ISODate): CycleData {
  return normalizeCycle({ ...data, starts: data.starts.filter((d) => d !== date) });
}

/** Zapis objawów dnia (puste oceny usuwają wpis). */
export function setSymptoms(data: CycleData, s: CycleSymptoms): CycleData {
  return normalizeCycle({ ...data, symptoms: [...data.symptoms.filter((x) => x.date !== s.date), s] });
}

/* ---------- podpowiedź trenera (reguła przy planie) ---------- */

/** Reguła trenera: w danej fazie sugestia lżejszego ciężaru (bez automatycznej zmiany planu). */
export interface CycleRule {
  phase: CyclePhase;
  /** O ile % lżej (1–30). */
  pct: number;
  /** Własny dopisek trenera, np. „jeśli czujesz się słabiej”. */
  note?: string;
  off?: boolean;
}

export function normalizeRule(raw: unknown): CycleRule | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.phase !== 'string' || !(r.phase in PHASE_LABEL)) return undefined;
  const pct = typeof r.pct === 'number' && Number.isFinite(r.pct) ? Math.round(Math.min(30, Math.max(1, r.pct))) : 10;
  const note = typeof r.note === 'string' && r.note.trim() ? r.note.trim().slice(0, 200) : undefined;
  return { phase: r.phase as CyclePhase, pct, ...(note ? { note } : {}), ...(r.off === true ? { off: true } : {}) };
}

/** Tekst reguły u trenera: „W fazie lutealnej: sugestia −10% ciężaru”. */
export function ruleText(rule: CycleRule): string {
  const ph: Record<CyclePhase, string> = { menstruacja: 'W czasie miesiączki', folikularna: 'W fazie folikularnej', owulacja: 'W okolicach owulacji', lutealna: 'W fazie lutealnej' };
  return `${ph[rule.phase]}: sugestia −${rule.pct}% ciężaru`;
}

/**
 * Podpowiedź w odtwarzaczu: tylko gdy podopieczna śledzi cykl, reguła trenera jest włączona i faza dziś się zgadza.
 * Sama podpowiedź, plan zostaje bez zmian.
 */
export function cycleHint(rule: CycleRule | undefined, state: CycleState | null): string | null {
  const r = normalizeRule(rule);
  if (!r || r.off || !state?.phase || state.phase !== r.phase) return null;
  const base = `${PHASE_LABEL[r.phase]} (szacunek z kalendarza). Trener sugeruje dziś ok. ${r.pct}% mniej ciężaru, jeśli czujesz taką potrzebę.`;
  return r.note ? `${base} ${r.note}` : base;
}

/** To, co widzi trener po zgodzie: faza i dzień cyklu (bez dat i objawów). */
export function sharedSummary(data: CycleData | null | undefined, today: ISODate): string | null {
  if (!data?.share) return null;
  const st = cycleState(data, today);
  if (!st) return null;
  return st.phase ? `${PHASE_LABEL[st.phase]}, ${st.day}. dzień cyklu (szacunek)` : `${st.day}. dzień cyklu, dłuższy niż zwykle`;
}
