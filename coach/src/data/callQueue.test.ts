import { describe, expect, it } from 'vitest';
import { changeLabel, enqueueCall, journal, readCalls, writeCalls, type QueuedCall } from './callQueue';
import { applyCalls } from './store';
import { createEmpty } from './seed';
import type { Client } from '../domain';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as unknown as Storage;
};
const call = (key: string, method: QueuedCall['method'], args: unknown[]): QueuedCall => ({ key, method, args, label: key, at: '2026-11-29T10:00:00Z' });

describe('kolejka wpisów podopiecznego', () => {
  it('wpis w trakcie wysyłania zostaje na urządzeniu; nowsza wersja z kolejki wygrywa', () => {
    const fly = call('meas:1', 'addMeasurement', ['c', { id: '1' }]);
    const old = call('habit:c:2026-11-29', 'saveHabitDay', ['c', '2026-11-29', ['x']]);
    const newer = call('habit:c:2026-11-29', 'saveHabitDay', ['c', '2026-11-29', ['x', 'y']]);
    const st = mem();
    writeCalls('client:1', journal([newer], [fly, old]), st);
    // zamknięcie aplikacji w trakcie wysyłania: po starcie pomiar dalej czeka
    expect(readCalls('client:1', st)).toEqual([fly, newer]);
    writeCalls('client:1', journal([], []), st);
    expect(readCalls('client:1', st)).toEqual([]);
  });
  it('ten sam klucz — nowsza wersja w miejscu starszej', () => {
    const a = call('habit:c:2026-11-29', 'saveHabitDay', ['c', '2026-11-29', ['x']]);
    const b = call('note:1', 'addClientNote', ['c', { id: '1', text: 'hej', at: '' }]);
    const a2 = call('habit:c:2026-11-29', 'saveHabitDay', ['c', '2026-11-29', ['x', 'y']]);
    const list = enqueueCall(enqueueCall(enqueueCall([], a), b), a2);
    expect(list.map((x) => x.key)).toEqual(['habit:c:2026-11-29', 'note:1']);
    expect(list[0].args[2]).toEqual(['x', 'y']);
  });

  it('zapis i odczyt z pamięci telefonu', () => {
    const st = mem();
    writeCalls('u1', [call('k', 'saveIntake', ['c', {}])], st);
    expect(readCalls('u1', st)).toHaveLength(1);
    writeCalls('u1', [], st);
    expect(readCalls('u1', st)).toHaveLength(0);
  });

  it('po przeładowaniu wpisy z kolejki zostają na ekranie (bez dublowania)', () => {
    const db = createEmpty();
    db.clients = [{ id: 'c', name: 'A', checkins: [], inbox: [{ id: 'n1', at: '', text: 'już jest' }] } as unknown as Client];
    const out = applyCalls(db, [
      call('checkin:c:2026-11-29', 'saveCheckin', ['c', { date: '2026-11-29', sleep: 4 }]),
      call('note:n1', 'addClientNote', ['c', { id: 'n1', at: '', text: 'już jest' }]),
      call('note:n2', 'addClientNote', ['c', { id: 'n2', at: '', text: 'nowa' }]),
      call('entry:c:dayLog:2026-11-29', 'saveClientEntry', ['c', 'dayLog', { date: '2026-11-29', kcal: 2000 }]),
    ]);
    const c = out.clients[0];
    expect(c.checkins).toHaveLength(1);
    expect(c.inbox?.map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(c.dayLog?.[0]).toMatchObject({ kcal: 2000 });
  });

  it('opis zmiany do listy „Niewysłane”', () => {
    expect(changeLabel({ op: 'put', col: 'sessions', item: { id: 's', workoutName: 'Góra', date: '2026-11-29' } } as never)).toBe('Trening · Góra · 2026-11-29');
    expect(changeLabel({ op: 'del', col: 'plans', id: 'p' } as never)).toBe('Plan: usunięcie');
  });
});
