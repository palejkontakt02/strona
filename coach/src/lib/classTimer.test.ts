import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED, ZERO_CLOCK, clockPos, nextRound, nudge, reclock, sharedAt, sharedNow, sharedTotal, skipPhase, stationAt, toggleClock, type SharedCfg } from './classTimer';

const circuit = (over: Partial<SharedCfg['circuit']> = {}): SharedCfg => ({ ...DEFAULT_SHARED, mode: 'circuit', circuit: { work: 40, rest: 20, rounds: 2, stations: 3, auto: true, ...over } });

describe('wspólny stoper: obwód', () => {
  it('liczy pracę, przerwę, rundę i zmianę stacji z samej pozycji', () => {
    const c = circuit();
    // po ostatniej pracy nie ma już przerwy
    expect(sharedTotal(c)).toBe(2 * 3 * 60 - 20);
    const a = sharedAt(c, 0);
    expect([a.kind, a.left, a.round, a.rounds, a.station, a.shift]).toEqual(['work', 40, 1, 2, 1, 0]);
    const b = sharedAt(c, 45);
    expect([b.kind, b.left, b.shift, b.round]).toEqual(['rest', 15, 1, 1]);
    const d = sharedAt(c, 60 * 3 + 5);
    expect([d.kind, d.round, d.station, d.shift]).toEqual(['work', 2, 1, 3]);
    expect(sharedAt(c, 9999).done).toBe(true);
  });

  it('każde urządzenie z tą samą pozycją pokazuje to samo', () => {
    const c = circuit();
    const clock = toggleClock(c, ZERO_CLOCK, 1_000_000);
    expect(clock.on).toBe(true);
    // telefon uczestnika dostał stan 3 s po wysyłce: pozycja + wiek = to samo co u trenera
    const trainer = sharedNow(c, clock, 1_012_000);
    const phone = sharedAt(c, clockPos(clock, 1_009_000) + 3);
    expect(phone.left).toBe(trainer.left);
    expect(phone.step).toBe(trainer.step);
  });

  it('pauza zatrzymuje pozycję, wznowienie liczy dalej', () => {
    const c = circuit();
    let k = toggleClock(c, ZERO_CLOCK, 0);
    k = toggleClock(c, k, 10_000);
    expect(k.on).toBe(false);
    expect(clockPos(k, 99_000)).toBeCloseTo(10);
    k = toggleClock(c, k, 100_000);
    expect(clockPos(k, 105_000)).toBeCloseTo(15);
  });

  it('„Zmień stacje” przeskakuje do następnego odcinka', () => {
    const c = circuit();
    let k = toggleClock(c, ZERO_CLOCK, 0);
    k = skipPhase(c, k, 5_000);
    expect(sharedNow(c, k, 5_000).kind).toBe('rest');
    expect(sharedNow(c, k, 5_000).shift).toBe(1);
    k = skipPhase(c, k, 6_000);
    const st = sharedNow(c, k, 6_000);
    expect([st.kind, st.left, st.station]).toEqual(['work', 40, 2]);
  });

  it('tryb „na przycisk”: po pracy stoper czeka na trenera', () => {
    const c = circuit({ auto: false });
    let k = toggleClock(c, ZERO_CLOCK, 0);
    const w = sharedNow(c, k, 70_000);
    expect(w.waiting).toBe(true);
    expect(w.kind).toBe('work');
    expect(w.shift).toBe(0);
    k = skipPhase(c, k, 70_000);
    const r = sharedNow(c, k, 70_500);
    expect(r.kind).toBe('rest');
    expect(r.waiting).toBe(false);
    expect(r.shift).toBe(1);
  });

  it('+10 s i −10 s przesuwają odcinek, nie wychodząc poza niego', () => {
    const c = circuit();
    let k = toggleClock(c, ZERO_CLOCK, 0);
    k = nudge(c, k, 20_000, 10);
    expect(sharedNow(c, k, 20_000).left).toBe(30);
    k = nudge(c, k, 20_000, -100);
    const st = sharedNow(c, k, 20_000);
    expect(st.kind).toBe('work');
    expect(st.left).toBeLessThanOrEqual(1);
  });

  it('„następna” w obwodzie: z pracy od razu do pracy na kolejnej stacji (bez przerwy)', () => {
    const c = circuit();
    let k = toggleClock(c, ZERO_CLOCK, 0);
    k = nextRound(c, k, 70_000);
    const st = sharedNow(c, k, 70_000);
    expect([st.round, st.kind, st.left, st.station]).toEqual([1, 'work', 40, 3]);
  });

  it('skrócenie programu w trakcie: stoper pokazuje koniec, a „Od nowa” startuje od zera', () => {
    const c = circuit();
    const k = toggleClock(c, ZERO_CLOCK, 0);
    const shorter = circuit({ rounds: 1, work: 10, rest: 5 });
    const k2 = reclock(shorter, k, 300_000);
    expect(sharedNow(shorter, k2, 300_000).done).toBe(true);
    const again = toggleClock(shorter, k2, 301_000);
    expect(clockPos(again, 301_000)).toBe(0);
    expect(again.on).toBe(true);
  });

  it('rotacja: osoba ze stacji startowej przechodzi po kolei', () => {
    expect([0, 1, 2, 3].map((sh) => stationAt(2, sh, 3))).toEqual([2, 0, 1, 2]);
    expect(stationAt(0, 5, 0)).toBe(0);
  });
});

describe('wspólny stoper: EMOM, AMRAP, tabata', () => {
  it('EMOM liczy minuty i rundy', () => {
    const c: SharedCfg = { ...DEFAULT_SHARED, mode: 'emom', emom: { every: 60, rounds: 5 } };
    const st = sharedAt(c, 125);
    expect([st.round, st.rounds, st.left]).toEqual([3, 5, 55]);
    expect(sharedAt(c, 300).done).toBe(true);
  });
  it('AMRAP odlicza do zera', () => {
    const c: SharedCfg = { ...DEFAULT_SHARED, mode: 'amrap', amrap: { minutes: 2 } };
    expect(sharedAt(c, 30).left).toBe(90);
    expect(sharedAt(c, 120).done).toBe(true);
  });
  it('tabata przeplata pracę z przerwą', () => {
    const c: SharedCfg = { ...DEFAULT_SHARED, mode: 'tabata', tabata: { work: 20, rest: 10, rounds: 8 } };
    expect(sharedAt(c, 5).kind).toBe('work');
    expect(sharedAt(c, 25).kind).toBe('rest');
    expect(sharedAt(c, 35).round).toBe(2);
  });
});
