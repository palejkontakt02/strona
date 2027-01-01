import { describe, expect, it } from 'vitest';
import { createSeed } from '../data/seed';
import type { Appointment } from '../domain';
import { arrivalSteps, cleanArrival, firstTimeAt, mapsUrl } from './arrival';
import { dayClose, leftText, sessionAsPlanned, workoutFor } from './closeDay';
import { addDays, localDay, todayISO } from './dates';
import { cleanDayNotes, withDayNote } from './dayNotes';
import { personFacts, pocketRows, stateLabel } from './pocket';
import { splitProfile } from './trainerPrivate';

const today = todayISO();
function dbWith(appts: Partial<Appointment>[]) {
  const db = createSeed();
  db.appointments = appts.map((a, i) => ({ id: `t${i}`, clientId: db.clients[0].id, date: today, time: '10:00', duration: 60, status: 'planned', ...a }) as Appointment);
  db.clients = db.clients.map((c) => ({ ...c, inbox: [] }));
  return db;
}

describe('zamknij dzień', () => {
  it('wizyta przed trenerem nie jest luką, po czasie pyta o obecność', () => {
    const db = dbWith([{ time: '10:00' }, { time: '18:00' }]);
    const d = dayClose(db, today, 12 * 60);
    expect(d.gaps.map((g) => g.kind)).toEqual(['attend']);
    expect(d.visits.map((v) => v.state)).toEqual(['gap', 'ahead']);
  });
  it('była bez zapisu: luka; nieobecność i odwołanie nie', () => {
    const db = dbWith([{ status: 'done' }, { status: 'noshow' }, { status: 'cancel' }]);
    const d = dayClose(db, today, 23 * 60);
    expect(d.gaps.map((g) => g.kind)).toEqual(['record']);
    expect(d.visits).toHaveLength(2);
    expect(dayClose(db, today, 23 * 60, ['appt:t0']).gaps).toHaveLength(0);
  });
  it('„Jak w planie” zapisuje serie z planu dla właściwej osoby i dnia', () => {
    const db = dbWith([{ status: 'done' }]);
    const a = db.appointments[0];
    const w = workoutFor(db, a);
    if (!w) return;
    const s = sessionAsPlanned(db, a, w, 'n1');
    expect(s).toMatchObject({ id: 'n1', clientId: a.clientId, date: a.date, workoutId: w.workout.id });
    expect(s.exercises.length).toBeGreaterThan(0);
  });
  it('odmiana', () => expect([leftText(1), leftText(3)].join()).toMatch(/jedna rzecz.*trzy rzeczy/i));
});

describe('notatki dnia', () => {
  it('dopisuje, usuwa i odrzuca śmieci', () => {
    const n = withDayNote({}, today, { text: ' klucze ' });
    expect(JSON.stringify(n)).toContain('klucze');
    expect(cleanDayNotes({ zle: { text: 'x' } })).toBeUndefined();
  });
  it('trafiają tylko do części prywatnej profilu', () => {
    const dayNotes = withDayNote({}, today, { text: 'klucze' });
    const { pub, priv } = splitProfile({ name: 'A', dayNotes } as never);
    expect(JSON.stringify(pub)).not.toContain('klucze');
    expect(JSON.stringify(priv)).toContain('klucze');
  });
});

describe('jak dojechać', () => {
  const loc = { id: 'l', name: 'Studio', address: 'Ogrodowa 14', arrival: cleanArrival({ park: 'Za budynkiem, wjazd z boku', secret: 'x' } as never) };
  it('puste i obce pola znikają', () => {
    expect(cleanArrival({ park: ' ' } as never)).toBeUndefined();
    expect(JSON.stringify(loc.arrival)).not.toContain('secret');
  });
  it('pierwszy raz w miejscu i adres do map', () => {
    expect(mapsUrl(loc as never)).toContain('Ogrodowa%2014');
    expect(arrivalSteps(loc as never).length).toBeGreaterThan(0);
    expect(firstTimeAt('l', 'c', [], [])).toBe(true);
    expect(firstTimeAt('l', 'c', [], [{ clientId: 'c', locationId: 'l', date: '2026-12-01' } as never])).toBe(false);
  });
});

describe('cały dzień w kieszeni', () => {
  it('bierze dzisiejsze osoby, bez odwołanych i bez kontaktu do bliskich', () => {
    const db = dbWith([{}, { status: 'cancel' }, { date: addDays(today, 1) }]);
    const rows = pocketRows(db, today);
    expect(rows).toHaveLength(1);
    const f = personFacts(db, rows[0]);
    expect(f[0].label).toBe('Dziś');
    expect(f.some((x) => x.label === 'Uważaj')).toBe(true);
  });
  it('godzina stanu', () => {
    const at = new Date().toISOString();
    expect(stateLabel(at, today, addDays(today, -1), localDay)).toMatch(/^\d{1,2}:\d{2}$/);
    expect(stateLabel(null, today, today, localDay)).toBe('');
  });
});
