import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import { igHandle, recordLines, recordShare } from './recordShare';

const s = (date: string, load: number, reps = 5, name = 'Przysiad'): TrainingSession => ({
  id: date,
  clientId: 'k',
  date,
  charge: 'brak',
  exercises: [{ name, setsLog: [{ load: 40, reps: 8, warmup: true }, { load, reps }] }],
} as unknown as TrainingSession);

const client = { name: 'Kacper Nowak', measurements: [{ id: 'm', date: '2026-05-01', weight: 82 }] };

describe('recordShare', () => {
  const sessions = [s('2026-01-10', 95), s('2026-03-10', 97.5), s('2026-07-20', 100), s('2026-07-27', 102.5)];
  it('różnica do poprzedniego najcięższego i wynik sprzed pół roku', () => {
    const d = recordShare(client, sessions, { name: 'Przysiad', date: '2026-07-27', load: 102.5, reps: 5 });
    expect(d).toMatchObject({ load: 102.5, reps: 5, diff: 2.5, then: { load: 95, months: 6 }, firstName: 'Kacper', bodyweight: 82, fileBase: 'rekord-przysiad-2026-07-27' });
    const l = recordLines(d, { name: true, weight: true, body: false });
    expect(l).toMatchObject({ name: 'Kacper', exercise: 'PRZYSIAD', big: '102,5', unit: 'kg', reps: '5 powtórzeń', note: '+2,5 kg · 6 miesięcy temu 95 kg' });
    expect(l.body).toBeUndefined();
  });
  it('ćwiczenie młodsze niż pół roku: od pierwszego zapisu; bez imienia i ciężaru', () => {
    const d = recordShare(client, sessions.slice(1), { name: 'Przysiad', date: '2026-07-27', load: 102.5, reps: 1 });
    expect(d.then).toEqual({ load: 97.5, months: 5 });
    const l = recordLines(d, { name: false, weight: false, body: true });
    expect(l.name).toBeUndefined();
    expect(l.big).toBe('1,25');
    expect(l.unit).toBeUndefined();
    expect(l.body).toBeUndefined();
    expect(l.note).toBe('+5% w 5 miesięcy');
    expect(l.reps).toBe('× masa ciała · 1 powtórzenie');
    expect(recordLines(d, { name: false, weight: false, body: false }).big).toBe('REKORD');
  });
  it('masa ciała przy ciężarze, brak „+” gdy ciężar nie większy', () => {
    const d = recordShare(client, [s('2026-07-01', 110, 1), s('2026-07-27', 100, 8)], { name: 'Przysiad', date: '2026-07-27', load: 100, reps: 8 });
    expect(d.diff).toBeNull();
    expect(d.then).toBeNull();
    expect(recordLines(d, { name: true, weight: true, body: true }).body).toBe('masa ciała 82 kg · 1,22 × masa ciała');
  });
  it('konto na Instagramie', () => {
    expect(igHandle('@trener.seba')).toBe('trener.seba');
    expect(igHandle('https://www.instagram.com/trener_seba/?hl=pl')).toBe('trener_seba');
    expect(igHandle('zła nazwa')).toBeUndefined();
    expect(igHandle('')).toBeUndefined();
  });
});
