import { describe, expect, it } from 'vitest';
import { compareWeeks } from './planCompare';
import { fx, fxPlan } from './r10fixtures';

describe('porównanie dwóch tygodni planu', () => {
  it('ciężar w górę, reszta bez zmian', () => {
    const p = fxPlan();
    const c = compareWeeks(p.weeks[0], p.weeks[1]);
    const rows = c.groups.flatMap((g) => g.rows);
    expect(rows.find((r) => r.name === 'Wyciskanie na suwnicy')).toMatchObject({ a: '4 × 10 · 130 kg', b: '4 × 10 · 135 kg', change: '+5 kg', kind: 'up' });
    expect(rows.find((r) => r.name === 'Podciąganie')).toMatchObject({ change: 'bez zmian', kind: 'same' });
    expect(c.diffs).toBe(2);
    expect(c.total).toBe(4);
    expect(c.volumePct).toBeGreaterThan(0);
  });
  it('ubyła seria: ostrzeżenie; w lżejszym tygodniu bez ostrzeżenia', () => {
    const p = fxPlan();
    p.weeks[1].workouts[0].exercises[1] = fx('Podciąganie', [['3', '6', '']]);
    const c = compareWeeks(p.weeks[0], p.weeks[1]);
    expect(c.groups[0].rows[1]).toMatchObject({ change: '−1 seria', kind: 'down' });
    expect(c.warnings[0]).toContain('Podciąganie');
    p.weeks[1].lighter = { mode: 'sets', at: '2027-01-01' };
    expect(compareWeeks(p.weeks[0], p.weeks[1]).warnings).toEqual([]);
  });
  it('ciężar i powtórzenia w różne strony, ćwiczenie dodane i usunięte', () => {
    const p = fxPlan();
    p.weeks[1].workouts[1].exercises[0] = fx('Wyciskanie leżąc', [['4', '5', '82,5']]);
    p.weeks[1].workouts[1].exercises[1] = fx('Face pull', [['3', '15', '20']]);
    const rows = compareWeeks(p.weeks[0], p.weeks[1]).groups[1].rows;
    expect(rows[0]).toMatchObject({ change: '+2,5 kg, −1 powt.', kind: 'mixed' });
    expect(rows[1]).toMatchObject({ kind: 'added' });
    expect(rows[2]).toMatchObject({ name: 'Wiosłowanie hantlą', kind: 'removed' });
  });
  it('samo RPE albo lżejsze kolejne serie to też różnica; dystans biegu to nie kilogramy', () => {
    const p = fxPlan();
    p.weeks[1] = structuredClone(p.weeks[0]);
    p.weeks[1].workouts[0].exercises[0].groups[0].rpe = '8,5';
    p.weeks[0].workouts[0].exercises[1].groups.push({ type: 'Back-off', sets: '1', reps: '6', load: '-10%', rpe: '7' });
    p.weeks[1].workouts[0].exercises[1].groups.push({ type: 'Back-off', sets: '1', reps: '6', load: '-5%', rpe: '7' });
    p.weeks[0].workouts[1].exercises[1] = fx('Bieg', [['1', '40', '5']], { cardio: true });
    p.weeks[1].workouts[1].exercises[1] = fx('Bieg', [['1', '45', '6']], { cardio: true });
    const [a, b] = compareWeeks(p.weeks[0], p.weeks[1]).groups;
    expect(a.rows[0]).toMatchObject({ change: 'RPE 8 → 8,5', kind: 'up' });
    expect(a.rows[1]).toMatchObject({ change: 'ciężar: -10% → -5%' });
    expect(b.rows[1]).toMatchObject({ a: '40 min, 5 km', b: '45 min, 6 km', change: 'inne odcinki' });
  });
});
