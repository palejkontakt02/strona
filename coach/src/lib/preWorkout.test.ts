import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import { coachMessage, preWorkout, visitWhen } from './preWorkout';

const s = (p: Partial<TrainingSession>): TrainingSession => ({ id: 'x', clientId: 'c', date: '2026-12-15', charge: 'brak', exercises: [], ...p }) as TrainingSession;

describe('karta „Przed treningiem”', () => {
  const sessions = [
    s({ id: 's1', date: '2026-12-15', workoutName: 'B – Siła góra', planId: 'p', workoutId: 'w', notes: 'Pilnować łopatek.', exercises: [{ name: 'Wyciskanie leżąc', setsLog: [{ load: 80, reps: 8 }, { load: 80, reps: 8 }, { load: 80, reps: 7 }] }, { name: 'Podciąganie', setsLog: [{ reps: 6 }, { reps: 6 }] }] }),
    s({ id: 's2', date: '2026-12-18', workoutName: 'A', pain: 3, painMap: [{ area: 'bark', side: 'P', level: 3 }] as never }),
    s({ id: 's3', date: '2026-10-01', workoutName: 'A', pain: 6 }),
  ];
  const base = { clientId: 'c', sessions, run: { planId: 'p', workoutId: 'w', name: 'B – Siła góra', date: '2026-12-22' }, today: '2026-12-22' };
  it('samopoczucie z dzisiejszej ankiety, ostatni ból, poprzednie wykonanie i uwaga', () => {
    const r = preWorkout({ ...base, checkins: [{ date: '2026-12-22', sleep: 3, energy: 3, stress: 4 }] });
    expect(r.wellness).toEqual([{ label: 'sen', value: 3 }, { label: 'energia', value: 3 }, { label: 'spokój', value: 4 }]);
    expect(r.pain).toMatchObject({ level: 3, date: '2026-12-18' });
    expect(r.prev?.date).toBe('2026-12-15');
    expect(r.prev?.rows[0]).toEqual({ name: 'Wyciskanie leżąc', text: '80 kg × 8, 8, 7' });
    expect(r.prev?.rows[1].text).toBe('2 × 6');
    expect(r.note).toEqual({ text: 'Pilnować łopatek.', date: '2026-12-15' });
  });
  it('notatka po treningu ma pierwszeństwo przed notatkami z zapisu; bez danych puste pola', () => {
    const r = preWorkout({ ...base, checkins: [], visits: [{ id: 'v', date: '2026-12-15', text: 'Zostajemy na 80 kg.', after: true, sessionId: 's1' }] });
    expect(r.note?.text).toBe('Zostajemy na 80 kg.');
    expect(r.wellness).toEqual([]);
    const empty = preWorkout({ clientId: 'c', checkins: [], sessions: [], run: { name: 'X', date: '2026-12-22' }, today: '2026-12-22' });
    expect(empty).toEqual({ wellness: [], pain: null, prev: null, note: null });
  });
  it('stary ból (ponad 30 dni) nie straszy', () => {
    expect(preWorkout({ ...base, sessions: [sessions[2]], checkins: [] }).pain).toBeNull();
  });
});

describe('wiadomość po treningu', () => {
  it('rekordy i następna wizyta', () => {
    expect(coachMessage({ first: 'Kacper', records: [{ name: 'Podciąganie', text: '× 7' }, { name: 'Wiosłowanie hantlą', text: '26 kg × 10' }], next: { date: '2026-12-28', time: '17:00' } })).toBe(
      'Dobra robota, Kacper. Dwa rekordy: podciąganie × 7 i wiosłowanie hantlą 26 kg × 10. Widzimy się w poniedziałek 28 grudnia o 17:00.',
    );
  });
  it('bez rekordów i bez wizyty', () => {
    expect(coachMessage({ first: 'Ola', records: [], done: 5, total: 5 })).toBe('Dobra robota, Ola. Cały plan na dziś zrobiony. Do zobaczenia na następnym treningu.');
    expect(coachMessage({ first: '', records: [], done: 2, total: 5 })).toBe('Dobra robota. Do zobaczenia na następnym treningu.');
    expect(visitWhen({ date: '2026-12-29', time: '9:00' })).toBe('we wtorek 29 grudnia o 9:00');
    expect(visitWhen({ date: '2026-12-29', time: '9:00' }, '2026-12-29')).toBe('dziś o 9:00');
  });
});
