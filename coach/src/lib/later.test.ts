import { describe, expect, it } from 'vitest';
import type { Appointment, Client, TrainerNotes } from '../domain';
import { at, laterOptions, laterState, lateLabel, morningDay, promisesFor, round5, taskDays, taskTitle, waitingLabel } from './later';

const ap = (date: string, time: string, x: Partial<Appointment> = {}) => ({ id: date + time, clientId: 'k', date, time, duration: 60, status: 'planned', ...x }) as Appointment;

describe('wyślij jutro rano (180)', () => {
  it('po północy „rano” to jeszcze ten sam dzień', () => {
    expect(morningDay(new Date(2026, 10, 10, 23, 30))).toBe('2026-11-11');
    expect(morningDay(new Date(2026, 10, 11, 0, 30))).toBe('2026-11-11');
  });
  it('krok 5 minut w górę', () => {
    expect(round5('07:31')).toBe('07:35');
    expect(round5('23:58')).toBe('23:55');
  });
  it('7:30 w Polsce także po zmianie czasu', () => {
    expect(at('2026-10-24', '07:30').toISOString()).toBe('2026-10-24T05:30:00.000Z');
    expect(at('2026-10-25', '07:30').toISOString()).toBe('2026-10-25T06:30:00.000Z');
    expect(at('2027-03-28', '07:30').toISOString()).toBe('2027-03-28T05:30:00.000Z');
  });
});

describe('odpisz później (182)', () => {
  const d = '2026-11-10';
  it('pory z dzisiejszego kalendarza', () => {
    const o = laterOptions([ap(d, '19:00'), ap(d, '20:30', { status: 'cancel' }), ap('2026-11-11', '07:00')], at(d, '14:00'));
    expect(o.map((x) => x.at)).toEqual([at(d, '20:15'), at(d, '21:30'), at('2026-11-11', '06:30')].map((x) => x.toISOString()));
  });
  it('minione pory znikają, bez wizyt zostaje rano', () => {
    expect(laterOptions([], at(d, '22:00')).map((x) => x.title)).toEqual(['Jutro']);
  });
  const c = { inbox: [{ id: 'm', at: '2026-11-10T10:00:00Z', text: 'hej' }], replies: [] } as unknown as Client;
  const tn = { replyLater: { at: '2026-11-10T15:00:00Z', msgId: 'm', setAt: '2026-11-10T11:00:00Z' } };
  it('czeka, wraca, a po odpowiedzi trenera znika', () => {
    expect(laterState(tn, c, Date.parse('2026-11-10T12:00:00Z'))?.state).toBe('later');
    expect(laterState(tn, c, Date.parse('2026-11-10T15:00:00Z'))?.state).toBe('due');
    const r = (x: object) => ({ ...c, replies: [{ id: 'r', at: '2026-11-10T12:00:00Z', text: 'ok', ...x }] }) as Client;
    expect(laterState(tn, r({}), Date.parse('2026-11-10T16:00:00Z'))).toBeNull();
    expect(laterState(tn, r({ auto: 'x' }), Date.parse('2026-11-10T16:00:00Z'))?.state).toBe('due');
  });
  it('odmiana', () => {
    const t = Date.parse('2026-11-10T10:00:00Z');
    expect(waitingLabel('2026-11-10T10:00:00Z', t + 5 * 3_600_000)).toBe('czeka 5 godzin');
    expect(waitingLabel('2026-11-10T10:00:00Z', t + 3_600_000)).toBe('czeka 1 godzinę');
  });
});

describe('obiecane (184)', () => {
  it('zaległe na górze, przyszłe ukryte, zrobione tylko do końca dnia', () => {
    const p = (id: string, due: string, doneAt?: string) => ({ id, text: id, due, at: 'a', ...(doneAt ? { doneAt } : {}) });
    const tn = [{ id: 'k', clientId: 'k', promises: [p('dzis', '2026-11-10'), p('wczoraj', '2026-11-09'), p('jutro', '2026-11-11'), p('stare', '2026-11-01', '2026-11-02T10:00:00Z')] }] as TrainerNotes[];
    const c = [{ id: 'k', name: 'K' }];
    expect(promisesFor(tn, c, '2026-11-10').map((x) => [x.p.id, x.late])).toEqual([['wczoraj', true], ['dzis', false]]);
    expect(promisesFor(tn, c, '2026-11-10', 7)).toHaveLength(3);
    expect(promisesFor(tn, [], '2026-11-10')).toEqual([]);
  });
  it('opisy', () => {
    expect(lateLabel('2026-11-09', '2026-11-10')).toBe('miało być wczoraj');
    expect(taskDays('2026-11-10').map((x) => x.label)).toEqual(['Dziś', 'Jutro', 'Czwartek']);
    expect(taskTitle('Hej! podeślesz przepis? Dzięki')).toBe('Podeślesz przepis?');
  });
});
