import { describe, expect, it } from 'vitest';
import type { Client } from '../domain';
import { startProgress, startSteps, startVisible, type StartInput } from './onboardingChecklist';

const base = (extra: Partial<Client> = {}) => ({ id: 'n', name: 'Nowa Osoba', status: 'aktywny', payments: [], measurements: [], tests: [], injuryLog: [], checkins: [], ...extra }) as Client;
const input = (c: Client, extra: Partial<StartInput> = {}): StartInput => ({ client: c, account: 'unknown', healthDone: false, plans: 0, appointments: 0, sessions: 0, ...extra });

describe('lista startowa', () => {
  it('nowa osoba bez niczego: 0 z 7', () => {
    const s = startSteps(input(base()));
    expect(s.map((x) => x.id)).toEqual(['account', 'rodo', 'intake', 'photos', 'measure', 'plan', 'visit']);
    expect(startProgress(s)).toEqual({ done: 0, total: 7 });
  });
  it('kroki liczą się z danych', () => {
    const c = base({
      consents: [
        { id: 'health', on: true, at: '2026-12-01' },
        { id: 'media', on: false, at: '2026-12-01' },
      ],
      progressPhotos: [{ id: 'f', date: '2026-12-02', ref: 'x', pose: 'przód', at: '' }],
      selfMeasurements: [{ id: 'm', date: '2026-12-02', weight: 70 }],
    });
    const s = startSteps(input(c, { account: 'active', plans: 1, appointments: 1 }));
    const done = Object.fromEntries(s.map((x) => [x.id, x.done]));
    expect(done).toEqual({ account: true, rodo: true, intake: false, photos: true, measure: true, plan: true, visit: true });
    expect(startProgress(s).done).toBe(6);
  });
  it('ukryte zdjęcia i pomiary się nie liczą; ankieta przez wywiad trenera', () => {
    const c = base({ progressPhotos: [{ id: 'f', date: '2026-12-02', ref: 'x', pose: 'przód', at: '', hidden: true }], selfMeasurements: [{ id: 'm', date: '2026-12-02', hidden: true }] });
    const s = startSteps(input(c, { healthDone: true }));
    expect(s.find((x) => x.id === 'photos')!.done).toBe(false);
    expect(s.find((x) => x.id === 'measure')!.done).toBe(false);
    expect(s.find((x) => x.id === 'intake')!.done).toBe(true);
  });
  it('widoczna przez 30 dni od startu, nie po ukryciu ani po zrobieniu wszystkiego', () => {
    const c = base({ startDate: '2026-12-01' });
    const s = startSteps(input(c));
    expect(startVisible(c, s, '2026-12-24', 0)).toBe(true);
    expect(startVisible(c, s, '2027-01-05', 0)).toBe(false);
    expect(startVisible({ ...c, onboardingHidden: true }, s, '2026-12-24', 0)).toBe(false);
    expect(startVisible({ ...c, status: 'pauza' }, s, '2026-12-24', 0)).toBe(false);
    expect(startVisible(c, s.map((x) => ({ ...x, done: true })), '2026-12-24', 0)).toBe(false);
    // start w przyszłości też widoczny
    expect(startVisible({ ...c, startDate: '2027-01-10' }, s, '2026-12-24', 0)).toBe(true);
  });
  it('bez daty startu: do 3 treningów', () => {
    const c = base();
    const s = startSteps(input(c));
    expect(startVisible(c, s, '2026-12-24', 2)).toBe(true);
    expect(startVisible(c, s, '2026-12-24', 3)).toBe(false);
  });
});
