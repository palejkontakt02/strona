import type { ISODate, TestResult, TrainingSession } from '../domain';
import { addDays, daysBetween } from './dates';
import { exerciseKey } from './library';
import { currentMax } from './strength';

/*
 * Powrót po kontuzji etapami (karta podopiecznego → „Plan powrotu”; u podopiecznego karta „Twój powrót” na Dziś).
 * Zapis: Client.returnPlan (dane klienta) — podopieczny widzi etapy i kryteria, zmienia tylko trener.
 * Kryteria z danymi (ból z treningów, ciężar w ćwiczeniu) mają automatyczny podgląd; trener może też odhaczyć ręcznie.
 * Model bólu jak w lib/painModel.ts: do 2/10 bezpiecznie (Silbernagel 2007; Ardern 2016).
 */

export type RtpAuto =
  /** Najwyższy ból z treningów (w trakcie i rano) z ostatnich `days` dni ≤ `max`. */
  | { kind: 'pain'; max: number; days: number }
  /** `count` ostatnich treningów na tym etapie z bólem ≤ `max`. */
  | { kind: 'painFree'; count: number; max: number }
  /** Ćwiczenie z ciężarem ≥ `pct`% maksa sprzed kontuzji, z bólem ≤ `pain`. */
  | { kind: 'load'; exercise: string; pct: number; pain: number };

export interface RtpCriterion {
  id: string;
  text: string;
  /** Odhaczone przez trenera (także kryterium z danymi — np. sprawdził na wizycie). */
  done?: boolean;
  auto?: RtpAuto;
}

export interface RtpStage {
  id: string;
  name: string;
  /** Cel etapu jednym zdaniem (widzi podopieczny). */
  goal?: string;
  criteria: RtpCriterion[];
  /** Kiedy etap się zaczął / skończył. */
  from?: ISODate;
  to?: ISODate;
}

export interface ReturnPlan {
  id: string;
  /** Opis kontuzji, np. „Skręcenie kostki”. */
  injury: string;
  /** Miejsce z mapy ciała (lib/painMap) — ból liczony z tego miejsca. */
  area?: string;
  side?: 'L' | 'P';
  /** Uraz z historii urazów (Client.injuryLog), jeśli wybrany. */
  injuryId?: string;
  start: ISODate;
  /** Indeks bieżącego etapu. */
  stage: number;
  stages: RtpStage[];
  /** Plan zakończony (pełny powrót). */
  doneAt?: ISODate;
  updatedAt?: string;
}

/* ---------- szablon ---------- */

const UPPER = new Set(['bark', 'łokieć', 'nadgarstek', 'klatka piersiowa', 'szyja', 'odcinek piersiowy']);

/** Ćwiczenie do kryterium siły: góra ciała → wyciskanie, plecy → martwy ciąg, reszta → przysiad. */
export function loadExerciseFor(area?: string): string {
  if (area && UPPER.has(area)) return 'Wyciskanie sztangi leżąc';
  if (area === 'odcinek lędźwiowy' || area === 'pośladek' || area === 'udo – tył') return 'Martwy ciąg';
  return 'Przysiad ze sztangą';
}

const shortName = (ex: string) => ex.replace(/ ze sztangą| sztangi leżąc/, '');

const PL = new Intl.PluralRules('pl');
const nTr = (n: number) => `${n} ${n === 1 ? 'trening' : PL.select(n) === 'few' ? 'treningi' : 'treningów'}`;
const nDni = (n: number) => (n === 1 ? '1 dzień' : `${n} dni`);

/** Tekst kryterium z danymi, zgodny z jego progami (np. „Ból ≤ 2/10 przez 7 dni”). */
export function autoText(a: RtpAuto): string {
  if (a.kind === 'pain') return `Ból ≤ ${a.max}/10 przez ${nDni(a.days)}`;
  if (a.kind === 'painFree') return `${nTr(a.count)} z rzędu z bólem ≤ ${a.max}/10`;
  // do 2/10 to w aplikacji „bez bólu” (jak w lib/painModel.ts); inny próg podajemy liczbą
  return `${shortName(a.exercise.trim()) || 'Ćwiczenie'} ${a.pct}% maksa ${a.pain === 2 ? 'bez bólu' : `z bólem ≤ ${a.pain}/10`}`;
}

/** Tekst w kształcie tworzonym przez `autoText` (same progi mogą być inne) — wolno go podmienić po zmianie progu. */
function autoShaped(text: string, kind: RtpAuto['kind']): boolean {
  const t = text.trim();
  if (kind === 'pain') return /^Ból ≤ \d+\/10 przez \d+ (dni|dzień)$/.test(t);
  if (kind === 'painFree') return /^\d+ trening\S* z rzędu z bólem ≤ \d+\/10$/.test(t);
  return /^.+ \d+% maksa (bez bólu|z bólem ≤ \d+\/10)$/.test(t);
}

/**
 * Tekst kryterium po zmianie progów (edycja etapów): nasz gotowy tekst (albo pusty) liczymy od nowa z progów,
 * a w tekście wpisanym przez trenera podmieniamy tylko zmienione liczby („3/10” → „4/10”, „7 dni” → „10 dni”,
 * „3 treningi” → „5 treningów”, „50%” → „60%”). Dzięki temu podopieczny nie widzi innej liczby niż ta, którą sprawdzamy.
 */
export function syncAutoText(text: string, prev: RtpAuto, next: RtpAuto): string {
  if (!text.trim() || autoShaped(text, next.kind) || text.trim() === autoText(prev)) return autoText(next);
  let out = text;
  const swap = (re: RegExp, was: number, now: number, make: (n: number) => string) => {
    if (was === now) return;
    let hit = false;
    out = out.replace(re, (m, n: string) => {
      if (hit || Number(n) !== was) return m;
      hit = true;
      return make(now);
    });
  };
  const p = prev as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  const num = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'number' ? (o[k] as number) : NaN);
  const painKey = next.kind === 'load' ? 'pain' : 'max';
  swap(/(\d+)\s*\/\s*10/g, num(p, painKey), num(n, painKey), (v) => `${v}/10`);
  if (next.kind === 'pain') swap(/(\d+)\s*(?:dni|dzień|dnia)/g, num(p, 'days'), num(n, 'days'), nDni);
  if (next.kind === 'painFree') swap(/(\d+)\s*trening[a-zóęą]*/g, num(p, 'count'), num(n, 'count'), nTr);
  if (next.kind === 'load') swap(/(\d+)\s*%/g, num(p, 'pct'), num(n, 'pct'), (v) => `${v}%`);
  return out;
}

/** Domyślne 4 etapy (Ochrona → Ruch bez bólu → Obciążanie → Pełny trening). */
export function defaultStages(area: string | undefined, newId: () => string): RtpStage[] {
  const ex = loadExerciseFor(area);
  const c = (text: string): RtpCriterion => ({ id: newId(), text });
  const a = (auto: RtpAuto): RtpCriterion => ({ id: newId(), text: autoText(auto), auto });
  return [
    {
      id: newId(),
      name: 'Ochrona',
      goal: 'Uspokoić ból i obrzęk, chronić miejsce urazu, ruszać tym, co nie boli.',
      criteria: [a({ kind: 'pain', max: 3, days: 3 }), c('Codzienne czynności bez bólu'), c('Brak obrzęku')],
    },
    {
      id: newId(),
      name: 'Ruch bez bólu',
      goal: 'Odzyskać pełny zakres ruchu i spokojne napięcie mięśni.',
      criteria: [a({ kind: 'pain', max: 2, days: 7 }), c('Pełny zakres ruchu'), c('Ćwiczenia izometryczne bez bólu')],
    },
    {
      id: newId(),
      name: 'Obciążanie',
      goal: 'Stopniowo dokładać ciężar i objętość, pilnując bólu następnego dnia.',
      criteria: [
        a({ kind: 'load', exercise: ex, pct: 50, pain: 2 }),
        a({ kind: 'painFree', count: 3, max: 2 }),
        c('Siła po obu stronach podobna (różnica do 10%)'),
      ],
    },
    {
      id: newId(),
      name: 'Powrót do pełnego treningu',
      goal: 'Pełny plan, sport i skoki bez ograniczeń.',
      criteria: [
        a({ kind: 'load', exercise: ex, pct: 80, pain: 2 }),
        a({ kind: 'pain', max: 2, days: 14 }),
        c('Zgoda fizjoterapeuty lub lekarza'),
        c('Pewność w ruchu, bez obaw przed urazem'),
      ],
    },
  ];
}

export function newReturnPlan(
  p: { injury: string; area?: string; side?: 'L' | 'P'; injuryId?: string; start: ISODate },
  newId: () => string,
  now = new Date().toISOString(),
): ReturnPlan {
  const stages = defaultStages(p.area, newId);
  stages[0].from = p.start;
  return {
    id: newId(),
    injury: p.injury.trim() || 'Kontuzja',
    ...(p.area ? { area: p.area } : {}),
    ...(p.area && p.side ? { side: p.side } : {}),
    ...(p.injuryId ? { injuryId: p.injuryId } : {}),
    start: p.start,
    stage: 0,
    stages,
    updatedAt: now,
  };
}

/* ---------- podgląd z danych ---------- */

export interface AutoResult {
  state: 'ok' | 'no' | 'nodata';
  text: string;
}

export interface RtpCtx {
  sessions: TrainingSession[];
  tests: TestResult[];
  today: ISODate;
}

const nf1 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
/** Ból treningu w miejscu kontuzji: z mapy bólu, a bez mapy — ogólny (w trakcie i rano). null = brak oceny. */
export function sessionPain(s: TrainingSession, area?: string, side?: 'L' | 'P'): number | null {
  const general = [s.pain, s.painNext?.level].filter((v): v is number => typeof v === 'number');
  if (area && s.painMap?.length) {
    const spots = s.painMap.filter((p) => p.area === area && (!side || !p.side || p.side === side));
    // mapa zaznaczona, ale nie w tym miejscu: tu nie bolało (rano mogło — liczymy poranny wpis)
    const vals = spots.map((p) => p.level);
    if (s.painNext) vals.push(s.painNext.level);
    return vals.length ? Math.max(...vals) : 0;
  }
  return general.length ? Math.max(...general) : null;
}

const byDate = (a: TrainingSession, b: TrainingSession) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? '');

/** Najwyższy ciężar roboczy ćwiczenia w treningu (kg). */
function topLoad(s: TrainingSession, key: string): number | null {
  let best: number | null = null;
  for (const e of s.exercises) {
    if (exerciseKey(e.name) !== key) continue;
    const vals = e.setsLog?.length
      ? e.setsLog.filter((x) => x.done !== false && !x.warmup && typeof x.load === 'number').map((x) => x.load as number)
      : [parseFloat(String(e.load ?? '').replace(',', '.'))].filter((v) => Number.isFinite(v));
    for (const v of vals) if (v > 0 && (best == null || v > best)) best = v;
  }
  return best;
}

/** Podgląd kryterium z danymi: stan i krótki opis (widzi trener i podopieczny). */
export function autoCheck(auto: RtpAuto, plan: Pick<ReturnPlan, 'area' | 'side' | 'start'>, stageFrom: ISODate | undefined, ctx: RtpCtx): AutoResult {
  const { area, side } = plan;
  const where = area ? ` (${area}${side ? ` ${side}` : ''})` : '';
  if (auto.kind === 'pain') {
    const from = addDays(ctx.today, -(auto.days - 1));
    const vals = ctx.sessions.filter((s) => s.date >= from && s.date <= ctx.today).map((s) => sessionPain(s, area, side)).filter((v): v is number => v != null);
    if (!vals.length) return { state: 'nodata', text: `Brak treningów z oceną bólu z ${auto.days} dni` };
    const avg = vals.reduce((a, v) => a + v, 0) / vals.length;
    const max = Math.max(...vals);
    return {
      state: max <= auto.max ? 'ok' : 'no',
      text: `Średnio ${nf1.format(avg)}/10, najwyżej ${max}/10${where} · ${nTr(vals.length)} z ${auto.days} dni`,
    };
  }
  const since = stageFrom ?? plan.start;
  const onStage = ctx.sessions.filter((s) => s.date >= since && s.date <= ctx.today).sort(byDate);
  if (auto.kind === 'painFree') {
    const rated = onStage.filter((s) => sessionPain(s, area, side) != null);
    if (!rated.length) return { state: 'nodata', text: 'Brak treningów z oceną bólu na tym etapie' };
    let streak = 0;
    for (let i = rated.length - 1; i >= 0 && sessionPain(rated[i], area, side)! <= auto.max; i--) streak++;
    return { state: streak >= auto.count ? 'ok' : 'no', text: `${streak} z ${auto.count} ostatnich treningów z bólem ≤ ${auto.max}/10${where}` };
  }
  // ciężar: maks sprzed kontuzji (test 1RM albo szacowany z treningów), a bez niego — obecny
  const key = exerciseKey(auto.exercise);
  const rename = (list: TrainingSession[]) => list.map((s) => ({ ...s, exercises: s.exercises.map((e) => (exerciseKey(e.name) === key ? { ...e, name: auto.exercise } : e)) }));
  const tests = ctx.tests.map((t) => (exerciseKey(t.name.replace(/\b1\s*rm\b/i, '').trim()) === key ? { ...t, name: `1RM ${auto.exercise}` } : t));
  const max =
    currentMax(rename(ctx.sessions.filter((s) => s.date < plan.start)), tests.filter((t) => t.date < plan.start), auto.exercise) ??
    currentMax(rename(ctx.sessions), tests, auto.exercise);
  if (!max) return { state: 'nodata', text: `Brak maksa w ćwiczeniu ${auto.exercise} (test 1RM albo treningi)` };
  // cel zaokrąglony do pełnych kg — tak jak go pokazujemy
  const goal = Math.round((max.value * auto.pct) / 100);
  const tries = onStage
    .map((s) => ({ kg: topLoad(s, key), pain: sessionPain(s, area, side) }))
    .filter((x): x is { kg: number; pain: number | null } => x.kg != null);
  const heaviest = (list: typeof tries) => list.reduce<(typeof tries)[number] | null>((a, x) => (!a || x.kg > a.kg ? x : a), null);
  // najlepszy wynik bez bólu, a bez takiego — najcięższy w ogóle
  const best = heaviest(tries.filter((x) => x.pain == null || x.pain <= auto.pain)) ?? heaviest(tries);
  const goalTxt = `cel ${nf0.format(goal)} kg (${auto.pct}% z ${nf0.format(max.value)} kg)`;
  if (!best) return { state: 'no', text: `Jeszcze bez tego ćwiczenia na etapie · ${goalTxt}` };
  const painOk = best.pain == null || best.pain <= auto.pain;
  const pct = Math.round((best.kg / max.value) * 100);
  return {
    state: best.kg >= goal && painOk ? 'ok' : 'no',
    text: `Najwięcej ${nf1.format(best.kg)} kg (${pct}%)${best.pain != null ? `, ból ${best.pain}/10` : ''} · ${goalTxt}`,
  };
}

/** Kryterium spełnione: odhaczone przez trenera albo potwierdzone danymi. */
export const criterionMet = (c: RtpCriterion, a: AutoResult | null) => !!c.done || a?.state === 'ok';

export interface StageView {
  stage: RtpStage;
  index: number;
  rows: { c: RtpCriterion; auto: AutoResult | null; met: boolean }[];
  met: number;
  total: number;
  /** Wszystkie kryteria spełnione. */
  ready: boolean;
  /** Dni na etapie (od początku etapu). */
  days: number;
}

export function stageView(plan: ReturnPlan, index: number, ctx: RtpCtx): StageView {
  const stage = plan.stages[index];
  const rows = stage.criteria.map((c) => {
    const auto = c.auto ? autoCheck(c.auto, plan, stage.from, ctx) : null;
    return { c, auto, met: criterionMet(c, auto) };
  });
  const met = rows.filter((r) => r.met).length;
  return { stage, index, rows, met, total: rows.length, ready: rows.length > 0 && met === rows.length, days: Math.max(0, daysBetween(stage.from ?? plan.start, ctx.today)) + 1 };
}

/** „Etap 2 z 4”. */
export const stageLabel = (plan: ReturnPlan) => (plan.doneAt ? `Wszystkie etapy (${plan.stages.length})` : `Etap ${plan.stage + 1} z ${plan.stages.length}`);

/* ---------- zmiany (trener) ---------- */

const touch = (p: ReturnPlan, now: string): ReturnPlan => ({ ...p, updatedAt: now });

/** Następny etap (z ostatniego — plan zakończony). */
export function advanceStage(plan: ReturnPlan, today: ISODate, now = new Date().toISOString()): ReturnPlan {
  if (plan.doneAt) return plan;
  const stages = plan.stages.map((s, i) => (i === plan.stage ? { ...s, to: today } : s));
  if (plan.stage >= stages.length - 1) return touch({ ...plan, stages, doneAt: today }, now);
  const next = plan.stage + 1;
  stages[next] = { ...stages[next], from: today, to: undefined };
  return touch({ ...plan, stages, stage: next }, now);
}

/** Cofnięcie o etap (albo wznowienie zakończonego planu na ostatnim etapie). */
export function backStage(plan: ReturnPlan, now = new Date().toISOString()): ReturnPlan {
  if (plan.doneAt) {
    const stages = plan.stages.map((s, i) => (i === plan.stage ? { ...s, to: undefined } : s));
    const { doneAt: _d, ...rest } = plan;
    return touch({ ...rest, stages }, now);
  }
  if (plan.stage === 0) return plan;
  const prev = plan.stage - 1;
  const stages = plan.stages.map((s, i) => (i === prev ? { ...s, to: undefined } : i === plan.stage ? { ...s, from: undefined, to: undefined } : s));
  return touch({ ...plan, stages, stage: prev }, now);
}

export function toggleCriterion(plan: ReturnPlan, stageIdx: number, id: string, now = new Date().toISOString()): ReturnPlan {
  return touch({ ...plan, stages: plan.stages.map((s, i) => (i !== stageIdx ? s : { ...s, criteria: s.criteria.map((c) => (c.id === id ? { ...c, done: !c.done } : c)) })) }, now);
}

/** Zapis edycji etapów: bez pustych kryteriów i etapów, bieżący etap w zakresie. */
export function cleanStages(stages: RtpStage[]): RtpStage[] {
  return stages
    .map((s) => ({
      ...s,
      name: s.name.trim(),
      goal: s.goal?.trim() || undefined,
      // kryterium z danymi: nasz gotowy tekst (albo pusty) zawsze zgodny z progami — także w planach zapisanych przed poprawką
      criteria: s.criteria.map((c) => ({ ...c, text: c.auto ? syncAutoText(c.text, c.auto, c.auto).trim() : c.text.trim() })).filter((c) => c.text),
    }))
    .filter((s) => s.name);
}

export function withStages(plan: ReturnPlan, stages: RtpStage[], now = new Date().toISOString()): ReturnPlan {
  const clean = cleanStages(stages);
  if (!clean.length) return plan;
  const stage = Math.min(plan.stage, clean.length - 1);
  if (!clean[stage].from) clean[stage] = { ...clean[stage], from: plan.stages[plan.stage]?.from ?? plan.start };
  return touch({ ...plan, stages: clean, stage }, now);
}
