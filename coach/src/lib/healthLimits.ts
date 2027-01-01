/**
 * 199. Ograniczenie z datą sprawdzenia („Bez skoków”, sprawdź 26 lutego). Nic nie znika samo: w dniu sprawdzenia na
 * pulpit wraca pytanie i trener decyduje: zdjąć, przedłużyć albo zmienić. Ograniczenia leżą w prywatnych notatkach
 * trenera (`trainer_notes.limits`), osobno od wywiadu, więc nie dostaje ich ani podopieczny, ani współpracownik.
 * Zasilają istniejące ostrzeżenia (karta, prowadzenie treningu, zajęcia, sprawdzanie planu).
 * Czyste funkcje, testy w healthLimits.test.ts.
 */
import type { HealthIntake, ISODate, Plan, TrainerNotes } from '../domain';
import { normalize } from '../format';
import { addDays, daysBetween } from './dates';

export interface LimitLog {
  at: ISODate;
  what: string;
}
export interface HealthLimit {
  id: string;
  /** „Bez skoków”. */
  text: string;
  /** „kolano po zabiegu, zalecenie fizjoterapeuty”. */
  why?: string;
  from: ISODate;
  /** Dzień sprawdzenia; brak = bez daty. */
  check?: ISODate;
  /** Ćwiczenia, których plan ma nie zawierać. */
  avoid: string[];
  log: LimitLog[];
  /** Zdjęte tego dnia (zostaje w historii). */
  off?: ISODate;
}

type Notes = Pick<TrainerNotes, 'limits'> | undefined;
export const activeLimits = (n: Notes): HealthLimit[] => (n?.limits ?? []).filter((l) => !l.off).sort((a, b) => (a.check ?? '9999').localeCompare(b.check ?? '9999') || a.from.localeCompare(b.from));
export const dueLimits = (n: Notes, today: ISODate): HealthLimit[] => activeLimits(n).filter((l) => l.check && l.check <= today);

const dm = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
export const dayMonth = dm;

export const PROLONG_DAYS = 28;
/** „Przedłuż” liczy od dziś, gdy dzień sprawdzenia już minął. */
export const prolongTo = (l: HealthLimit, today: ISODate): ISODate => addDays(l.check && l.check > today ? l.check : today, PROLONG_DAYS);

const logged = (l: HealthLimit, today: ISODate, what: string): LimitLog[] => [...l.log, { at: today, what }].slice(-40);
export const takeOff = (l: HealthLimit, today: ISODate): HealthLimit => ({ ...l, off: today, log: logged(l, today, 'zdjęte') });
export const prolong = (l: HealthLimit, today: ISODate): HealthLimit => {
  const to = prolongTo(l, today);
  return { ...l, check: to, log: logged(l, today, `przedłużone do ${dm(to)}`) };
};
/** Zapis formularza: nowe ograniczenie albo zmiana istniejącego, z wpisem do historii. */
export function editLimit(old: HealthLimit | null, v: { id: string; text: string; why: string; check: string; avoid: string[] }, today: ISODate): HealthLimit {
  const text = v.text.trim().slice(0, 80);
  const next = { text, why: v.why.trim().slice(0, 200) || undefined, check: v.check || undefined, avoid: [...new Set(v.avoid.map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 20) };
  if (!old) return { id: v.id, from: today, ...next, log: [{ at: today, what: 'wpisane' }] };
  const bits: string[] = [];
  if (old.text !== text) bits.push(`zmienione z „${old.text}” na „${text}”`);
  if ((old.check ?? '') !== (next.check ?? '')) bits.push(!next.check ? 'usunięta data' : old.check ? `nowa data: ${dm(next.check)}` : 'dopisana data');
  if (old.avoid.join('|') !== next.avoid.join('|')) bits.push('zmieniona lista ćwiczeń');
  return { ...old, ...next, log: bits.length ? logged(old, today, bits.join(', ')) : old.log };
}
export const withLimit = (n: TrainerNotes, l: HealthLimit): TrainerNotes => {
  const list = n.limits ?? [];
  return { ...n, limits: (list.some((x) => x.id === l.id) ? list.map((x) => (x.id === l.id ? l : x)) : [...list, l]).slice(-60) };
};

/** „4 stycznia wpisane, 11 stycznia dopisana data”. */
export const historyText = (l: HealthLimit): string => l.log.map((x) => `${dm(x.at)} ${x.what}`).join(', ');

/** Pozycje na osi 0–1: dziś i dzień sprawdzenia (koniec osi). */
export function spanNow(l: HealthLimit, today: ISODate): number | null {
  if (!l.check) return null;
  const all = daysBetween(l.from, l.check);
  return all <= 0 ? 1 : Math.min(1, Math.max(0, daysBetween(l.from, today) / all));
}

const ASK: [RegExp, string, string][] = [
  [/skok|skak|podskok|plyo/, 'skakać', 'skoki wracają do planu'],
  [/bieg/, 'biegać', 'bieganie wraca do planu'],
  [/nad glow/, 'wyciskać nad głowę', 'wyciskanie wraca do planu'],
  [/przysiad/, 'robić przysiady', 'przysiady wracają do planu'],
  [/martw/, 'robić martwy ciąg', 'martwy ciąg wraca do planu'],
];
const plain = (s: string) => normalize(s).toLowerCase();
/** „Czy Marta może już skakać?”; dla ograniczeń, których nie da się ładnie odmienić: pytanie z cytatem. */
export function limitQuestion(l: HealthLimit, firstName: string): { title: string; off: string } {
  const hit = /^bez /i.test(l.text) ? ASK.find(([re]) => re.test(plain(l.text))) : undefined;
  return hit ? { title: `Czy ${firstName} może już ${hit[1]}?`, off: hit[2] } : { title: `${firstName}: czy „${l.text}” można już zdjąć?`, off: 'ćwiczenia wracają do planu' };
}

/* ---------- ostrzeżenia ---------- */

/** Wywiad razem z ograniczeniami: to samo pole „czego unikać”, które czytają istniejące ostrzeżenia. */
export function healthWithLimits(n: Pick<TrainerNotes, 'health' | 'limits'> | undefined): HealthIntake | undefined {
  const act = activeLimits(n);
  if (!act.length) return n?.health;
  const txt = act.map((l) => l.text + (l.avoid.length ? ` (${l.avoid.join(', ')})` : ''));
  return { ...n?.health, contraindications: [n?.health?.contraindications?.trim(), ...txt].filter(Boolean).join(' · ') };
}
export function limitFlags(n: Notes, today: ISODate): { level: 'yellow'; text: string }[] {
  return dueLimits(n, today).map((l) => ({ level: 'yellow' as const, text: `Ograniczenie do sprawdzenia: ${l.text} (${dm(l.check!)})` }));
}

const words = (s: string) => plain(s).replace(/[^a-z0-9ąćęłńóśźż ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
/** Ta sama pozycja: wszystkie słowa z listy są w nazwie ćwiczenia („skok na skrzynię” = „Skok na skrzynię 50 cm”). */
export const hitsAvoid = (name: string, avoid: string): boolean => {
  const have = words(name);
  const need = words(avoid);
  return need.length > 0 && need.every((w) => have.includes(w));
};
export interface LimitHit {
  limit: HealthLimit;
  name: string;
  weeks: string[];
}
/** Ćwiczenia z planu, których dotyczą aktywne ograniczenia. */
export function limitHits(plan: Pick<Plan, 'weeks'> | null | undefined, n: Notes): LimitHit[] {
  const out: LimitHit[] = [];
  for (const limit of activeLimits(n))
    for (const w of plan?.weeks ?? [])
      for (const k of w.workouts)
        for (const e of k.exercises) {
          if (!limit.avoid.some((a) => hitsAvoid(e.name, a))) continue;
          const old = out.find((h) => h.limit.id === limit.id && h.name === e.name.trim());
          if (!old) out.push({ limit, name: e.name.trim(), weeks: [w.name] });
          else if (!old.weeks.includes(w.name)) old.weeks.push(w.name);
        }
  return out;
}
