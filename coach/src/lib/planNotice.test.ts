import { describe, expect, it } from 'vitest';
import type { Plan } from '../domain';
import { mergeRows, nextNotice, noticeBlocks, noticeText, noticeTitle, openNotice, planChanges } from './planNotice';

const ex = (id: string, name: string, sets: string, reps: string, load = '') => ({ id, name, rest: '2:00', groups: [{ type: 'Robocze' as const, sets, reps, load, rpe: '' }] });
const plan = (): Plan => ({
  id: 'p', clientId: 'c', name: 'P', active: true, startDate: '2027-01-04',
  weeks: [1, 2].map((n) => ({ id: `w${n}`, name: `T${n}`, workouts: [{ id: `k${n}`, name: 'A', day: 3, exercises: [ex(`a${n}`, 'Przysiad', '4', '5', '90'), ex(`b${n}`, 'Plank', '3', '30 s')] }] })),
});
const T = '2027-01-05';
const edit = (f: (p: Plan) => void, from = plan()) => { const p = structuredClone(from); f(p); return p; };

describe('zmiany planu', () => {
  const after = edit((p) => p.weeks.forEach((w, i) => { const e = w.workouts[0].exercises; e[0].groups[0].sets = '3'; e[1].groups[0].reps = '40 s'; e.push(ex(`c${i}`, 'Wykroki', '3', '10')); }));
  const rows = planChanges(plan(), after, T);
  it('ta sama zmiana w kilku tygodniach to jeden wiersz', () => {
    expect(rows.map((r) => [r.name, noticeText(r), r.ids.length])).toEqual([['Przysiad', '3 serie zamiast 4', 2], ['Plank', '40 s zamiast 30 s', 2], ['Wykroki', 'nowe, 3 serie po 10', 2]]);
    expect(noticeTitle(rows.length)).toBe('Zmieniły się trzy rzeczy');
    expect(rows.map(noticeBlocks)).toEqual([{ kind: 'sets', keep: 3, added: 0, removed: 1 }, { kind: 'more' }, { kind: 'sets', keep: 0, added: 3, removed: 0 }]);
  });
  it('bez zmian, nowy tydzień i treningi z przeszłości nie robią karty', () => {
    expect(planChanges(plan(), plan(), T)).toEqual([]);
    expect(planChanges(plan(), edit((p) => void p.weeks.push({ ...structuredClone(p.weeks[0]), id: 'w3' })), T)).toEqual([]);
    expect(planChanges(plan(), edit((p) => void (p.weeks[0].workouts[0].exercises[0].groups[0].sets = '2')), '2027-01-12')).toEqual([]);
  });
  it('zrobione nie robią karty; po terminie planu liczą się niezrobione', () => {
    const e = edit((p) => p.weeks.forEach((w) => void (w.workouts[0].exercises[0].groups[0].sets = '2')));
    expect(planChanges(plan(), e, T, new Set(['k1', 'k2']))).toEqual([]);
    expect(planChanges(plan(), e, '2027-03-01', new Set(['k1']))[0].ids).toEqual(['a2']);
  });
  it('usunięte ćwiczenie, ciężar i dzień', () => {
    const r = planChanges(plan(), edit((p) => { p.weeks[1].workouts[0].exercises.pop(); p.weeks[1].workouts[0].exercises[0].groups[0].load = '82.5'; p.weeks[1].workouts[0].day = 4; }), T);
    expect(r.map(noticeText)).toEqual(['czwartek, wcześniej środa', '82,5 kg zamiast 90 kg', 'już bez tego ćwiczenia']);
  });
  it('kolejna poprawka dopisuje się do niezamkniętej karty, a cofnięta znika', () => {
    const first = nextNotice(undefined, undefined, rows, 'mecz', T)!;
    const second = edit((p) => p.weeks.forEach((w) => void (w.workouts[0].exercises[0].groups[0].sets = '2')), after);
    const n = nextNotice(first, undefined, planChanges(after, second, T), 'mecz', T)!;
    expect(n.id).not.toBe(first.id);
    expect(n.rows.map(noticeText)).toEqual(['2 serie zamiast 4', '40 s zamiast 30 s', 'nowe, 3 serie po 10']);
    expect(mergeRows(first.rows, planChanges(after, plan(), T))).toEqual([]);
    // po „Jasne” karta zaczyna się od nowa
    expect(nextNotice(first, first.id, planChanges(after, second, T), '', T)!.rows.map(noticeText)).toEqual(['2 serie zamiast 3']);
  });
  it('bez informowania: nie ma nowej karty, a otwarta mówi prawdę', () => {
    expect(nextNotice(undefined, undefined, rows, '', T, true)).toBeUndefined();
    const first = nextNotice(undefined, undefined, rows, '', T)!;
    const second = edit((p) => p.weeks.forEach((w) => void (w.workouts[0].exercises[0].groups[0].sets = '4')), after);
    expect(nextNotice(first, undefined, planChanges(after, second, T), '', T, true)).toMatchObject({ id: first.id, rows: [{ name: 'Plank' }, { name: 'Wykroki' }] });
  });
  it('„Jasne” zamyka tylko tę kartę', () => {
    const n = nextNotice(undefined, undefined, rows, '', T)!;
    expect(openNotice({ notice: n }, undefined)?.id).toBe(n.id);
    expect(openNotice({ notice: n }, n.id)).toBeNull();
    expect(openNotice({}, undefined)).toBeNull();
  });
});
