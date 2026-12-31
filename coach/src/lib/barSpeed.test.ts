import { describe, expect, it } from 'vitest';
import { barReps, barSet, blendPatch, cutPatch, dropLimit, fmtVel, matchPatch, pxPerMeter, smooth, toGray, type Sample } from './barSpeed';

const PPM = 200; // 200 px na metr (talerz 45 cm = 90 px)
const FPS = 30;

/** Trajektoria: postój, potem powtórzenia (opuszczenie, faza w górę), y w pikselach (w dół rośnie). */
function track(reps: { down: number; up: number; rom: number; shape?: 'lin' | 'cos' }[], startTop = true, pause = 0.3): Sample[] {
  const out: Sample[] = [];
  let t = 0;
  const base = 400;
  const push = (hM: number) => (out.push({ t, y: base - hM * PPM }), (t += 1 / FPS));
  const top = (rom: number) => (startTop ? rom : 0);
  for (let i = 0; i < pause * FPS; i++) push(top(reps[0].rom));
  for (const r of reps) {
    const f = (x: number) => (r.shape === 'cos' ? (1 - Math.cos(Math.PI * x)) / 2 : x);
    if (startTop) {
      for (let i = 0; i < r.down * FPS; i++) push(r.rom * (1 - f(i / (r.down * FPS))));
      for (let i = 0; i < 0.2 * FPS; i++) push(0);
      for (let i = 0; i <= r.up * FPS; i++) push(r.rom * f(i / (r.up * FPS)));
      for (let i = 0; i < pause * FPS; i++) push(r.rom);
    } else {
      for (let i = 0; i <= r.up * FPS; i++) push(r.rom * f(i / (r.up * FPS)));
      for (let i = 0; i < 0.3 * FPS; i++) push(r.rom);
      for (let i = 0; i < r.down * FPS; i++) push(r.rom * (1 - f(i / (r.down * FPS))));
      for (let i = 0; i < pause * FPS; i++) push(0);
    }
  }
  // kamera nagrywa jeszcze chwilę po serii
  if (pause > 0) for (let i = 0; i < 0.6 * FPS; i++) push(startTop ? reps[reps.length - 1].rom : 0);
  return out;
}

describe('barSpeed: analiza trajektorii', () => {
  it('stała prędkość: MCV = zakres / czas', () => {
    const s = track([1, 2, 3].map(() => ({ down: 1, up: 0.8, rom: 0.5 })));
    const reps = barReps(s, PPM);
    expect(reps).toHaveLength(3);
    for (const r of reps) {
      expect(r.mcv).toBeGreaterThan(0.58);
      expect(r.mcv).toBeLessThan(0.66);
      expect(r.rom).toBeCloseTo(0.5, 1);
    }
  });
  it('ruch jak sinusoida: prędkość w rozsądnym zakresie, szczyt wyższy od średniej', () => {
    const reps = barReps(track([{ down: 1, up: 1, rom: 0.4, shape: 'cos' }]), PPM);
    expect(reps).toHaveLength(1);
    expect(reps[0].mcv).toBeGreaterThan(0.38);
    expect(reps[0].mcv).toBeLessThan(0.5);
    expect(reps[0].peak).toBeGreaterThan(reps[0].mcv);
  });
  it('martwy ciąg (start z dołu) też liczy fazy w górę', () => {
    const reps = barReps(track([1, 2].map(() => ({ down: 0.8, up: 1, rom: 0.55 })), false), PPM);
    expect(reps).toHaveLength(2);
    expect(reps[0].mcv).toBeGreaterThan(0.5);
  });
  it('zmęczenie: wolniejsze powtórzenia → spadek prędkości', () => {
    const s = track([0.6, 0.7, 0.8, 0.95].map((up) => ({ down: 1, up, rom: 0.45 })));
    const reps = barReps(s, PPM);
    expect(reps).toHaveLength(4);
    const set = barSet(reps.map((r) => r.mcv), 25);
    expect(set.drops[0]).toBe(0);
    expect(set.drop).toBeGreaterThanOrEqual(30);
    expect(set.stop).toBe(true);
    expect(barSet(reps.map((r) => r.mcv), 40).stop).toBe(false);
  });
  it('drgania i małe ruchy nie są powtórzeniami', () => {
    const s: Sample[] = Array.from({ length: 120 }, (_, i) => ({ t: i / FPS, y: 300 + Math.sin(i) * 4 + (i % 7) }));
    expect(barReps(s, PPM)).toHaveLength(0);
  });
  it('szum pomiaru (±3 mm) nie psuje wyniku', () => {
    const s = track([1, 2, 3].map(() => ({ down: 1, up: 0.8, rom: 0.5 }))).map((x, i) => ({ ...x, y: x.y + (((i * 7919) % 13) - 6) * 0.1 }));
    const reps = barReps(s, PPM);
    expect(reps).toHaveLength(3);
    expect(reps[1].mcv).toBeCloseTo(0.63, 1);
  });
  it('ostatnie powtórzenie bez opuszczenia: zamyka się po postoju albo na koniec serii', () => {
    const s = track([{ down: 1, up: 0.8, rom: 0.5 }], true, 0);
    // urwane zaraz po dojściu do góry
    expect(barReps(s, PPM)).toHaveLength(0);
    expect(barReps(s, PPM, { final: true })).toHaveLength(1);
  });
  it('wygładzanie', () => {
    expect(smooth([0, 0, 9, 0, 0], 3)).toEqual([0, 3, 3, 3, 0]);
  });
});

describe('barSpeed: seria, skala, formaty', () => {
  it('skala z talerza', () => {
    expect(pxPerMeter({ x: 100, y: 100 }, { x: 100, y: 190 }, 45)).toBeCloseTo(200);
    expect(pxPerMeter({ x: 0, y: 0 }, { x: 0, y: 2 })).toBeNull();
    expect(pxPerMeter({ x: 0, y: 0 }, { x: 0, y: 90 }, 5)).toBeNull();
  });
  it('podsumowanie serii', () => {
    const s = barSet([0.8, 0.75, 0.7]);
    expect(s.first).toBe(0.8);
    expect(s.best).toBe(0.8);
    expect(s.avg).toBe(0.75);
    expect(s.drop).toBe(13);
    expect(s.stop).toBe(false);
    expect(barSet([]).first).toBeNull();
  });
  it('próg trenera', () => {
    expect(dropLimit()).toBe(25);
    expect(dropLimit(20)).toBe(20);
    expect(dropLimit(90)).toBe(25);
  });
  it('format prędkości', () => {
    expect(fmtVel(0.523)).toBe('0,52 m/s');
    expect(fmtVel(null)).toBe('–');
  });
});

describe('barSpeed: śledzenie talerza na syntetycznym obrazie', () => {
  const W = 160;
  const H = 240;
  /** Szare tło z fakturą, talerz: ciemne koło z jasną tuleją. */
  function frame(cx: number, cy: number, light = 0): Uint8Array {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - cx, y - cy);
        let v = 150 + ((x * 31 + y * 17) % 23) - 11;
        if (d < 22) v = 40;
        if (d < 6) v = 220;
        if (d >= 14 && d < 16) v = 90;
        v += light;
        const j = (y * W + x) * 4;
        rgba[j] = rgba[j + 1] = rgba[j + 2] = v;
        rgba[j + 3] = 255;
      }
    return toGray(rgba, W, H);
  }
  it('śledzi przesuwający się talerz', () => {
    let pos = { x: 80, y: 180 };
    let patch = cutPatch(frame(80, 180), W, H, 80, 180, 26)!;
    expect(patch).not.toBeNull();
    for (let k = 1; k <= 20; k++) {
      const cx = 80 + Math.round(Math.sin(k / 3) * 3);
      const cy = 180 - k * 5;
      const g = frame(cx, cy, k % 2 ? 12 : -8); // migające światło
      const m = matchPatch(g, W, H, patch, pos.x, pos.y, 14);
      expect(Math.abs(m.x - cx)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.y - cy)).toBeLessThanOrEqual(1);
      patch = blendPatch(patch, cutPatch(g, W, H, m.x, m.y, 26));
      pos = m;
    }
  });
  it('wzorzec przy krawędzi kadru → null', () => {
    expect(cutPatch(frame(80, 120), W, H, 5, 120, 26)).toBeNull();
  });
});
