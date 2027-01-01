/**
 * Miesięczny raport postępów od trenera: aplikacja przygotowuje dane (rekordy, masa, frekwencja, zastój),
 * trener wybiera najwyżej trzy, dopisuje zdanie i plan na kolejny miesiąc. Zapis: `client.monthReports[]`
 * (zwykły zapis trenera), podopieczny czyta w Postępach. Czyste funkcje, testy w monthReport.test.ts.
 */
import type { ISODate, YearMonth } from '../domain';
import { plural } from '../format';
import { absentWeek } from './absence';
import { addDays, weekStart, localDay } from './dates';
import { goalProgress, goalTitle, type DatedGoal } from './goals';
import { plateaus } from './plateau';
import { monthSummary, shiftMonth, weightTrend } from './progress';
import { fieldChange, kgPl, signedPl, type Pt } from './progressBase';
import type { ProgressData } from './progressTrend';
import { nearestRecord } from './recordBoard';
import { attendance, weekRun } from './regularity';
import { num } from './parse';
import { weekStreak } from './weekStreak';

export interface ReportPick {
  title: string;
  sub?: string;
}

export interface ReportPlanRow {
  label: string;
  value: string;
}

export interface MonthReport {
  /** Miesiąc, którego dotyczy („2026-12”); jeden raport na miesiąc. */
  id: YearMonth;
  picks: ReportPick[];
  /** Zdanie od trenera. */
  note: string;
  plan: ReportPlanRow[];
  /** Zmiana masy w miesiącu (średnia tygodnia), do nagłówka wykresu. */
  weightDelta?: number;
  sentAt: string;
  /** Imię trenera. */
  by?: string;
}

export const MAX_PICKS = 3;

const monthNom = (ym: YearMonth) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('pl-PL', { month: 'long' });
/** „Grudzień 2026”. */
export function monthTitle(ym: YearMonth): string {
  const t = new Date(`${ym}-15T12:00:00`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
  return t.charAt(0).toLocaleUpperCase('pl') + t.slice(1);
}
export const monthName = monthNom;

/** Ostatni dzień miesiąca. */
export function monthEnd(ym: YearMonth): ISODate {
  return addDays(`${shiftMonth(ym, 1)}-01`, -1);
}

const dayMonth = (iso: ISODate) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });

export interface Candidate extends ReportPick {
  key: string;
  /** Zaznaczona na start (pierwsze trzy). */
  on: boolean;
}

/** Dane przygotowane przez aplikację: od najważniejszych. */
export function reportCandidates(d: ProgressData, month: YearMonth, today: ISODate): Candidate[] {
  const end = monthEnd(month) < today ? monthEnd(month) : today;
  const start = `${month}-01`;
  const sessions = d.sessions.filter((s) => s.date <= end);
  const list: (ReportPick & { key: string })[] = [];
  const sum = monthSummary(sessions, month);
  for (const r of sum.records.slice(0, 2)) {
    const load = num(r.load);
    list.push({ key: `rec:${r.name}`, title: `${r.name} ${load != null ? kgPl(load) : '?'} kg × ${String(r.reps)}`, sub: `rekord ${dayMonth(r.date)}` });
  }
  const ms = d.measurements.filter((m) => m.date <= end && !m.hidden);
  const w = fieldChange(weightTrend(ms).avg, addDays(start, -1), end);
  const waist = fieldChange(ms.filter((m) => m.waist != null).map((m) => ({ x: m.date, y: m.waist! })), addDays(start, -1), end);
  if (w || waist) {
    const bits = [w ? `Masa ${w.delta === 0 ? 'bez zmian' : `${signedPl(w.delta)} kg`}` : '', waist ? `talia ${waist.delta === 0 ? 'bez zmian' : `${signedPl(waist.delta)} cm`}` : ''].filter(Boolean).join(', ');
    const n = ms.filter((m) => m.date >= start).length;
    list.splice(Math.min(1, list.length), 0, { key: 'body', title: bits.charAt(0).toLocaleUpperCase('pl') + bits.slice(1), sub: `średnia tygodnia, ${n} ${plural(n, 'pomiar', 'pomiary', 'pomiarów')} w miesiącu` });
  }
  const absent = d.absences?.length ? absentWeek(d.absences) : undefined;
  const cells = weekStreak(d.plans, sessions, end, absent, 60).cells;
  const doneBy = new Map<ISODate, number>();
  for (const s of sessions) doneBy.set(weekStart(s.date), (doneBy.get(weekStart(s.date)) ?? 0) + 1);
  const inMonth = cells.filter((c) => c.monday >= weekStart(start) && c.monday <= end);
  const att = attendance(inMonth, start, end, d.daysPerWeek ?? 0, doneBy);
  const run = weekRun(sessions, end, d.absences).current;
  if (sum.sessions > 0) {
    const title = att.pct != null && att.planned >= sum.sessions ? `${att.done} z ${att.planned} ${plural(att.planned, 'treningu', 'treningów', 'treningów')}` : `${sum.sessions} ${plural(sum.sessions, 'trening', 'treningi', 'treningów')} w miesiącu`;
    list.splice(Math.min(2, list.length), 0, { key: 'att', title, sub: run >= 2 ? `${run}. tydzień serii` : undefined });
  }
  for (const p of plateaus(sessions, end).slice(0, 1)) list.push({ key: `stall:${p.name}`, title: `${p.name} stoi ${p.weeks} ${plural(p.weeks, 'tydzień', 'tygodnie', 'tygodni')}`, sub: `trafi do planu na ${monthAcc(shiftMonth(month, 1))}` });
  return list.map((c, i) => ({ ...c, on: i < MAX_PICKS }));
}

const monthAcc = (ym: YearMonth) => monthNom(ym);
const LOC = ['styczniu', 'lutym', 'marcu', 'kwietniu', 'maju', 'czerwcu', 'lipcu', 'sierpniu', 'wrześniu', 'październiku', 'listopadzie', 'grudniu'];
/** „w styczniu”. */
export const monthLoc = (ym: YearMonth) => LOC[Number(ym.slice(5, 7)) - 1];

/** Zdanie na start (trener je poprawia): z zaznaczonych zmian. */
export function suggestNote(picks: ReportPick[], month: YearMonth): string {
  if (!picks.length) return '';
  const first = picks[0].title;
  const stall = picks.find((p) => /stoi/.test(p.title));
  const next = monthLoc(shiftMonth(month, 1));
  const head = `Dobry miesiąc. Najbardziej cieszy mnie: ${first.charAt(0).toLocaleLowerCase('pl') + first.slice(1)}.`;
  return stall ? `${head} ${stall.title.split(' stoi')[0]} stanęło, dlatego w ${next} zmieniamy bodziec.` : `${head} W ${next} idziemy dalej tym samym tempem.`;
}

/** Plan na kolejny miesiąc z celów i rekordu w zasięgu (trener może poprawić). */
export function nextMonthPlan(d: ProgressData, goals: DatedGoal[] | undefined, today: ISODate): ReportPlanRow[] {
  const rows: ReportPlanRow[] = [];
  const near = nearestRecord(d.sessions, today);
  if (near) rows.push({ label: near.name, value: `cel ${kgPl(near.load)} kg × ${near.reps}` });
  for (const g of goals ?? []) {
    const p = goalProgress(g, { sessions: d.sessions, measurements: d.measurements }, today);
    if (p.state === 'done' || g.due < today) continue;
    rows.push({ label: g.kind === 'weight' ? 'Masa ciała' : g.kind === 'lift' ? g.exName ?? 'Siła' : goalTitle(g).split(' do ')[0], value: g.kind === 'weight' && p.current != null && p.needPace != null ? `cel ${kgPl(Math.round((p.current + p.needPace * 4.3) * 10) / 10)} kg` : g.kind === 'lift' && g.exName ? `cel ${goalTitle(g).slice(g.exName.length + 1)}` : goalTitle(g) });
    if (rows.length >= 3) break;
  }
  return rows.slice(0, 3);
}

/** Masa w miesiącu: średnia 7 dni w dniach z pomiarem (z kilkoma dniami sprzed miesiąca, żeby linia miała początek). */
export function monthWeights(d: Pick<ProgressData, 'measurements'>, month: YearMonth): { pts: Pt[]; delta: number | null } {
  const end = monthEnd(month);
  const start = `${month}-01`;
  const avg = weightTrend(d.measurements.filter((m) => m.date <= end && !m.hidden)).avg;
  const pts = avg.filter((p) => p.x >= addDays(start, -10));
  const ch = fieldChange(avg, addDays(start, -1), end);
  return { pts, delta: ch ? ch.delta : null };
}

export function buildReport(month: YearMonth, picks: ReportPick[], note: string, plan: ReportPlanRow[], weightDelta: number | null, by?: string, at = new Date().toISOString()): MonthReport {
  return {
    id: month,
    picks: picks.slice(0, MAX_PICKS).map((p) => ({ title: p.title.trim().slice(0, 120), ...(p.sub?.trim() ? { sub: p.sub.trim().slice(0, 160) } : {}) })),
    note: note.trim().slice(0, 1000),
    plan: plan.filter((r) => r.label.trim() && r.value.trim()).slice(0, 5).map((r) => ({ label: r.label.trim().slice(0, 60), value: r.value.trim().slice(0, 80) })),
    ...(weightDelta != null ? { weightDelta } : {}),
    sentAt: at,
    ...(by ? { by } : {}),
  };
}

/** Lista raportów z nowym (ten sam miesiąc zastępuje poprzedni), najwyżej 24, od najnowszego. */
export function withReport(list: MonthReport[] | undefined, r: MonthReport): MonthReport[] {
  return [r, ...(list ?? []).filter((x) => x.id !== r.id)].sort((a, b) => b.id.localeCompare(a.id)).slice(0, 24);
}

/** Miesiąc, za który teraz pisze się raport: bieżący od 25. dnia, wcześniej poprzedni. */
export function reportMonth(today: ISODate): YearMonth {
  return Number(today.slice(8, 10)) >= 25 ? today.slice(0, 7) : shiftMonth(today.slice(0, 7), -1);
}

/** Najnowszy raport do pokazania podopiecznemu (wysłany w ostatnich 45 dniach). */
export function latestReport(list: MonthReport[] | undefined, today: ISODate): MonthReport | null {
  const r = [...(list ?? [])].sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0];
  return r && localDay(r.sentAt) >= addDays(today, -45) ? r : null;
}

/** Wiadomość zwrotna po „Przeczytane” u podopiecznego: trafia do rozmowy, więc trener widzi ją także w chmurze. */
export const reportReadText = (ym: YearMonth) => `Raport od trenera (${monthTitle(ym)}): przeczytane.`;

/** Kiedy podopieczny potwierdził przeczytanie tej wersji raportu (wiadomość w rozmowie po wysłaniu raportu); null: jeszcze nie. */
export function reportReadAt(inbox: { at: string; text: string; hidden?: boolean }[] | undefined, r: Pick<MonthReport, 'id' | 'sentAt'>): string | null {
  const t = reportReadText(r.id);
  const hit = (inbox ?? []).filter((n) => n.text.trim() === t && n.at >= r.sentAt).sort((a, b) => a.at.localeCompare(b.at))[0];
  return hit ? hit.at : null;
}
