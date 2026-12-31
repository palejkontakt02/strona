import { describe, expect, it } from 'vitest';
import { angleAt, countReps, initRep, LM, repHint, repKindByName, repMetric, stepRep, type Pt } from './repCounter';

const blank = (): Pt[] => Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
const rad = (d: number) => (d * Math.PI) / 180;

/** Sylwetka z boku z zadanym kątem kolana (udo i podudzie po 0,2). */
function squatPose(knee: number): Pt[] {
  const lm = blank();
  const kn = { x: 0.5, y: 0.6, visibility: 0.95 };
  const an = { x: 0.5, y: 0.8, visibility: 0.95 }; // kostka pod kolanem
  // udo odchylone od pionu w górę o (180 - knee)
  const a = rad(180 - knee);
  const hip = { x: kn.x - 0.2 * Math.sin(a), y: kn.y - 0.2 * Math.cos(a), visibility: 0.95 };
  lm[LM.lKn] = kn;
  lm[LM.lAn] = an;
  lm[LM.lHip] = hip;
  // prawa strona słabo widoczna
  for (const i of [LM.rHip, LM.rKn, LM.rAn]) lm[i] = { x: 0.5, y: 0.5, visibility: 0.1 };
  return lm;
}

/** Ręce: nadgarstki `h` długości ręki nad barkami (h = 1 ręce proste w górę). */
function armsPose(h: number): Pt[] {
  const lm = blank();
  for (const [sh, el, wr, x] of [
    [LM.lSh, LM.lEl, LM.lWr, 0.4],
    [LM.rSh, LM.rEl, LM.rWr, 0.6],
  ] as const) {
    lm[sh] = { x, y: 0.5, visibility: 0.9 };
    // ręka 0,3 (ramię 0,15 + przedramię 0,15), łokieć w połowie pionowo, reszta w bok
    const up = h * 0.3;
    lm[wr] = { x: x + 0, y: 0.5 - up, visibility: 0.9 };
    const side = Math.sqrt(Math.max(0, 0.15 ** 2 - (up / 2) ** 2));
    lm[el] = { x: x + (x < 0.5 ? -side : side), y: 0.5 - up / 2, visibility: 0.9 };
  }
  return lm;
}

/** Przebieg: wartości od a do b i z powrotem, `n` klatek na pół ruchu. */
function sweep(from: number, to: number, n: number, reps: number): number[] {
  const out: number[] = [];
  for (let r = 0; r < reps; r++) {
    for (let i = 0; i < n; i++) out.push(from + ((to - from) * i) / n);
    for (let i = 0; i < n; i++) out.push(to + ((from - to) * i) / n);
  }
  out.push(from, from, from);
  return out;
}

describe('repCounter: geometria', () => {
  it('kąt w stopniach', () => {
    expect(angleAt({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(90);
    expect(angleAt({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(180);
  });
  it('kąt kolana z sylwetki', () => {
    expect(repMetric('squat', squatPose(170))!).toBeCloseTo(170, 0);
    expect(repMetric('squat', squatPose(90))!).toBeCloseTo(90, 0);
  });
  it('wysokość nadgarstków względem długości ręki', () => {
    expect(repMetric('press', armsPose(1))!).toBeCloseTo(1, 1);
    expect(repMetric('press', armsPose(0.1))!).toBeCloseTo(0.1, 1);
  });
  it('niewidoczna sylwetka → null', () => {
    const lm = squatPose(120).map((p) => ({ ...p, visibility: 0.2 }));
    expect(repMetric('squat', lm)).toBeNull();
    expect(repMetric('pushup', [])).toBeNull();
  });
  it('rodzaj z nazwy', () => {
    expect(repKindByName('Przysiad ze sztangą')).toBe('squat');
    expect(repKindByName('Goblet squat')).toBe('squat');
    expect(repKindByName('Pompki na poręczach')).toBe('pushup');
    expect(repKindByName('Wyciskanie żołnierskie')).toBe('press');
    expect(repKindByName('OHP')).toBe('press');
    expect(repKindByName('Podciąganie nachwytem')).toBe('pullup');
    expect(repKindByName('Martwy ciąg')).toBeNull();
  });
});

describe('repCounter: maszyna stanów', () => {
  it('przysiady: 5 pełnych powtórzeń', () => {
    const s = countReps('squat', sweep(172, 85, 12, 5).map(squatPose));
    expect(s.reps).toBe(5);
    expect(s.shallow).toBe(0);
  });
  it('płytkie przysiady nie liczą się, ale są zgłaszane', () => {
    const frames = [...sweep(172, 85, 12, 2), ...sweep(172, 130, 12, 2), ...sweep(172, 90, 12, 1)].map(squatPose);
    const s = countReps('squat', frames);
    expect(s.reps).toBe(3);
    expect(s.shallow).toBe(2);
  });
  it('drgania przy pozycji startowej nie dają powtórzeń (histereza)', () => {
    const jitter = Array.from({ length: 200 }, (_, i) => 168 + (i % 2 ? 6 : -6));
    expect(countReps('squat', jitter.map(squatPose)).reps).toBe(0);
  });
  it('bez pozycji startowej nic się nie liczy', () => {
    // zaczyna w dole i tylko lekko się rusza
    const s = countReps('squat', sweep(95, 120, 10, 3).map(squatPose));
    expect(s.reps).toBe(0);
  });
  it('pompki: kąt łokcia', () => {
    // pompki: ten sam układ co kolano — bark–łokieć–nadgarstek
    const pose = (deg: number) => {
      const lm = blank();
      const el = { x: 0.5, y: 0.5, visibility: 0.9 };
      const a = rad(180 - deg);
      lm[LM.lEl] = el;
      lm[LM.lWr] = { x: 0.5, y: 0.7, visibility: 0.9 };
      lm[LM.lSh] = { x: 0.5 - 0.2 * Math.sin(a), y: 0.5 - 0.2 * Math.cos(a), visibility: 0.9 };
      return lm;
    };
    expect(countReps('pushup', sweep(170, 85, 10, 4).map(pose)).reps).toBe(4);
  });
  it('wyciskanie nad głowę: od barków do wyprostu', () => {
    const s = countReps('press', sweep(0.05, 1, 10, 6).map(armsPose));
    expect(s.reps).toBe(6);
  });
  it('wyciskanie z niepełnym wyprostem → płytkie', () => {
    const s = countReps('press', sweep(0.05, 0.6, 10, 3).map(armsPose));
    expect(s.reps).toBe(0);
    expect(s.shallow).toBe(3);
  });
  it('podciąganie: zwis → broda nad drążkiem', () => {
    // w podciąganiu nadgarstki stoją, barki idą w górę — miara maleje od ~1 do ~0,2
    const s = countReps('pullup', sweep(1, 0.15, 10, 4).map(armsPose));
    expect(s.reps).toBe(4);
  });
  it('krótka utrata sylwetki nie psuje liczenia', () => {
    const frames: (Pt[] | null)[] = sweep(172, 85, 12, 3).map(squatPose);
    frames.splice(30, 0, null, null, null);
    expect(countReps('squat', frames).reps).toBe(3);
  });
  it('długa utrata sylwetki: start od nowa bez doliczania', () => {
    let s = initRep('squat');
    for (const m of [170, 170, 140, 110]) s = stepRep(s, m).state;
    expect(s.phase).toBe('moving');
    for (let i = 0; i < 60; i++) s = stepRep(s, null).state;
    expect(s.phase).toBe('wait');
    expect(s.reps).toBe(0);
  });
  it('podpowiedzi', () => {
    expect(repHint(initRep('squat'), false)).toMatch(/Nie widzę/);
    expect(repHint({ ...initRep('squat'), phase: 'top', last: 'shallow' }, true)).toMatch(/Płytkie/);
    expect(repHint(initRep('pullup'), true)).toMatch(/Zawiśnij/);
  });
});
