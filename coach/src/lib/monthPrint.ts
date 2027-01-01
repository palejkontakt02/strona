import type { Appointment, Client, Plan, YearMonth } from '../domain';
import { fmtDay, plural, pln } from '../format';
import { fmtLifted } from './athleteWeek';
import { monthName, type MonthClient } from './monthClient';

/*
 * Raport miesięczny jako kartka A4 do wydruku albo zapisu PDF (80): wybrany miesiąc, trzy liczby, rekordy, pomiary,
 * komentarz trenera i plan na kolejny miesiąc. Ból i płatności są domyślnie wyłączone.
 */

export type ReportPart = 'att' | 'records' | 'measures' | 'pain' | 'paid';
export type ReportParts = Record<ReportPart, boolean>;
export const REPORT_PARTS: [ReportPart, string][] = [['att', 'frekwencja'], ['records', 'rekordy'], ['measures', 'pomiary'], ['pain', 'ból'], ['paid', 'płatności']];
export const DEFAULT_PARTS: ReportParts = { att: true, records: true, measures: true, pain: false, paid: false };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const nf = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const count = (n: number, one: string, few: string, many: string) => plural(n, one, few, many);

export const nextMonth = (m: YearMonth): YearMonth => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};
/** „styczeń” (bez roku). */
export const monthOnly = (m: YearMonth) => new Date(`${m}-15T12:00:00`).toLocaleDateString('pl-PL', { month: 'long' });

/** Podpowiedź do „Plan na …”: treningi w tygodniu, plan i umówione wizyty w kolejnym miesiącu. Trener może ją zmienić. */
export function nextPlanHint(c: Pick<Client, 'id' | 'daysPerWeek'>, plans: readonly Plan[], appts: readonly Appointment[], month: YearMonth): string {
  const nx = nextMonth(month);
  const visits = appts.filter((a) => a.clientId === c.id && a.status === 'planned' && !a.kind && a.date.startsWith(nx)).map((a) => a.date).sort();
  const plan = plans.find((p) => p.clientId === c.id && p.active && !p.extra && !p.parallel && !p.template);
  const d = c.daysPerWeek;
  const parts = [d ? `${d} ${count(d, 'trening', 'treningi', 'treningów')} w tygodniu` : '', plan ? `plan „${plan.name}”` : '', visits.length ? `umówione wizyty: ${visits.length}, pierwsza ${fmtDay(visits[0])}` : ''].filter(Boolean);
  const s = parts.join(', ');
  return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}.` : '';
}

const row = (k: string, v: string) => `<div class="mr-row"><span>${k}</span><span>${v}</span></div>`;
const section = (title: string, inner: string) => `<section class="mr-sec"><div class="mr-h">${esc(title)}</div>${inner}</section>`;

/** Treść kartki (bez dokumentu: dokłada go openPrint z lib/print.ts). */
export function monthReportHtml(r: MonthClient, o: { parts?: ReportParts; comment?: string; next?: string; trainer?: string } = {}): string {
  const parts = o.parts ?? DEFAULT_PARTS;
  const tiles: [string, string][] = [
    ...(parts.att ? [[`${r.done}${r.goal ? ` z ${r.goal}` : ''}`, count(r.goal ?? r.done, 'trening', 'treningi', 'treningów')] as [string, string]] : []),
    ...(parts.att && r.kg > 0 ? [[fmtLifted(r.kg), 'łączny ciężar'] as [string, string]] : []),
    ...(parts.records ? [[String(r.records.length), count(r.records.length, 'rekord', 'rekordy', 'rekordów')] as [string, string]] : []),
  ];
  const text = (t: string) => `<p>${esc(t.trim()).replace(/\n/g, '<br>')}</p>`;
  return `<style>
  body{font-size:14px;line-height:1.5;margin:20mm 18mm}
  .mr{max-width:640px;margin:0 auto}
  .mr-top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;margin-bottom:20px}
  .mr-title{font-size:24px;font-weight:700;line-height:1.2}.mr-sub{color:rgb(0 0 0/62%)}.mr-tr{text-align:right;color:rgb(0 0 0/62%)}.mr-tr b{display:block;color:black}
  .mr-tiles{display:flex;gap:12px}.mr-tile{flex:1;background:rgb(0 0 0/6%);border-radius:16px;padding:16px 8px;text-align:center}
  .mr-tile b{display:block;font-size:24px;line-height:1.2}.mr-tile span{color:rgb(0 0 0/62%);font-size:13px}
  .mr-sec{margin-top:22px;break-inside:avoid}.mr-h{font-size:12px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:rgb(0 0 0/62%);margin-bottom:4px}
  .mr-row{display:flex;justify-content:space-between;gap:16px;padding:8px 0;border-bottom:1px solid rgb(0 0 0/14%)}.mr-row:last-child{border-bottom:0}.mr-row span:last-child{text-align:right;white-space:nowrap}
  .mr-sec p{margin:4px 0 0}
  </style><div class="mr">
  <div class="mr-top"><div><div class="mr-title">Raport miesięczny</div><div class="mr-sub">${esc(r.name)} · ${esc(monthName(r.month))}</div></div>${o.trainer ? `<div class="mr-tr">trener<b>${esc(o.trainer)}</b></div>` : ''}</div>
  ${tiles.length ? `<div class="mr-tiles">${tiles.map(([v, l]) => `<div class="mr-tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>` : ''}
  ${parts.records && r.records.length ? section('Rekordy', r.records.map((x) => row(esc(x.name), `<b>${esc(x.load)} kg × ${esc(x.reps)}</b>`)).join('')) : ''}
  ${parts.measures && r.measures.length ? section('Pomiary', r.measures.map((m) => row(esc(m.label), `${nf(m.from)} → <b>${nf(m.to)} ${esc(m.unit)}</b>`)).join('')) : ''}
  ${parts.pain ? section('Ból', row('Najwyższy zgłoszony w miesiącu', `<b>${r.painMax != null ? `${r.painMax} z 10` : 'bez zgłoszeń'}</b>`)) : ''}
  ${parts.paid ? section('Płatności', row('Wpłaty w miesiącu', `<b>${esc(pln(r.paid))}</b>`)) : ''}
  ${o.comment?.trim() ? section('Komentarz trenera', text(o.comment)) : ''}
  ${o.next?.trim() ? section(`Plan na ${monthOnly(nextMonth(r.month))}`, text(o.next)) : ''}
  </div>`;
}

/** Dane do wiadomości: bez części, które trener odznaczył (pierwsze dwie linie zostają, po nich widać, że raport poszedł). */
export const pickParts = (r: MonthClient, parts: ReportParts): MonthClient => ({ ...r, kg: parts.att ? r.kg : 0, records: parts.records ? r.records : [], measures: parts.measures ? r.measures : [] });

/** Dopiski do wiadomości z raportem: ból i płatności (gdy włączone), komentarz i plan na kolejny miesiąc. */
export function reportNote(r: MonthClient, o: { parts: ReportParts; comment?: string; next?: string }): string {
  return [
    o.parts.pain ? `Ból: ${r.painMax != null ? `najwyżej ${r.painMax} z 10` : 'bez zgłoszeń'}.` : '',
    o.parts.paid ? `Wpłaty w miesiącu: ${pln(r.paid)}.` : '',
    o.comment?.trim() ?? '',
    o.next?.trim() ? `Plan na ${monthOnly(nextMonth(r.month))}: ${o.next.trim()}` : '',
  ].filter(Boolean).join('\n');
}
