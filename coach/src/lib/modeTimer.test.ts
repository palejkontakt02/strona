import { describe, expect, it } from 'vitest';
import { amrapAt, emomAt, parseTempoStr, tabataAt, tempoAt, timerToResume, timerTotal } from './modeTimer';

describe('stoper trybów', () => {
  it('EMOM: minuta i sekundy do końca rundy', () => {
    const s = emomAt(3 * 60 + 22, { every: 60, rounds: 10 });
    expect(s.label).toBe('minuta 4 z 10');
    expect(s.left).toBe(38);
    expect(s.step).toBe(3);
    expect(emomAt(600, { every: 60, rounds: 10 }).done).toBe(true);
    expect(emomAt(0, { every: 90, rounds: 5 }).label).toBe('runda 1 z 5');
  });
  it('AMRAP: odliczanie w dół i licznik rund', () => {
    expect(amrapAt(30, { minutes: 10 }, 2)).toMatchObject({ left: 570, label: 'rundy: 2', done: false });
    expect(amrapAt(600, { minutes: 10 }, 5)).toMatchObject({ done: true, label: 'koniec · 5 rund' });
  });
  it('tabata: praca, przerwa, bez przerwy po ostatniej rundzie', () => {
    const c = { work: 20, rest: 10, rounds: 8 };
    expect(tabataAt(0, c)).toMatchObject({ kind: 'work', left: 20, label: 'praca · runda 1 z 8' });
    expect(tabataAt(25, c)).toMatchObject({ kind: 'rest', left: 5, step: 1 });
    expect(tabataAt(30, c)).toMatchObject({ kind: 'work', label: 'praca · runda 2 z 8', step: 2 });
    expect(tabataAt(8 * 20 + 7 * 10 - 1, c).done).toBe(false);
    expect(tabataAt(8 * 20 + 7 * 10, c).done).toBe(true);
    expect(timerTotal('tabata', { emom: { every: 60, rounds: 1 }, amrap: { minutes: 1 }, tabata: c, tempo: { phases: [1, 0, 1, 0], reps: 1 } })).toBe(230);
  });
  it('tempo: faza ruchu i powtórzenie, fazy zerowe pominięte', () => {
    const c = { phases: [3, 1, 1, 0] as [number, number, number, number], reps: 8 };
    expect(tempoAt(1, c)).toMatchObject({ phase: 0, left: 2, rep: 1 });
    expect(tempoAt(3.2, c)).toMatchObject({ phase: 1, rep: 1 });
    expect(tempoAt(4.5, c)).toMatchObject({ phase: 2, rep: 1 });
    expect(tempoAt(5, c)).toMatchObject({ phase: 0, rep: 2, label: 'powtórzenie 2 z 8' });
    expect(tempoAt(40, c).done).toBe(true);
  });
  it('zapis tempa z planu', () => {
    expect(parseTempoStr('3-1-X-0')).toEqual([3, 1, 1, 0]);
    expect(parseTempoStr('3110')).toEqual([3, 1, 1, 0]);
    expect(parseTempoStr('wolno')).toBeNull();
  });
});

describe('stoper po odświeżeniu strony', () => {
  const total = () => 600;
  const run = { mode: 'amrap' as const, t0: 1_000_000, base: 0, on: true, rounds: 4, at: 1_000_000 };
  it('wraca z policzonymi rundami, także niedługo po końcu', () => {
    expect(timerToResume(run, total, 1_000_000 + 300_000)).toEqual(run);
    expect(timerToResume(run, total, 1_000_000 + 900_000)).toEqual(run);
  });
  it('dawno skończony, niezaczęty i uszkodzony zapis nie wraca', () => {
    expect(timerToResume(run, total, 1_000_000 + 86_400_000)).toBeNull();
    expect(timerToResume({ ...run, on: false }, total, 1_000_100)).toBeNull();
    expect(timerToResume({ mode: 'inny' as never }, total, 1)).toBeNull();
    expect(timerToResume(null, total, 1)).toBeNull();
  });
  it('wstrzymany czeka do 3 godzin', () => {
    const p = { ...run, on: false, base: 120 };
    expect(timerToResume(p, total, p.at + 3_600_000)).toEqual(p);
    expect(timerToResume(p, total, p.at + 4 * 3_600_000)).toBeNull();
  });
});
