import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import { angleDeg, angleText, clock, isDone } from './drawing';
import { bodyOf, canShift, cropRect, outlinePath, standHint } from './samePose';
import { commentsForExercise, withSetComment } from './setComments';
import { clampStart, clipsOf, defaultPair, sendTo, sharedLength } from './videoPair';

const s = (id: string, date: string, video?: string) => ({ id, clientId: 'c', date, exercises: [{ name: 'Przysiad', setsLog: [{ load: 40, reps: 5, warmup: true }, { load: 70, reps: 5, ...(video ? { video } : {}) }] }] }) as unknown as TrainingSession;

describe('155 dwa nagrania obok siebie', () => {
  const clips = clipsOf([s('b', '2026-05-08', 'v2'), s('a', '2026-03-04', 'v1'), s('x', '2026-04-01')], 'przysiad');
  it('od najstarszego, z ciężarem i numerem serii', () => {
    expect(clips.map((c) => [c.ref, c.label])).toEqual([['v1', '70 kg, seria 1'], ['v2', '70 kg, seria 1']]);
    expect(defaultPair(clips, 'v2')!.map((c) => c.ref)).toEqual(['v1', 'v2']);
    expect(defaultPair(clips.slice(0, 1))).toBeNull();
  });
  it('wspólny odcinek i początek w granicach filmu', () => {
    expect(sharedLength(6, 0.4, 5, 0)).toBe(5);
    expect(sharedLength(NaN, 0, 5, 0)).toBe(0);
    expect(clampStart(-1, 5)).toBe(0);
    expect(clampStart(9, 5)).toBe(4.8);
  });
  it('odmiana imienia tylko pewna', () => {
    expect(sendTo('Kacper')).toBe('Wyślij Kacprowi');
    expect(sendTo('Marta')).toBe('Wyślij Marcie');
    expect(sendTo('Romeo')).toBe('Wyślij: Romeo');
  });
});
describe('156 rysowanie', () => {
  it('kąt z proporcjami obrazka, zaokrąglony', () => {
    expect(angleDeg([[0, 0.5], [0.5, 0.5], [0.5, 0]], 100, 200)).toBe(90);
    expect(angleText(92)).toBe('ok. 90°');
    expect(isDone({ tool: 'line', pts: [[0, 0], [0, 0.01]] })).toBe(false);
    expect(clock(67.4)).toBe('1:07');
  });
  it('obrazek trafia do serii, zostaje przy zmianie tekstu i znika z komentarzem', () => {
    const a = withSetComment(s('a', '2026-05-08', 'v1'), 0, 1, 'kolano na zewnątrz', 't', 'sb:c/1.jpg');
    expect(commentsForExercise([a], 'Przysiad')[0]).toMatchObject({ img: 'sb:c/1.jpg', video: 'v1', setNo: 1 });
    expect(withSetComment(a, 0, 1, 'inny').exercises[0].setsLog![1].coachNote).toMatchObject({ text: 'inny', img: 'sb:c/1.jpg' });
    expect(withSetComment(a, 0, 1, '').exercises[0].setsLog![1].coachNote).toBeUndefined();
  });
});
describe('198 ta sama poza', () => {
  it('wycinek 3:4 nigdy nie wychodzi poza zdjęcie', () => {
    for (const [W, H] of [[1920, 1080], [1080, 1920], [900, 1200]])
      for (const z of [1, 1.3, 9])
        for (const sh of [-1, 0, 1]) {
          const r = cropRect(W, H, z, sh);
          expect(r.w / r.h).toBeCloseTo(0.75);
          expect(r.y).toBeGreaterThanOrEqual(-1e-6);
          expect(r.y + r.h).toBeLessThanOrEqual(H + 1e-6);
        }
    expect(canShift(900, 1200, 1)).toBe(false);
    expect(canShift(900, 1200, 1.2)).toBe(true);
  });
  const pts = (top: number, bottom: number) => Array.from({ length: 33 }, (_, i) => ({ x: 0.5, y: i === 0 ? top : i >= 27 ? bottom : (top + bottom) / 2, visibility: 0.9 }));
  it('podpowiedź tylko z policzonej sylwetki', () => {
    const prev = bodyOf(pts(0.1, 0.9))!;
    expect(prev.h).toBeCloseTo(0.8);
    expect(standHint(prev, bodyOf(pts(0.15, 0.86))).text).toBe('Podejdź pół kroku bliżej');
    expect(standHint(prev, bodyOf(pts(0.1, 0.9)))).toMatchObject({ ok: true });
    expect(standHint(prev, null).ok).toBe(false);
    expect(bodyOf(null)).toBeNull();
  });
  it('obrys maski; pusta maska nic nie rysuje', () => {
    const m = new Float32Array(90 * 120);
    expect(outlinePath(m, 90, 120)).toBe('');
    for (let y = 20; y < 100; y++) for (let x = 30; x < 60; x++) m[y * 90 + x] = 1;
    expect(outlinePath(m, 90, 120)).toMatch(/^M[\d.]+ [\d.]+L.*Z$/);
  });
});
