import { describe, expect, it } from 'vitest';
import { warmupSteps, warmupTarget } from './warmup';

const kgs = (t: number) => warmupSteps(t).map((s) => `${s.kg}×${s.reps}`);

describe('warmupSteps', () => {
  it('ciężki ciężar: pełna drabinka 20×10, 40/60/75/90%', () => {
    expect(kgs(100)).toEqual(['20×10', '40×5', '60×3', '75×2', '90×1']);
    expect(kgs(140)).toEqual(['20×10', '55×5', '85×3', '105×2', '125×1']);
  });
  it('zaokrągla do 2,5 kg', () => {
    expect(kgs(115)).toEqual(['20×10', '45×5', '70×3', '87.5×2', '102.5×1']);
  });
  it('średni ciężar: trzy kroki', () => {
    expect(kgs(80)).toEqual(['20×10', '32.5×5', '47.5×3', '65×2']);
    expect(kgs(60)).toEqual(['20×10', '25×5', '35×3', '47.5×2']);
  });
  it('lekki ciężar: mniej kroków, bez kroków ≤ gryfu', () => {
    expect(kgs(40)).toEqual(['20×10', '30×3']);
    expect(kgs(50)).toEqual(['20×10', '25×5', '37.5×3']);
  });
  it('bez powtórzonych ciężarów i bez kroku równego ciężarowi roboczemu', () => {
    for (const t of [22.5, 25, 27.5, 41, 43, 57.5, 62.5, 99, 101]) {
      const s = warmupSteps(t).map((x) => x.kg);
      expect(new Set(s).size).toBe(s.length);
      expect(s.every((k) => k < t)).toBe(true);
      expect(s.slice(1).every((k) => k > 20)).toBe(true);
    }
  });
  it('ciężar ≤ gryfu: brak rozgrzewki', () => {
    expect(warmupSteps(20)).toEqual([]);
    expect(warmupSteps(NaN)).toEqual([]);
  });
  it('talerze na stronę', () => {
    const s = warmupSteps(100);
    expect(s[0].perSide).toEqual([]);
    expect(s[1].perSide).toEqual([10]);
    expect(s[4].perSide).toEqual([25, 10]);
  });
});

const set = (load: string, extra: Partial<{ warmup: boolean; done: boolean }> = {}) => ({ load, ...extra });

describe('warmupTarget', () => {
  it('pierwsze ćwiczenie ze sztangą ≥ 40 kg', () => {
    const ex = [
      { name: 'Pompki', sets: [set('')] },
      { name: 'Wyciskanie hantli', sets: [set('30')] },
      { name: 'Przysiad ze sztangą', sets: [set('80'), set('80')] },
      { name: 'Martwy ciąg', sets: [set('120')] },
    ];
    expect(warmupTarget(ex)).toEqual({ index: 2, kg: 80 });
  });
  it('pomija lekką sztangę i bierze kolejną', () => {
    const ex = [
      { name: 'Wiosłowanie sztangą', sets: [set('30')] },
      { name: 'Martwy ciąg', sets: [set('100,5')] },
    ];
    expect(warmupTarget(ex)).toEqual({ index: 1, kg: 100.5 });
  });
  it('liczy pierwszą serię roboczą, nie wstępną', () => {
    const ex = [{ name: 'Przysiad ze sztangą', sets: [set('40', { warmup: true }), set('90')] }];
    expect(warmupTarget(ex)).toEqual({ index: 0, kg: 90 });
  });
  it('po zaliczeniu serii roboczej znika', () => {
    const ex = [{ name: 'Przysiad ze sztangą', sets: [set('90', { done: true }), set('90')] }];
    expect(warmupTarget(ex)).toBeNull();
  });
  it('cardio i brak sztangi: nic', () => {
    expect(warmupTarget([{ name: 'Bieg', cardio: true, sets: [set('100')] }])).toBeNull();
    expect(warmupTarget([{ name: 'Leg press', sets: [set('200')] }])).toBeNull();
  });
});
