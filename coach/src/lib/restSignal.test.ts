import { describe, expect, it } from 'vitest';
import { restCountKey, restEndKey, signalGate } from './restSignal';

describe('jeden sygnał końca przerwy (para, przerwa wspólna)', () => {
  it('dwa liczniki tej samej przerwy: sygnał raz', () => {
    const g = signalGate();
    const end = 1_700_000_000_000;
    expect(g.pass(restEndKey(end), end + 10)).toBe(true);
    expect(g.pass(restEndKey(end + 40), end + 300)).toBe(false);
  });
  it('osobne przerwy kończące się w innym czasie brzmią obie', () => {
    const g = signalGate();
    expect(g.pass(restEndKey(1_000_000), 1_000_000)).toBe(true);
    expect(g.pass(restEndKey(1_008_000), 1_008_000)).toBe(true);
  });
  it('odliczanie: każda sekunda raz, kolejna sekunda znowu', () => {
    const g = signalGate();
    const end = 2_000_000;
    expect(g.pass(restCountKey(end, 3), end - 3000)).toBe(true);
    expect(g.pass(restCountKey(end, 3), end - 2900)).toBe(false);
    expect(g.pass(restCountKey(end, 2), end - 2000)).toBe(true);
  });
  it('ta sama przerwa po dłuższym czasie (np. ponownie ustawiona) brzmi znowu', () => {
    const g = signalGate();
    expect(g.pass('end:5', 0)).toBe(true);
    expect(g.pass('end:5', 5000)).toBe(true);
  });
});
