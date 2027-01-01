import { afterEach, describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import { gapText, returnRecord, suggestStart } from './newStart';
import { setNewStarts } from './recordStart';
import { exerciseRecords, records } from './strength';

const s = (date: string, load: number, reps = 5) => ({ id: date, clientId: 'c', date, exercises: [{ name: 'Przysiad', setsLog: [{ load, reps }] }] }) as unknown as TrainingSession;
const all = [s('2025-01-10', 100), s('2025-02-10', 120), s('2026-05-01', 70), s('2026-05-08', 75)];
afterEach(() => setNewStarts([]));

describe('193 rekord od powrotu', () => {
  it('proponuje pierwszy trening po najdłuższej przerwie', () => {
    expect(suggestStart(all)?.date).toBe('2026-05-01');
    expect(suggestStart(all.slice(0, 2))).toBeNull();
    expect(gapText(95)).toBe('3 miesiącach');
  });
  it('rekord od powrotu obok rekordu życia', () => {
    const r = returnRecord(all, 'Przysiad', '2026-05-01')!;
    expect(r.best.load).toBe(75);
    expect(r.gain).toBe(5);
    expect(r.life?.load).toBe(120);
    expect(returnRecord(all, 'Przysiad', '2026-06-01')).toBeNull();
  });
  it('gratulacje liczą się od nowego startu, a dawny rekord zostaje w historii', () => {
    expect(records(all).map((r) => r.date)).toEqual(['2025-02-10']);
    setNewStarts([{ id: 'c', prefs: [{ id: 'newStart', from: '2026-05-01' }] }]);
    expect(records(all).map((r) => r.date)).toEqual(['2026-05-08', '2025-02-10']);
    expect(exerciseRecords(all, 'Przysiad').e1?.load).toBe(75);
  });
  it('wyłączone gratulacje i inna osoba: po staremu', () => {
    setNewStarts([{ id: 'c', prefs: [{ id: 'newStart', from: '2026-05-01', praise: false }] }, { id: 'x', prefs: [{ id: 'newStart', from: '2026-05-01' }] }]);
    expect(records(all)).toHaveLength(1);
  });
});
