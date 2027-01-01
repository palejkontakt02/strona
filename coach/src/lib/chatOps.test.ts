import { describe, expect, it } from 'vitest';
import type { Client, Plan, TrainingSession } from '../domain';
import { applyChatOp, badDayNow, diffWords, editLeft, sinceWords, talkForStart, waitingToday } from './chatOps';

const c = (x: Partial<Client>) => ({ id: 'k', name: 'Kacper', ...x }) as Client;
const T = Date.parse('2026-11-10T10:00:00Z');

describe('poprawka wiadomości (181)', () => {
  it('15 minut liczone od zapisu w bazie, nie od zegara telefonu', () => {
    const m = { at: '2026-11-10T12:00:00Z', sat: '2026-11-10T10:00:00Z', text: 'a' };
    expect(editLeft(m, T)).toBe(15);
    expect(editLeft(m, T + 3 * 60_000 + 1000)).toBe(12);
    expect(editLeft(m, T + 15 * 60_000)).toBe(0);
  });
  it('automatycznych, grupowych i samych załączników nie poprawiamy', () => {
    const at = new Date(T).toISOString();
    for (const x of [{ textAuto: true }, { auto: 'pkg' }, { group: {} }, { move: {} }]) expect(editLeft({ at, text: 'a', ...x }, T)).toBe(0);
  });
  it('poprzednia treść zostaje, powtórka z kolejki nic nie dubluje', () => {
    const op = { t: 'edit', clientId: 'k', by: 'trainer', id: 'r', text: '60 kg', at: 'B' } as const;
    const once = applyChatOp(c({ replies: [{ id: 'r', at: 'A', text: '80 kg' }] }), op);
    expect(once.replies![0]).toMatchObject({ text: '60 kg', editedAt: 'B', prev: [{ text: '80 kg', at: 'A' }] });
    expect(applyChatOp(once, op)).toEqual(once);
  });
  it('zmieniony fragment razem z jednostką', () => {
    expect(diffWords('Zacznij od 80 kg i 5 serii', 'Zacznij od 60 kg i 5 serii')).toEqual({ pre: 'Zacznij od ', was: '80 kg', now: '60 kg', post: ' i 5 serii' });
    expect(diffWords('od 80 kg, trzy', 'od 60 kg, trzy')).toEqual({ pre: 'od ', was: '80 kg', now: '60 kg', post: ', trzy' });
    expect(diffWords('tak', 'tak jutro')).toEqual({ pre: 'tak', was: '', now: ' jutro', post: '' });
  });
});

describe('tematy na trening (183)', () => {
  const add = { t: 'talk', clientId: 'k', by: 'client', op: 'add', id: '1', text: ' buty ', at: 'A' } as const;
  it('dodanie, powtórka, odhaczenie i usunięcie', () => {
    const a = applyChatOp(applyChatOp(c({}), add), add);
    expect(a.talk).toEqual([{ id: '1', text: 'buty', by: 'client', at: 'A' }]);
    const d = applyChatOp(a, { ...add, op: 'done', at: 'D' });
    expect(d.talk![0].doneAt).toBe('D');
    expect(talkForStart(d.talk, () => false)).toEqual([]);
    expect(talkForStart(d.talk, () => true)).toHaveLength(1);
    expect(applyChatOp(d, { ...add, op: 'undone' }).talk![0].doneAt).toBeUndefined();
    expect(applyChatOp(a, { ...add, op: 'del' }).talk).toEqual([]);
  });
});

describe('plan na gorszy dzień (194)', () => {
  const p = { time: '19:00', action: 'x', kind: 'own', at: new Date(2026, 10, 8, 10).toISOString() } as const;
  it('po godzinie i tylko gdy trening czeka', () => {
    expect(badDayNow(p, true, new Date(2026, 10, 10, 18, 59))).toBe(false);
    expect(badDayNow(p, true, new Date(2026, 10, 10, 19, 0))).toBe(true);
    expect(badDayNow(p, false, new Date(2026, 10, 10, 20, 0))).toBe(false);
  });
  it('umowa zapisana po tej godzinie działa od jutra', () => {
    expect(badDayNow({ ...p, at: new Date(2026, 10, 10, 20).toISOString() }, true, new Date(2026, 10, 10, 21))).toBe(false);
  });
  it('skąd są słowa', () => {
    expect(sinceWords(p.at, new Date(2026, 10, 10, 19))).toBe('z niedzieli');
    expect(sinceWords(new Date(2026, 10, 4).toISOString(), new Date(2026, 10, 10))).toBe('ze środy');
  });
  it('czekający trening: dzień z planu, bez zrobionych i odpuszczonych', () => {
    const k = { id: 'w', name: 'A', date: '2026-11-10', exercises: [{ name: 'Przysiad' }] };
    const plan = { id: 'p', clientId: 'k', active: true, weeks: [{ id: 't', name: '', workouts: [k] }] } as unknown as Plan;
    expect(waitingToday([plan], [], '2026-11-10')?.id).toBe('w');
    expect(waitingToday([plan], [], '2026-11-11')).toBeUndefined();
    expect(waitingToday([plan], [{ id: 's', date: '2026-11-09', workoutId: 'w' } as unknown as TrainingSession], '2026-11-10')).toBeUndefined();
    expect(waitingToday([plan], [{ id: 's', date: '2026-11-10' } as unknown as TrainingSession], '2026-11-10')).toBeUndefined();
  });
});
