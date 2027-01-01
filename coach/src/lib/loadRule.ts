/**
 * Zasada dokładania ciężaru przy ćwiczeniu: gotowa (co trening, po pełnych seriach, według wysiłku, ręcznie) albo
 * ułożona i nazwana przez trenera. Zasada leży w ćwiczeniu w planie w całości (podopieczny też ją ma), a lista
 * własnych zasad do ponownego użycia w wierszu technicznym trainer_notes („__rules__”), więc widzi ją tylko trener.
 * Liczy je lib/loadSuggest.ts (trener) i lib/run.ts (odtwarzacz). Brak zasady = dotychczasowe zachowanie.
 */
import type { TrainerNotes } from '../domain';
import { put, type Change, type Db } from '../data/db';
import { plural } from '../format';

export type RuleKind = 'every' | 'full' | 'rpe' | 'manual' | 'custom';

export interface LoadRule {
  kind: RuleKind;
  /** Własna zasada: id i nazwa nadana przez trenera. */
  id?: string;
  name?: string;
  /** Powtórzenia: bez warunku, dolna granica z planu, górna granica we wszystkich seriach. */
  need: 'none' | 'min' | 'top';
  /** Najwyższe RPE, przy którym wolno dołożyć. */
  rpe?: number;
  /** Ile treningów z rzędu musi się udać na tym samym ciężarze (domyślnie 1). */
  times?: number;
  /** O ile kg; brak: najmniejszy realny krok sprzętu. */
  step?: number;
  /** Cofnięcie o `pct` % po `after` nieudanych treningach z rzędu. */
  back?: { after: number; pct: number };
}

export const RULE_PRESETS: { rule: LoadRule; name: string }[] = [
  { name: 'Co trening', rule: { kind: 'every', need: 'min', back: { after: 2, pct: 5 } } },
  { name: 'Po pełnych seriach', rule: { kind: 'full', need: 'top', back: { after: 2, pct: 5 } } },
  { name: 'Według wysiłku', rule: { kind: 'rpe', need: 'min', rpe: 7, back: { after: 2, pct: 5 } } },
  { name: 'Ręcznie', rule: { kind: 'manual', need: 'none' } },
];

const nf = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

export const ruleName = (r: LoadRule): string => (r.kind === 'custom' ? r.name?.trim() || 'Własna zasada' : RULE_PRESETS.find((p) => p.rule.kind === r.kind)!.name);

/** Kształt schodków na liście (pole 74 × 36). */
export const RULE_SHAPE: Record<RuleKind, string> = {
  every: 'M2 33h11v-6h12v-6h12v-6h12v-6h12v-6h11',
  full: 'M2 33h34v-14h34',
  rpe: 'M2 33h10v-7h22v-7h6v-7h20v-7h12',
  manual: 'M2 20h70',
  custom: 'M2 33h22v-10h22v-10h26',
};

/** Warunek jednym zdaniem: „gdy zrobisz 3 razy po 15 przy RPE do 8, dwa treningi z rzędu”. */
export function ruleCondition(r: LoadRule, goal?: { sets: number; lo: number; hi: number } | null): string {
  const parts: string[] = [];
  const times = Math.max(1, r.times ?? 1);
  if (r.need === 'top') parts.push(goal ? `gdy zrobisz ${goal.sets} ${goal.sets === 1 ? 'raz' : 'razy'} po ${goal.hi}` : 'gdy zrobisz górny zakres we wszystkich seriach');
  else if (r.need === 'min') parts.push(r.kind === 'every' && times === 1 ? 'po każdym treningu z zaplanowanymi powtórzeniami' : goal ? `gdy zrobisz ${goal.sets} ${goal.sets === 1 ? 'raz' : 'razy'} po ${goal.lo}` : 'gdy zrobisz zaplanowane powtórzenia');
  else parts.push('po treningu');
  if (r.rpe != null) parts.push(`przy RPE do ${nf(r.rpe)}`);
  const s = parts.join(' ');
  return times > 1 ? `${s}, ${times} ${plural(times, 'trening', 'treningi', 'treningów')} z rzędu` : s;
}

/** Całe zdanie pod wyborem: „Dołóż 1 kg, gdy zrobisz 3 razy po 15.” */
export function ruleSentence(r: LoadRule, step: number, goal?: { sets: number; lo: number; hi: number } | null): string {
  if (r.kind === 'manual') return 'Ciężar zmieniasz tylko Ty. Aplikacja niczego nie proponuje.';
  const back = r.back && r.kind === 'custom' ? ` Po ${r.back.after} ${r.back.after === 1 ? 'nieudanym treningu' : 'nieudanych treningach z rzędu'} odejmij ${nf(r.back.pct)}%.` : '';
  const c = ruleCondition(r, goal);
  return `Dołóż ${nf(step)} kg${/^po /.test(c) ? ' ' : ', '}${c}.${back}`;
}

/* ---------- ocena treningów ---------- */

/** Jeden trening z ćwiczeniem na potrzeby zasady. */
export interface RuleDay {
  /** Najwyższy ciężar roboczy. */
  load: number;
  /** Zrobione serie robocze i ile ich było w planie. */
  sets: number;
  planSets: number;
  /** Cel powtórzeń: null = w planie nie ma liczby (AMRAP, czas). */
  hasGoal: boolean;
  missed: boolean;
  top: boolean;
  maxRpe: number | null;
}

/** Czy trening spełnia warunek zasady. */
export function dayOk(r: LoadRule, d: RuleDay): boolean {
  if (r.need !== 'none') {
    if (d.sets < d.planSets) return false;
    if (r.need === 'top' ? !d.top : d.hasGoal && d.missed) return false;
  }
  if (r.rpe != null && (d.maxRpe == null || d.maxRpe > r.rpe)) return false;
  return true;
}

export interface RuleVerdict {
  kind: 'add' | 'hold' | 'cut';
  why: string;
  /** Ile treningów z rzędu już się udało na tym ciężarze i ile trzeba. */
  streak: number;
  times: number;
}

/** Decyzja zasady z ostatnich treningów (od najnowszego). Zasada „Ręcznie” zawsze zostawia ciężar. */
export function judgeRule(r: LoadRule, days: RuleDay[]): RuleVerdict {
  const times = Math.max(1, Math.round(r.times ?? 1));
  const q = `Zasada „${ruleName(r)}”`;
  const cur = days[0];
  if (r.kind === 'manual' || !cur) return { kind: 'hold', why: `${q}: ciężar zmienia tylko trener.`, streak: 0, times };
  let streak = 0;
  for (const d of days) {
    if (d.load !== cur.load || !dayOk(r, d)) break;
    streak++;
  }
  if (streak >= times) return { kind: 'add', why: `${q}: warunek spełniony${times > 1 ? ` ${times} razy z rzędu` : ''}.`, streak, times };
  if (r.back) {
    let bad = 0;
    for (const d of days) {
      if (d.load !== cur.load || !(d.missed || (r.need !== 'none' && d.sets < d.planSets))) break;
      bad++;
    }
    if (bad >= r.back.after) return { kind: 'cut', why: `${q}: ${bad} ${plural(bad, 'nieudany trening', 'nieudane treningi', 'nieudanych treningów')} z rzędu.`, streak, times };
  }
  const why =
    streak > 0
      ? `${q}: ${streak} z ${times} treningów z rzędu. Jeszcze ${times - streak}.`
      : r.need !== 'none' && cur.sets < cur.planSets
        ? `${q}: zrobione ${cur.sets} z ${cur.planSets} serii. Utrzymaj.`
        : r.need !== 'none' && cur.missed
          ? `${q}: zabrakło powtórzeń. Utrzymaj.`
          : r.need === 'top' && !cur.top
            ? `${q}: jeszcze nie wszystkie serie pełne. Utrzymaj.`
            : r.rpe != null && cur.maxRpe == null
              ? `${q}: nie wpisano RPE, więc nie wiadomo, jak ciężko było. Utrzymaj.`
              : r.rpe != null
                ? `${q}: RPE ${nf(cur.maxRpe!)}, a dokładamy do ${nf(r.rpe)}. Utrzymaj.`
                : `${q}: utrzymaj.`;
  return { kind: 'hold', why, streak, times };
}

/* ---------- widok podopiecznego: ile brakuje ---------- */

const ORD = ['pierwszej', 'drugiej', 'trzeciej', 'czwartej', 'piątej', 'szóstej', 'siódmej', 'ósmej'];

export interface RuleStatus {
  head: string;
  text: string;
  /** Serie do pasków: zrobione powtórzenia i cel. */
  bars: { reps: number | null; goal: number; done: boolean }[];
  ok: boolean;
}

/**
 * Co widzi podopieczny w trakcie ćwiczenia: „Brakuje 2 powtórzeń w trzeciej serii. Gdy je zrobisz, następnym razem
 * weźmiesz 9 kg.” Serie jeszcze niezrobione nie są brakiem.
 */
export function ruleStatus(
  r: LoadRule,
  sets: { reps: number | null; rpe: number | null; lo: number; hi: number; done: boolean }[],
  next: number,
  streakBefore = 0,
): RuleStatus | null {
  if (r.kind === 'manual' || !sets.length) return null;
  const goalOf = (s: { lo: number; hi: number }) => (r.need === 'top' ? s.hi : s.lo);
  const bars = sets.map((s) => ({ reps: s.done ? s.reps : null, goal: goalOf(s), done: s.done }));
  const times = Math.max(1, r.times ?? 1);
  const kg = `${nf(next)} kg`;
  const need = r.need !== 'none';
  const short = need ? sets.map((s, i) => ({ i, n: s.done ? goalOf(s) - (s.reps ?? 0) : 0 })).filter((x) => x.n > 0) : [];
  const missing = short.reduce((a, x) => a + x.n, 0);
  const left = sets.filter((s) => !s.done).length;
  const maxRpe = sets.reduce<number | null>((a, s) => (s.done && s.rpe != null ? Math.max(a ?? 0, s.rpe) : a), null);
  if (missing > 0)
    return {
      bars,
      ok: false,
      head: missing === 1 ? 'Brakuje 1 powtórzenia' : `Brakuje ${missing} powtórzeń`,
      text: `${short.length === 1 ? `w ${ORD[short[0].i] ?? `${short[0].i + 1}.`} serii` : `w ${short.length} seriach`}. Gdy je zrobisz${times > 1 ? ` ${times} treningi z rzędu` : ''}, następnym razem weźmiesz ${kg}.`,
    };
  if (left > 0) {
    const g = [...new Set(bars.filter((b) => !b.done).map((b) => b.goal))];
    return { bars, ok: false, head: left === 1 ? 'Została jedna seria' : `${left < 5 ? 'Zostały' : 'Zostało'} ${left} ${plural(left, 'seria', 'serie', 'serii')}`, text: `${need ? `${g.length === 1 ? `Po ${g[0]} powtórzeń` : 'Powtórzenia jak w planie'}` : 'Zrób je'}${r.rpe != null ? ` i wysiłek do ${nf(r.rpe)} na 10` : ''}, a ${times > 1 && streakBefore + 1 < times ? 'będzie bliżej do' : 'następnym razem weźmiesz'} ${kg}.` };
  }
  if (r.rpe != null && maxRpe == null) return { bars, ok: false, head: 'Wpisz, jak ciężko było', text: `Gdy wysiłek nie przekroczy ${nf(r.rpe)} na 10, następnym razem weźmiesz ${kg}.` };
  if (r.rpe != null && maxRpe! > r.rpe) return { bars, ok: false, head: 'Ciężar na razie zostaje', text: `Wysiłek ${nf(maxRpe!)} na 10. Przy ${nf(r.rpe)} albo mniej weźmiesz ${kg}.` };
  if (streakBefore + 1 < times) {
    const n = times - streakBefore - 1;
    return { bars, ok: true, head: 'Wszystko zrobione', text: `Jeszcze ${n} ${plural(n, 'taki trening', 'takie treningi', 'takich treningów')} i weźmiesz ${kg}.` };
  }
  return { bars, ok: true, head: 'Wszystko zrobione', text: `Następnym razem weźmiesz ${kg}.` };
}

/* ---------- własne zasady trenera ---------- */

export const RULES_CLIENT = '__rules__';

export const ownRules = (db: Pick<Db, 'trainer_notes'>): LoadRule[] => (db.trainer_notes.find((n) => n.id === RULES_CLIENT)?.loadRules ?? []).filter((r) => r && r.kind === 'custom' && !!r.id);

const row = (rules: LoadRule[]): Change => put('trainer_notes', { id: RULES_CLIENT, clientId: RULES_CLIENT, loadRules: rules.slice(0, 30) } as TrainerNotes);
/** Zapis własnej zasady (nowej albo poprawionej) na liście trenera. Plany z kopią zasady zostają bez zmian. */
export const saveOwnRule = (db: Pick<Db, 'trainer_notes'>, r: LoadRule): Change[] => {
  const list = ownRules(db);
  return [row(list.some((x) => x.id === r.id) ? list.map((x) => (x.id === r.id ? r : x)) : [r, ...list])];
};
export const dropOwnRule = (db: Pick<Db, 'trainer_notes'>, id: string): Change[] => [row(ownRules(db).filter((x) => x.id !== id))];
