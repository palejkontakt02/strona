import { describe, expect, it } from 'vitest';
import type { Appointment } from '../domain';
import { eveningText, inHours, minutesUntil, morningIncludesVisits, placeName, reminderDue, reminderSendAt, reminderText, visitReminderMode } from './visitReminder';

const A = (extra: Partial<Appointment> = {}): Appointment => ({ id: 'a1', clientId: 'c1', date: '2026-10-26', time: '17:00', status: 'planned', ...extra });
const at = (iso: string) => new Date(`${iso}:00`); // czas lokalny
const LOC = [{ id: 'l1', name: 'Studio' }];

describe('tryb', () => {
  it('z profilu, domyślnie rano', () => {
    expect(visitReminderMode(undefined)).toBe('morning');
    expect(visitReminderMode({})).toBe('morning');
    expect(visitReminderMode({ visitReminder: 'x' })).toBe('morning');
    expect(visitReminderMode({ visitReminder: 'before2h' })).toBe('before2h');
    expect(visitReminderMode({ visitReminder: 'evening' })).toBe('evening');
    expect(morningIncludesVisits('morning')).toBe(true);
    expect(morningIncludesVisits('before2h')).toBe(false);
    expect(morningIncludesVisits('evening')).toBe(false);
  });
});

describe('kiedy wysłać', () => {
  it('2 godziny przed: pierwsza pełna godzina, gdy zostało mniej niż 3 godziny', () => {
    expect(reminderDue(A(), 'before2h', at('2026-10-26T14:00'))).toBe(false); // 3 h
    expect(reminderDue(A(), 'before2h', at('2026-10-26T15:00'))).toBe(true); // 2 h
    expect(reminderDue(A(), 'before2h', at('2026-10-26T16:00'))).toBe(true); // zaległe (np. przerwa w harmonogramie), deduplikacja w bazie
    expect(reminderDue(A(), 'before2h', at('2026-10-26T17:00'))).toBe(false);
    expect(reminderDue(A({ time: '17:30' }), 'before2h', at('2026-10-26T14:00'))).toBe(false);
    expect(reminderDue(A({ time: '17:30' }), 'before2h', at('2026-10-26T15:00'))).toBe(true);
    // po północy
    expect(reminderDue(A({ date: '2026-10-27', time: '01:00' }), 'before2h', at('2026-10-26T23:00'))).toBe(true);
    expect(minutesUntil(A({ date: '2026-10-27', time: '01:00' }), at('2026-10-26T23:00'))).toBe(120);
  });
  it('minuty liczone od pełnej godziny sprawdzenia', () => {
    expect(minutesUntil(A(), new Date('2026-10-26T15:00:30'))).toBe(120);
    expect(minutesUntil(A(), new Date('2026-10-26T15:02:00'))).toBe(120);
  });
  it('wieczorem o 20:00 dzień wcześniej; rano o 7:00', () => {
    expect(reminderDue(A(), 'evening', at('2026-10-25T20:00'))).toBe(true);
    expect(reminderDue(A(), 'evening', at('2026-10-25T19:00'))).toBe(false);
    expect(reminderDue(A(), 'evening', at('2026-10-26T20:00'))).toBe(false);
    expect(reminderDue(A(), 'morning', at('2026-10-26T07:00'))).toBe(true);
    expect(reminderDue(A(), 'morning', at('2026-10-26T15:00'))).toBe(false);
  });
  it('odwołana, zrobiona albo bez godziny — nic', () => {
    expect(reminderDue(A({ status: 'cancel' }), 'before2h', at('2026-10-26T15:00'))).toBe(false);
    expect(reminderDue(A({ sessionId: 's1' }), 'before2h', at('2026-10-26T15:00'))).toBe(false);
    expect(reminderDue(A({ time: '' }), 'before2h', at('2026-10-26T15:00'))).toBe(false);
  });
  it('godzina wysyłki do podglądu', () => {
    expect(reminderSendAt(A(), 'before2h')).toEqual({ date: '2026-10-26', time: '15:00' });
    expect(reminderSendAt(A({ time: '17:30' }), 'before2h')).toEqual({ date: '2026-10-26', time: '15:00' });
    expect(reminderSendAt(A({ time: '01:00' }), 'before2h')).toEqual({ date: '2026-10-25', time: '23:00' });
    expect(reminderSendAt(A(), 'evening')).toEqual({ date: '2026-10-25', time: '20:00' });
    expect(reminderSendAt(A(), 'morning')).toEqual({ date: '2026-10-26', time: '07:00' });
  });
});

describe('treść', () => {
  it('2 godziny przed', () => {
    expect(reminderText(A({ locationId: 'l1' }), 'before2h', LOC)).toEqual({ title: 'Niedługo wizyta', body: 'Trening o 17:00 w Studio. Za 2 godziny.' });
    expect(reminderText(A({ time: '17:30' }), 'before2h').body).toBe('Trening o 17:30. Za 2,5 godziny.');
    expect(reminderText(A({ time: '09:15', kind: 'Konsultacja', location: 'sala 2' }), 'before2h').body).toBe('Konsultacja o 9:15 w sala 2. Za 2 godz. 15 min.');
  });
  it('wieczorem i rano', () => {
    expect(reminderText(A({ locationId: 'l1' }), 'evening', LOC)).toEqual({ title: 'Jutro wizyta', body: 'Jutro trening o 17:00 w Studio.' });
    expect(reminderText(A(), 'morning')).toEqual({ title: 'Masz dziś trening', body: 'Wizyta o 17:00' });
    expect(reminderText(A({ kind: 'Masaż' }), 'morning')).toEqual({ title: 'Masz dziś wizytę', body: 'Masaż o 17:00' });
    expect(eveningText([A({ time: '17:00', kind: 'Konsultacja' }), A({ time: '09:00', locationId: 'l1' })], LOC)).toEqual({ title: 'Jutro wizyty', body: 'Jutro: trening o 9:00 w Studio, konsultacja o 17:00.' });
    expect(eveningText([])).toBeNull();
  });
  it('pomocnicze', () => {
    expect([60, 90, 120, 150, 165, 45].map(inHours)).toEqual(['godzinę', '1,5 godziny', '2 godziny', '2,5 godziny', '2 godz. 45 min', '45 min']);
    expect(placeName({ locationId: 'zz', location: 'park' }, LOC)).toBe('park');
    expect(placeName({}, LOC)).toBe('');
  });
});

describe('zapis w profilu trenera', () => {
  it('normalizeProfile zachowuje tryb 2 h / wieczór, rano = brak pola', async () => {
    const { normalizeProfile } = await import('./trainerProfile');
    expect(normalizeProfile({ visitReminder: 'before2h' }).visitReminder).toBe('before2h');
    expect(normalizeProfile({ visitReminder: 'evening' }).visitReminder).toBe('evening');
    expect(normalizeProfile({ visitReminder: 'morning' })).toEqual({});
    expect(normalizeProfile({ visitReminder: 'zawsze' })).toEqual({});
  });
});
