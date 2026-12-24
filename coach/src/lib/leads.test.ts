import { describe, expect, it } from 'vitest';
import {
  convertedLead,
  countNew,
  isOpenLead,
  leadFromRow,
  leadToClientPrefill,
  leadToRow,
  leadWhen,
  matchingClient,
  newLead,
  newLeadId,
  normalizeLeads,
  sortLeads,
  validateLead,
  type Lead,
} from './leads';

const base: Lead = { id: 'a', createdAt: '2026-12-20T10:00:00.000Z', name: 'Ola', source: 'strona', status: 'nowe' };

describe('statusy i licznik', () => {
  it('liczy tylko nowe', () => {
    expect(countNew([base, { ...base, status: 'kontakt' }, { ...base, status: 'nowe' }])).toBe(2);
    expect(countNew(null)).toBe(0);
  });
  it('otwarte to wszystko poza podopiecznym i odrzuconym', () => {
    expect(isOpenLead({ status: 'konsultacja' })).toBe(true);
    expect(isOpenLead({ status: 'bez odpowiedzi' })).toBe(true);
    expect(isOpenLead({ status: 'podopieczny' })).toBe(false);
    expect(isOpenLead({ status: 'odrzucone' })).toBe(false);
  });
  it('sortuje: nowe, otwarte, zamknięte; w grupie najnowsze', () => {
    const list: Lead[] = [
      { ...base, id: 'z', status: 'odrzucone', createdAt: '2026-12-23T00:00:00Z' },
      { ...base, id: 'k', status: 'kontakt', createdAt: '2026-12-22T00:00:00Z' },
      { ...base, id: 'n1', status: 'nowe', createdAt: '2026-12-01T00:00:00Z' },
      { ...base, id: 'n2', status: 'nowe', createdAt: '2026-12-10T00:00:00Z' },
    ];
    expect(sortLeads(list).map((l) => l.id)).toEqual(['n2', 'n1', 'k', 'z']);
  });
});

describe('walidacja', () => {
  it('wymaga imienia i kontaktu', () => {
    expect(validateLead({ name: '', phone: '600100200' })).toMatch(/imię/i);
    expect(validateLead({ name: 'Ola' })).toMatch(/telefon albo e-mail/);
    expect(validateLead({ name: 'Ola', phone: '600 100 200' })).toBeNull();
    expect(validateLead({ name: 'Ola', email: 'ola@example.com' })).toBeNull();
  });
  it('sprawdza e-mail, telefon i długości', () => {
    expect(validateLead({ name: 'Ola', email: 'ola@' })).toMatch(/e-mail/);
    expect(validateLead({ name: 'Ola', phone: '12' })).toMatch(/telefon/);
    expect(validateLead({ name: 'Ola', phone: 'abc 600 100 200' })).toMatch(/telefon/);
    expect(validateLead({ name: 'x'.repeat(121), phone: '600100200' })).toMatch(/120/);
    expect(validateLead({ name: 'Ola', phone: '600100200', message: 'x'.repeat(2001) })).toMatch(/2000/);
  });
});

describe('zgłoszenie → podopieczny', () => {
  const lead: Lead = { ...base, email: ' Ola@Example.com ', phone: '600100200', goal: 'Wracam po kontuzji', message: 'Kolano' };
  it('mapuje imię, e-mail, telefon i cel', () => {
    expect(leadToClientPrefill(lead)).toEqual({ name: 'Ola', email: 'ola@example.com', phone: '+48 600 100 200', goal: 'Wracam po kontuzji', status: 'aktywny' });
  });
  it('po dodaniu: status podopieczny i id klienta', () => {
    const c = convertedLead(lead, 'c1');
    expect(c.status).toBe('podopieczny');
    expect(c.clientId).toBe('c1');
    expect(lead.status).toBe('nowe');
  });
  it('znajduje istniejącego podopiecznego po e-mailu albo telefonie', () => {
    const clients = [
      { id: 'c1', name: 'A', email: 'ola@example.com' },
      { id: 'c2', name: 'B', phone: '+48 511 222 333' },
    ];
    expect(matchingClient({ email: 'OLA@example.com' }, clients)?.id).toBe('c1');
    expect(matchingClient({ phone: '511222333' }, clients)?.id).toBe('c2');
    expect(matchingClient({ phone: '700000000' }, clients)).toBeUndefined();
  });
});

describe('nowy wpis ręczny i wiersz bazy', () => {
  it('przycina pola, domyślnie źródło „reczne” i status „nowe”', () => {
    const l = newLead({ name: ' Jan ', phone: '600100200', email: 'JAN@X.PL', goal: '' }, 'id1', new Date('2026-12-24T09:00:00Z'));
    expect(l).toEqual({ id: 'id1', createdAt: '2026-12-24T09:00:00.000Z', name: 'Jan', email: 'jan@x.pl', phone: '+48 600 100 200', goal: undefined, message: undefined, note: undefined, source: 'reczne', status: 'nowe' });
    expect(newLead({ name: 'A', phone: '600100200', source: 'instagram' }, 'x').source).toBe('instagram');
  });
  it('wiersz ↔ Lead w obie strony', () => {
    const l: Lead = { ...base, email: 'a@b.pl', note: 'oddzwonić', clientId: 'c9' };
    const row = leadToRow(l);
    expect(row).toMatchObject({ created_at: base.createdAt, email: 'a@b.pl', phone: null, client_id: 'c9', note: 'oddzwonić' });
    expect(leadFromRow(row)).toEqual({ ...l, phone: undefined, goal: undefined, message: undefined });
  });
  it('pomija śmieci i poprawia nieznane wartości', () => {
    const list = normalizeLeads([null, { id: 'x' }, { id: 'y', name: 'Y', status: 'dziwny', source: 'tiktok', created_at: '2026-12-01T00:00:00Z' }]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'y', status: 'nowe', source: 'reczne' });
    expect(normalizeLeads('zle')).toEqual([]);
  });
  it('id w formacie uuid', () => {
    expect(newLeadId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('kiedy', () => {
  const now = new Date(2026, 11, 24, 15, 0);
  it('dziś, wczoraj, dni temu, data', () => {
    expect(leadWhen(new Date(2026, 11, 24, 9, 5).toISOString(), now)).toBe('dziś 09:05');
    expect(leadWhen(new Date(2026, 11, 23, 20, 0).toISOString(), now)).toBe('wczoraj 20:00');
    expect(leadWhen(new Date(2026, 11, 20, 8, 0).toISOString(), now)).toBe('4 dni temu');
    expect(leadWhen(new Date(2026, 10, 2, 8, 0).toISOString(), now)).toBe('02.11.2026');
    expect(leadWhen('zle', now)).toBe('');
  });
});
