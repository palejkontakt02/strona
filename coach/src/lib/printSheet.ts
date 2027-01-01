/**
 * Kartka A4 z planem do wydruku: trener wybiera zakres (cały plan, tydzień, jeden trening), liczbę pustych kolumn
 * na wpisy, wynik z ostatniego razu, wskazówki, miejsce na notatki i większą czcionkę. Zwraca gotowy dokument HTML
 * (czarno-biały), który aplikacja pokazuje w podglądzie i drukuje.
 */
import type { Client, ISODate, Plan, PlanExercise, PlanWorkout, SetGroup, TrainingSession } from '../domain';
import { addDays, weekStart } from './dates';
import { mergeGroups } from './plan';
import { fmtDur, fmtKm, runTotals } from './running';
import { DAY_SHORT, isCardioEx, loadShort, sameExercise, setsShort } from './planBulk';

export type PrintScope = 'plan' | 'week' | 'workout';

export interface PrintOptions {
  scope: PrintScope;
  weekIndex: number;
  workoutId?: string;
  /** Puste kolumny na wpisy (0–6). */
  cols: number;
  /** Kolumna „Ostatnio” z wynikiem z ostatniego treningu. */
  last: boolean;
  /** Wskazówki trenera (uwagi przy ćwiczeniach) pod tabelą. */
  cues: boolean;
  /** Ramka na notatki pod każdym treningiem. */
  notes: boolean;
  /** Większa czcionka. */
  big: boolean;
}

export const DEFAULT_PRINT: PrintOptions = { scope: 'week', weekIndex: 0, cols: 3, last: true, cues: true, notes: true, big: false };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const nf = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const DAY_FULL = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
const dLong = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });

/** „4–10 stycznia 2027” dla tygodnia planu; bez daty startu — pusty tekst. */
export function weekRange(plan: Pick<Plan, 'startDate'>, wi: number): string {
  if (!plan.startDate) return '';
  const from = addDays(weekStart(plan.startDate), wi * 7);
  const to = addDays(from, 6);
  return from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8, 10))}–${dLong(to)}` : `${dLong(from).replace(/ \d{4}$/, '')} – ${dLong(to)}`;
}

/** Wynik z ostatniego treningu z tym ćwiczeniem: najcięższa seria robocza „60 kg × 6” (bez ciężaru: „× 12”). */
export function lastShort(sessions: TrainingSession[], name: string): string {
  const sorted = [...sessions].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  for (const s of sorted) {
    const e = s.exercises.find((x) => sameExercise(x.name, name));
    if (!e) continue;
    const sets = (e.setsLog ?? []).filter((x) => !x.warmup && x.done !== false && x.reps != null);
    // bieg: „ciężar” to kilometry, a „powtórzenia” to minuty
    if (isCardioEx({ name, cardio: e.cardio })) {
      const t = runTotals({ ...s, exercises: [{ ...e, cardio: true }] });
      if (!t) continue;
      return [t.km > 0 ? fmtKm(t.km) : '', t.min > 0 ? fmtDur(t.min) : ''].filter(Boolean).join(', ');
    }
    if (sets.length) {
      const best = [...sets].sort((a, b) => (b.load ?? 0) - (a.load ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
      return `${best.load ? `${nf(best.load)} kg ` : ''}× ${best.reps}${best.unit ? ` ${best.unit}` : ''}`;
    }
    if (e.reps || e.load) return [e.load ? `${String(e.load).replace('.', ',')} kg` : '', e.reps ? `× ${e.reps}` : ''].filter(Boolean).join(' ');
  }
  return '';
}

/** Kolumna „Plan”: „4 × 10 · 145 kg @8”. Serie różne (np. najcięższa i lżejsze) każda osobno, żeby nie wyszło, że wszystkie są tak samo ciężkie. */
export const planCell = (e: PlanExercise) => {
  const rpe = (g: SetGroup) => (g.rpe?.trim() ? ` @${g.rpe.trim().replace('.', ',')}` : '');
  const work = mergeGroups(e.groups.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa').map((g) => ({ ...g })));
  if (isCardioEx(e) || !work.length) return setsShort(e) || '—';
  return work
    .map((g) => {
      const l = loadShort({ groups: [g] });
      return `${g.sets || '1'} × ${g.reps || '?'}${l !== '—' ? ` · ${l}` : ''}${rpe(g)}`;
    })
    .join(' + ');
};
/** „poniedziałek” albo, gdy jednostka ma datę, „czwartek, 07.01”. */
const dayText = (k: PlanWorkout) => {
  if (k.date) return `${DAY_FULL[(new Date(`${k.date}T12:00:00`).getDay() + 6) % 7]}, ${k.date.slice(8, 10)}.${k.date.slice(5, 7)}`;
  return k.day ? (DAY_FULL[k.day - 1] ?? DAY_SHORT[k.day - 1]) : '';
};

function workoutHtml(k: PlanWorkout, o: PrintOptions, sessions: TrainingSession[]): string {
  const ex = k.exercises.filter((e) => e.name.trim());
  const cols = capCols(o);
  const head = `<tr><th class="ex">Ćwiczenie</th><th class="pl">Plan</th>${o.last ? '<th class="la">Ostatnio</th>' : ''}${Array.from({ length: cols }, (_, i) => `<th class="in">${i + 1}</th>`).join('')}</tr>`;
  const rows = ex
    .map((e) => `<tr><td class="ex">${esc(e.name)}${e.perSide ? ' <span class="m">na stronę</span>' : ''}</td><td class="pl">${esc(planCell(e))}</td>${o.last ? `<td class="la">${esc(lastShort(sessions, e.name))}</td>` : ''}${'<td class="in"></td>'.repeat(cols)}</tr>`)
    .join('');
  const cues = o.cues ? ex.filter((e) => e.notes?.trim()).map((e) => `<p class="cue"><b>${esc(e.name)}:</b> ${esc(e.notes!.trim())}</p>`).join('') : '';
  const title = `${esc(k.name)}${dayText(k) ? ` · ${dayText(k)}` : ''}`;
  return `<section class="wo"><h2>${title}</h2>${ex.length ? `<table>${head}${rows}</table>` : '<p class="m">Brak ćwiczeń.</p>'}${cues}${o.notes ? '<div class="notes"><span>Notatki</span></div>' : ''}</section>`;
}

/** Tygodnie i jednostki wybrane do wydruku. */
export function printParts(plan: Plan, o: PrintOptions): { wi: number; workouts: PlanWorkout[] }[] {
  const wi = Math.max(0, Math.min(plan.weeks.length - 1, o.weekIndex));
  if (o.scope === 'plan') return plan.weeks.map((w, i) => ({ wi: i, workouts: w.workouts }));
  const week = plan.weeks[wi];
  if (!week) return [];
  if (o.scope === 'workout') {
    const k = week.workouts.find((x) => x.id === o.workoutId) ?? week.workouts[0];
    return k ? [{ wi, workouts: [k] }] : [];
  }
  return [{ wi, workouts: week.workouts }];
}

const capCols = (o: PrintOptions) => Math.max(0, Math.min(6, Math.round(o.cols)));
const sheetSub = (plan: Plan, parts: { wi: number }[]) =>
  parts.length > 1
    ? `${plan.weeks.length} tyg.${plan.startDate ? ` · start ${dLong(plan.startDate)}` : ''}`
    : parts[0]
      ? `${(plan.weeks[parts[0].wi].name || `Tydzień ${parts[0].wi + 1}`).toLowerCase()} z ${plan.weeks.length}${weekRange(plan, parts[0].wi) ? ` · ${weekRange(plan, parts[0].wi)}` : ''}`
      : '';

/** Ta sama treść co kartka HTML, jako dane (plik PDF do rozmowy: lib/planPdf.ts). */
export function sheetData(plan: Plan, client: Pick<Client, 'name'>, sessions: TrainingSession[], o: PrintOptions) {
  const parts = printParts(plan, o);
  return {
    title: `${client.name} · ${plan.name}`,
    sub: sheetSub(plan, parts),
    cols: capCols(o),
    parts: parts.map((p) => ({
      label: parts.length > 1 ? [plan.weeks[p.wi].name || `Tydzień ${p.wi + 1}`, weekRange(plan, p.wi)].filter(Boolean).join(' · ') : '',
      workouts: p.workouts.map((k) => {
        const ex = k.exercises.filter((e) => e.name.trim());
        return {
          title: `${k.name}${dayText(k) ? ` · ${dayText(k)}` : ''}`,
          rows: ex.map((e) => ({ name: `${e.name}${e.perSide ? ' (na stronę)' : ''}`, plan: planCell(e), last: o.last ? lastShort(sessions, e.name) : '' })),
          cues: o.cues ? ex.filter((e) => e.notes?.trim()).map((e) => `${e.name}: ${e.notes!.trim()}`) : [],
        };
      }),
    })),
  };
}

/** Gotowy dokument HTML kartki (do podglądu w ramce i do druku). */
export function printSheetHtml(plan: Plan, client: Pick<Client, 'name'>, sessions: TrainingSession[], o: PrintOptions, trainer?: string): string {
  const parts = printParts(plan, o);
  const many = parts.length > 1;
  const sub = sheetSub(plan, parts);
  const body = parts
    .map((p) => `${many ? `<h3 class="wk">${esc(plan.weeks[p.wi].name || `Tydzień ${p.wi + 1}`)}${weekRange(plan, p.wi) ? ` <span class="m">${esc(weekRange(plan, p.wi))}</span>` : ''}</h3>` : ''}${p.workouts.map((k) => workoutHtml(k, o, sessions)).join('')}`)
    .join('');
  const fs = o.big ? 14 : 11.5;
  const css = `*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:${fs}px/1.4 Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:black;background:white;margin:0;padding:14mm 13mm}
h1{font-size:${o.big ? 22 : 19}px;margin:0;font-weight:700}.sub{color:rgb(0 0 0/62%);margin:2px 0 0}.m{color:rgb(0 0 0/60%);font-weight:400}
.head{padding-bottom:7px;border-bottom:2.5px solid black;margin-bottom:8px}
h2{font-size:${o.big ? 15.5 : 13}px;margin:12px 0 4px;font-weight:700;break-after:avoid}h3.wk{font-size:${o.big ? 17 : 14.5}px;margin:16px 0 0;padding-top:6px;border-top:1.5px solid black}
table{border-collapse:collapse;width:100%}th,td{border:1px solid rgb(0 0 0/30%);padding:${o.big ? '7px 7px' : '5px 6px'};text-align:left;vertical-align:middle}
th{background:rgb(0 0 0/7%);font-size:${fs - 1.5}px;font-weight:600}td.ex{font-weight:600}th.pl,td.pl{width:19%}th.la,td.la{width:15%;white-space:nowrap;color:rgb(0 0 0/70%)}
th.in,td.in{width:${o.big ? 11 : 9.5}%;text-align:center}td.in{height:${o.big ? 34 : 27}px}
.cue{margin:4px 0 0;font-size:${fs - 1}px;color:rgb(0 0 0/75%)}.wo{break-inside:avoid}
.notes{border:1px solid rgb(0 0 0/30%);min-height:${o.big ? 64 : 50}px;margin-top:6px;padding:4px 6px}.notes span{font-size:${fs - 2}px;color:rgb(0 0 0/55%)}
.foot{margin-top:14px;padding-top:6px;border-top:1px solid rgb(0 0 0/30%);display:flex;justify-content:space-between;font-size:${fs - 2}px;color:rgb(0 0 0/60%)}
@page{size:A4;margin:0}`;
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${esc(`${plan.name} · ${client.name}`)}</title><style>${css}</style></head><body><div class="head"><h1>${esc(client.name)} · ${esc(plan.name)}</h1><p class="sub">${esc(sub)}</p></div>${body || '<p class="m">Brak treningów w wybranym zakresie.</p>'}<div class="foot"><span>${trainer ? `Trener: ${esc(trainer)}` : ''}</span><span>Fitowa</span></div></body></html>`;
}

/** Wysokość strony A4 w pikselach CSS (297 mm przy 96 dpi). */
export const A4_PX = { w: 793.7, h: 1122.5 };
/** Ile stron A4 zajmie treść o podanej wysokości (px). */
export const pagesFor = (heightPx: number) => Math.max(1, Math.ceil((heightPx - 2) / A4_PX.h));
