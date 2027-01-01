import { describe, expect, it } from 'vitest';
import { bestOf, firstStep, MAX_ATTEMPTS, maxTrySession, nextStep, tryBest, tryDone, type Attempt, type Feel } from './maxTry';

const a = (kg: number, reps = 1, feel: Feel | undefined = 'dobrze', ok = true): Attempt => ({ kg, reps, ok, feel });

describe('podejścia', () => {
  it('przy maks. 100 kg: 60×5, 75×3, 87,5×1, 95×1, 102,5×1 (przerwa 4 min)', () => {
    expect(firstStep(100)).toEqual({ kg: 60, reps: 5, rest: 0 });
    const att: Attempt[] = [];
    const out: [number, number][] = [];
    for (let i = 0; i < 5; i++) {
      const s = nextStep(att, 100)!;
      out.push([s.kg, s.reps]);
      if (i === 4) expect(s.rest).toBe(240);
      att.push(a(s.kg, s.reps));
    }
    expect(out).toEqual([[60, 5], [75, 3], [87.5, 1], [95, 1], [102.5, 1]]);
    expect(nextStep(att, 100)).toMatchObject({ kg: 105, reps: 1 });
  });
  it('ciężko przy dużym ciężarze kończy próbę, wcześniej zmniejsza skok', () => {
    expect(nextStep([a(95, 1, 'ciezko')], 100)).toBeNull();
    expect(nextStep([a(60, 5), a(75, 3, 'ciezko')], 100)).toMatchObject({ kg: 80, reps: 1 });
  });
  it('bez oceny, po nieudanym albo po ostatnim dozwolonym nie ma następnego', () => {
    expect(nextStep([{ kg: 60, reps: 5, ok: true }], 100)).toBeNull();
    expect(nextStep([a(102.5, 1, undefined, false)], 100)).toBeNull();
    expect(nextStep(Array.from({ length: MAX_ATTEMPTS }, () => a(60, 5)), 100)).toBeNull();
  });
  it('zawsze rośnie, także przy małym maksimum', () => {
    for (const max of [10, 20, 37.5, 62.5, 141]) {
      const att: Attempt[] = [];
      for (let s = nextStep(att, max); s; s = nextStep(att, max)) {
        if (att.length) expect(s.kg).toBeGreaterThan(att[att.length - 1].kg);
        att.push(a(s.kg, s.reps, 'lekko'));
      }
      expect(att).toHaveLength(MAX_ATTEMPTS);
    }
  });
});

describe('zapis', () => {
  const grant = { id: 'g', exercise: 'Przysiad ze sztangą', max: 100, at: '' };
  const o = { id: 's', clientId: 'c', date: '2026-12-30', grant, spotter: 'Michał', now: '' };
  it('pomija nieudane, lekkie to rozgrzewka, trening jest poza planem', () => {
    const s = maxTrySession({ ...o, att: [a(60, 5), a(95), a(102.5, 1, undefined, false)] })!;
    expect(s.exercises[0].setsLog).toEqual([{ load: 60, reps: 5, done: true, warmup: true }, { load: 95, reps: 1, done: true }]);
    expect(s.planId).toBe('');
    expect(s.exercises[0].notes).toBe('Asekuracja: Michał');
    expect(tryBest(s)).toBe(95);
    expect(tryDone([s], grant)).toBe(s);
    expect(tryDone([s], { id: 'inna' })).toBeUndefined();
  });
  it('bez udanego podejścia nie ma czego zapisać', () => {
    expect(maxTrySession({ ...o, att: [a(60, 5, undefined, false)] })).toBeNull();
    expect(bestOf([])).toBe(0);
  });
});
