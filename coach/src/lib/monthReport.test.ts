import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import type { DatedGoal } from './goals';
import { buildReport, latestReport, monthEnd, monthLoc, monthTitle, monthWeights, nextMonthPlan, reportCandidates, reportMonth, suggestNote, withReport } from './monthReport';
import { lift, meas, planOf } from './progressFixtures';
import type { ProgressData } from './progressTrend';

const today = '2026-12-31';
const plan = planOf('2026-11-02', 9, [1, 3]);
const sessions = [
  ...Array.from({ length: 8 }, (_x, w) => lift(addDays('2026-11-02', w * 7), 'Przysiad', 85 + w * 2.5, [5], { planId: 'p', workoutId: `k${w}-1` })),
  ...Array.from({ length: 8 }, (_x, w) => lift(addDays('2026-11-04', w * 7), 'Wyciskanie leżąc', w < 3 ? 62.5 + w * 2.5 : 67.5, [5], { planId: 'p', workoutId: `k${w}-3` })),
  lift('2026-12-28', 'Przysiad', 105, [5], { planId: 'p', workoutId: 'k8-1' }),
];
const ms = [meas('2026-11-29', 82.4, 89), meas('2026-12-06', 82.2), meas('2026-12-13', 82), meas('2026-12-20', 81.8), meas('2026-12-27', 81.6, 88)];
const goal: DatedGoal = { id: 'g', kind: 'weight', start: 84.2, startDate: '2026-09-27', target: 79.2, due: '2027-06-01', at: '2026-09-27T10:00:00Z' };
const d: ProgressData = { sessions, plans: [plan], measurements: ms, goals: [goal] };

describe('miesięczny raport od trenera', () => {
  it('aplikacja przygotowuje dane: rekord, ciało, frekwencja, zastój; pierwsze trzy zaznaczone', () => {
    const c = reportCandidates(d, '2026-12', today);
    expect(c.map((x) => x.key)).toEqual(['rec:Przysiad', 'body', 'att', 'stall:Wyciskanie leżąc']);
    expect(c[0]).toMatchObject({ title: 'Przysiad 105 kg × 5', sub: 'rekord 28 grudnia', on: true });
    expect(c[1]).toMatchObject({ title: 'Masa −0,8 kg, talia −1 cm', sub: 'średnia tygodnia, 4 pomiary w miesiącu' });
    expect(c[2].title).toMatch(/^\d+ z \d+ treningów$/);
    expect(c[2].sub).toMatch(/tydzień serii$/);
    expect(c[3]).toMatchObject({ title: 'Wyciskanie leżąc stoi 5 tygodni', sub: 'trafi do planu na styczeń', on: false });
    expect(reportCandidates({ sessions: [], plans: [], measurements: [] }, '2026-12', today)).toEqual([]);
  });
  it('zdanie na start i plan na kolejny miesiąc', () => {
    const c = reportCandidates(d, '2026-12', today);
    expect(suggestNote([c[0], c[3]], '2026-12')).toBe('Dobry miesiąc. Najbardziej cieszy mnie: przysiad 105 kg × 5. Wyciskanie leżąc stanęło, dlatego w styczniu zmieniamy bodziec.');
    expect(suggestNote([], '2026-12')).toBe('');
    const p = nextMonthPlan(d, d.goals, today);
    expect(p[0]).toEqual({ label: 'Przysiad', value: 'cel 107,5 kg × 5' });
    expect(p[1].label).toBe('Masa ciała');
    expect(p[1].value).toMatch(/^cel 8\d,\d kg$/);
  });
  it('masa w miesiącu i zapis raportu', () => {
    const w = monthWeights(d, '2026-12');
    expect(w.delta).toBe(-0.8);
    expect(w.pts.length).toBeGreaterThanOrEqual(4);
    const r = buildReport('2026-12', [{ title: ' A ' }, { title: 'B', sub: 'b' }, { title: 'C' }, { title: 'D' }], '  Dobra robota. ', [{ label: 'Przysiad', value: 'cel 110' }, { label: '', value: 'x' }], w.delta, 'Sebastian', '2026-12-31T18:00:00Z');
    expect(r).toEqual({ id: '2026-12', picks: [{ title: 'A' }, { title: 'B', sub: 'b' }, { title: 'C' }], note: 'Dobra robota.', plan: [{ label: 'Przysiad', value: 'cel 110' }], weightDelta: -0.8, sentAt: '2026-12-31T18:00:00Z', by: 'Sebastian' });
    const old = { ...r, id: '2026-11', sentAt: '2026-11-30T18:00:00Z' };
    expect(withReport([old, { ...r, note: 'stary' }], r).map((x) => [x.id, x.note])).toEqual([['2026-12', 'Dobra robota.'], ['2026-11', 'Dobra robota.']]);
    expect(latestReport([old, r], '2027-01-05')?.id).toBe('2026-12');
    expect(latestReport([old], '2027-02-20')).toBeNull();
  });
  it('miesiąc raportu i nazwy', () => {
    expect([reportMonth('2026-12-31'), reportMonth('2026-12-24'), reportMonth('2027-01-03')]).toEqual(['2026-12', '2026-11', '2026-12']);
    expect([monthTitle('2026-12'), monthLoc('2027-01'), monthEnd('2026-02')]).toEqual(['Grudzień 2026', 'styczniu', '2026-02-28']);
  });
});

import { reportReadAt, reportReadText } from './monthReport';

describe('potwierdzenie przeczytania raportu (wiadomość zwrotna)', () => {
  const r = { id: '2026-12', sentAt: '2026-12-31T10:00:00.000Z' };
  it('tekst bez myślnika długiego, z nazwą miesiąca', () => {
    expect(reportReadText('2026-12')).toBe('Raport od trenera (Grudzień 2026): przeczytane.');
  });
  it('liczy się wiadomość wysłana po raporcie; starsza (poprzednia wersja) nie', () => {
    const t = reportReadText('2026-12');
    expect(reportReadAt(undefined, r)).toBeNull();
    expect(reportReadAt([{ at: '2026-12-30T09:00:00.000Z', text: t }], r)).toBeNull();
    expect(reportReadAt([{ at: '2026-12-31T12:00:00.000Z', text: 'Dzięki!' }], r)).toBeNull();
    expect(reportReadAt([{ at: '2027-01-02T08:00:00.000Z', text: t }, { at: '2026-12-31T12:00:00.000Z', text: t }], r)).toBe('2026-12-31T12:00:00.000Z');
    expect(reportReadAt([{ at: '2026-12-31T12:00:00.000Z', text: reportReadText('2026-11') }], r)).toBeNull();
  });
});
