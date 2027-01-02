import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import { liftAnswer, mainLiftRow, sinceMonth } from './liftAnswer';
import { liftDays } from './progressBase';

const s = (date: string, load: number, name = 'Przysiad'): TrainingSession => ({ id: date + name, clientId: 'c', date, exercises: [{ name, sets: '3', reps: '5', load: String(load) }] }) as unknown as TrainingSession;
const ses = [s('2026-09-01', 100), s('2026-11-02', 80), s('2026-12-01', 85), s('2027-01-11', 90)];

describe('odpowiedź na końcu wykresu', () => {
  it('różnica od początku okresu, rekord tylko wobec całej historii', () => {
    const pts = liftDays(ses, 'Przysiad').slice(1);
    expect(liftAnswer(pts)).toMatchObject({ diff: 10, text: '+10 kg', record: true });
    expect(liftAnswer(pts, 100)).toMatchObject({ text: '+10 kg', record: false });
  });
  it('bez zmian i spadek', () => {
    expect(liftAnswer(liftDays([s('2027-01-01', 40), s('2027-01-08', 40)], 'Przysiad'))).toMatchObject({ text: 'bez zmian', record: false });
    expect(liftAnswer(liftDays([s('2027-01-01', 57.5), s('2027-01-08', 55)], 'Przysiad'))!.text).toBe('−2,5 kg');
  });
  it('jeden trening to jeszcze nie odpowiedź', () => expect(liftAnswer(liftDays([s('2027-01-01', 40)], 'Przysiad'))).toBeNull());
  it('wiersz trenera: główne ćwiczenie z okresu', () => {
    expect(mainLiftRow(ses, '2026-11-01', '2027-01-13')).toMatchObject({ name: 'Przysiad', text: '+10 kg', load: '90 kg', record: false });
    expect(mainLiftRow([], '2026-11-01', '2027-01-13')).toBeNull();
    expect(sinceMonth('2026-11-04')).toBe('od listopada');
  });
});
