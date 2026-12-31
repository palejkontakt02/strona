import { describe, expect, it } from 'vitest';
import type { Appointment } from '../domain';
import { dueMatch, nameMatches, parseCommand, slotClash } from './searchCommands';
import { fxClient } from './r10fixtures';

const clients = [
  fxClient({ id: 'k', name: 'Kacper Nowak' }),
  fxClient({ id: 'm', name: 'Marta Krawczyk' }),
  fxClient({ id: 'm2', name: 'Marta Zielińska', status: 'pauza' }),
  fxClient({ id: 'p', name: 'Paweł Wójcik' }),
  fxClient({ id: 'o', name: 'Ola Lis' }),
  fxClient({ id: 'of', name: 'Olaf Kot' }),
];
const TODAY = '2026-12-30'; // środa

describe('wyszukiwarka rozumiejąca polecenia', () => {
  it('zwykłe szukanie nie jest poleceniem', () => {
    expect(parseCommand('przysiad', clients, TODAY)).toBeNull();
    expect(parseCommand('Marta', clients, TODAY)).toBeNull();
    expect(parseCommand('wpłata', clients, TODAY)).toBeNull();
  });
  it('wpłata Marta 200: dwie Marty, aktywna pierwsza', () => {
    const c = parseCommand('wpłata Marta 200', clients, TODAY)!;
    expect(c).toMatchObject({ kind: 'payment', amount: 200, date: TODAY, missing: [] });
    expect(c.clients.map((x) => x.id)).toEqual(['m', 'm2']);
    expect(parseCommand('wplata krawczyk 150,50 zł', clients, TODAY)).toMatchObject({ amount: 150.5, clients: [{ id: 'm' }] });
    expect(parseCommand('wpłata Marta Zielińska 200 wczoraj', clients, TODAY)).toMatchObject({ date: '2026-12-29', clients: [{ id: 'm2' }] });
  });
  it('wizyta Kacper jutro 18', () => {
    expect(parseCommand('wizyta Kacper jutro 18', clients, TODAY)).toMatchObject({ kind: 'appt', date: '2026-12-31', time: '18:00', clients: [{ id: 'k' }], missing: [] });
    expect(parseCommand('wizyta Kacpra pt o 9:30', clients, TODAY)).toMatchObject({ date: '2027-01-01', time: '09:30' });
    expect(parseCommand('wizyta Kacper 04.01 17', clients, TODAY)).toMatchObject({ date: '2027-01-04', time: '17:00' });
    expect(parseCommand('wizyta Kacper jutro', clients, TODAY)!.missing).toEqual(['godzina, np. 18']);
    expect(parseCommand('wizyta jutro 18', clients, TODAY)!.missing[0]).toContain('osoba');
  });
  it('notatka, waga, plan', () => {
    expect(parseCommand('notatka Paweł plecy ok', clients, TODAY)).toMatchObject({ kind: 'note', text: 'plecy ok', clients: [{ id: 'p' }] });
    expect(parseCommand('notatka Pawła Wójcika plecy ok po masażu', clients, TODAY)).toMatchObject({ text: 'plecy ok po masażu' });
    expect(parseCommand('waga Ola 64,5', clients, TODAY)).toMatchObject({ kind: 'weight', weight: 64.5, clients: [{ id: 'o' }] });
    expect(parseCommand('waga Ola', clients, TODAY)!.missing).toHaveLength(1);
    expect(parseCommand('plan Kacper', clients, TODAY)).toMatchObject({ kind: 'plan', clients: [{ id: 'k' }], missing: [] });
  });
  it('odmiana imion', () => {
    expect(nameMatches('marty', 'Marta')).toBe(true);
    expect(nameMatches('pawla', 'Paweł')).toBe(true);
    expect(nameMatches('kacprowi', 'Kacper')).toBe(true);
    expect(nameMatches('ma', 'Marta')).toBe(false);
    expect(nameMatches('plecy', 'Paweł')).toBe(false);
  });
  it('termin zajęty i nieopłacona pozycja na tę kwotę', () => {
    const a: Appointment = { id: 'a', clientId: 'm', date: '2026-12-31', time: '17:30', status: 'planned' };
    expect(slotClash([a], '2026-12-31', '18:00')?.id).toBe('a');
    expect(slotClash([a], '2026-12-31', '18:30')).toBeUndefined();
    expect(slotClash([{ ...a, status: 'cancel' }], '2026-12-31', '18:00')).toBeUndefined();
    const c = fxClient({ payments: [{ id: 'p1', type: 'pakiet', amount: 200, date: '2026-12-01', status: 'due' }, { id: 'p2', type: 'inna', amount: 200, date: '2026-11-01', status: 'paid' }] });
    expect(dueMatch(c, 200)?.id).toBe('p1');
    expect(dueMatch(c, 150)).toBeUndefined();
  });
});
