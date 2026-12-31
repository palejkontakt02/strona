import { describe, expect, it } from 'vitest';
import type { Absence } from '../domain';
import { applyVacation, rangeText, travelFor, travelWorkouts, vacationCardText, vacationDecision, vacationMessage, vacationOptions, vacationToDecide } from './vacation';
import { fxPlan, fxSession } from './r10fixtures';

const abs = (over: Partial<Absence> = {}): Absence => ({ id: 'ab1', from: '2027-01-18', to: '2027-01-24', reason: 'urlop', at: '2026-12-30T10:00:00Z', ...over });

describe('urlop podopiecznego a plan', () => {
  it('pyta o plan tylko przy dłuższej nieobecności bez decyzji', () => {
    const p = fxPlan();
    expect(vacationToDecide([abs()], p, '2027-01-05')?.id).toBe('ab1');
    expect(vacationToDecide([abs({ to: '2027-01-19' })], p, '2027-01-05')).toBeNull();
    expect(vacationToDecide([abs()], p, '2027-01-25')).toBeNull();
    expect(vacationToDecide([abs()], applyVacation(p, abs(), 'run', [], '2027-01-05'), '2027-01-05')).toBeNull();
  });
  it('pauza: tydzień 3 zaczyna się po urlopie, koniec planu tydzień później', () => {
    const o = vacationOptions(fxPlan(), abs(), [], '2027-01-05');
    expect(o.hit).toBe(2);
    expect(o.lostWeeks).toEqual(['Tydzień 3']);
    expect(o.pause).toMatchObject({ days: 7, resume: { date: '2027-01-25', week: 'Tydzień 3' }, end: '2027-02-03' });
    expect(o.timeline.map((t) => t.label)).toEqual(['T1', 'T2', 'urlop', 'T3', 'T4']);
  });
  it('urlop w środku tygodnia: po powrocie zaczyna się od pierwszego niezrobionego treningu', () => {
    const o = vacationOptions(fxPlan(), abs({ from: '2027-01-13', to: '2027-01-19' }), [fxSession('s', '2027-01-11', 'a2', [])], '2027-01-05');
    expect(o.hit).toBe(2);
    expect(o.pause.resume).toEqual({ date: '2027-01-20', week: 'Tydzień 2' });
  });
  it('zapis decyzji: pauza przesuwa, „biegnie dalej” zostawia daty', () => {
    const a = applyVacation(fxPlan(), abs(), 'pause', [fxSession('s', '2027-01-04', 'a1', [])], '2027-01-05', 'none', '2027-01-05T10:00:00Z');
    expect(a.weeks[2].workouts[0].date).toBe('2027-01-25');
    expect(a.weeks[0].workouts[0].date).toBeUndefined();
    expect(vacationDecision(a, abs())).toMatchObject({ mode: 'pause', days: 7, travel: 'none' });
    const b = applyVacation(fxPlan(), abs(), 'run', [], '2027-01-05');
    expect(b.weeks[2].workouts[0].date).toBeUndefined();
    expect(vacationDecision(b, abs())?.resume).toEqual({ date: '2027-01-25', week: 'Tydzień 4' });
  });
  it('lekki plan na wyjazd: trzy treningi w czasie urlopu', () => {
    const w = travelWorkouts('none', abs(), '2027-01-05');
    expect(w).toHaveLength(3);
    expect(w.every((k) => k.date! >= '2027-01-18' && k.date! <= '2027-01-24' && k.travel === 'ab1' && k.exercises.length === 5)).toBe(true);
    expect(new Set(w.map((k) => k.date)).size).toBe(3);
    const extra = { ...fxPlan(1), id: 'x', extra: true, weeks: [{ id: 'w', name: 'Dodatkowe', workouts: w }] };
    const list = travelFor(extra, 'ab1', [fxSession('s', '2027-01-19', w[0].id, [], { planId: 'x' })]);
    expect(list.map((x) => x.done)).toEqual([true, false, false]);
    expect(list[1]).toMatchObject({ no: 2, total: 3 });
  });
  it('teksty dla podopiecznego', () => {
    expect(rangeText(abs())).toBe('18–24 stycznia');
    expect(rangeText(abs({ from: '2027-01-28', to: '2027-02-03' }))).toBe('28 stycznia – 3 lutego');
    const v = vacationDecision(applyVacation(fxPlan(), abs(), 'pause', [], '2027-01-05', 'none'), abs())!;
    expect(vacationCardText(v)).toEqual({ title: 'Plan wstrzymany do 24 stycznia', text: 'Nic Ci nie przepada. Po powrocie zaczynasz tydzień 3 w poniedziałek 25 stycznia.' });
    expect(vacationMessage(v)).toContain('trzy lekkie treningi');
    expect(vacationMessage(v)).not.toContain('—');
  });
});
