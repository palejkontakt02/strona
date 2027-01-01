import { describe, expect, it } from 'vitest';
import { defaultDeleteAfter, inMonth, laterRecontact, monthOption, nextMonth, recontactProblem, recontactsDue, withRecontact, type Recontact } from './recontact';
import { fxClient } from './r10fixtures';

const r: Recontact = { month: '2027-09', note: 'Synek idzie do żłobka.', consentAt: '2027-01-29', deleteAfter: '2027-12-31', at: '2027-01-29' };
const ended = fxClient({ status: 'zakończony' });
const tn = { id: 'c1', clientId: 'c1', recontact: r };

describe('odezwij się', () => {
  it('miesiące do wyboru', () => {
    expect(monthOption(1, '2027-01-29')).toBeNull();
    expect(monthOption(9, '2027-01-29')).toBe('2027-09');
    expect(monthOption(2, '2027-10-05')).toBe('2028-02');
    expect(nextMonth('2027-12')).toBe('2028-01');
    expect(inMonth('2027-01-29')).toBe('w styczniu');
  });
  it('bez zgody nie ma zapisu, data usunięcia po miesiącu kontaktu', () => {
    expect(defaultDeleteAfter('2027-09')).toBe('2027-12-31');
    expect(defaultDeleteAfter('2027-12')).toBe('2028-03-31');
    expect(recontactProblem({ month: '2027-09', consent: false, deleteAfter: '2027-12-31' })).toMatch(/zgody/);
    expect(recontactProblem({ month: '2027-09', consent: true, deleteAfter: '2027-09-30' })).toMatch(/po miesiącu/);
    expect(recontactProblem({ month: '2027-09', consent: true, deleteAfter: '2027-12-31' })).toBeNull();
    expect(recontactProblem({ consent: true, deleteAfter: '' })).toMatch(/miesiąc/);
  });
  it('Pulpit: od pierwszego dnia miesiąca, po terminie tylko usunięcie', () => {
    expect(recontactsDue([ended], [tn], '2027-08-31')).toEqual([]);
    expect(recontactsDue([ended], [tn], '2027-09-01')[0].kind).toBe('call');
    expect(recontactsDue([ended], [tn], '2028-01-01')[0].kind).toBe('delete');
    const done = { ...tn, recontact: { ...r, doneAt: '2027-09-02' } };
    expect(recontactsDue([ended], [done], '2027-09-03')).toEqual([]);
    expect(recontactsDue([ended], [done], '2028-01-01')[0].kind).toBe('delete');
    expect(recontactsDue([fxClient()], [tn], '2027-09-01')).toEqual([]);
  });
  it('za miesiąc, ale nie po dacie usunięcia', () => {
    expect(laterRecontact(r, '2027-09-03')!.month).toBe('2027-10');
    expect(laterRecontact(r, '2027-11-03')!.month).toBe('2027-12');
    expect(laterRecontact(r, '2027-12-03')).toBeNull();
    expect(withRecontact(tn, null)).toEqual({ id: 'c1', clientId: 'c1' });
  });
});
