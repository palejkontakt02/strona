import { describe, expect, it } from 'vitest';
import type { Group, GroupClass, GroupPlan } from '../domain';
import { toggleClock } from './classTimer';
import {
  active, addEx, addGuest, allDone, applyTicks, attended, autoLog, balance, bestBefore, buildSummary, confirmLoads, effective, finish, initLive, isDone, joinLate, leave, loadHint, makeTeams, memberViews, mineNow, newResult, nextStep,
  planWithLoads, publicView, rank, type LiveState, screenStations, sessionId, sessionsFromLive, setDone, setMark, setResult, setVariant, startLive, stationsAt, summaryMessage, tickKey, cleanCode, newScreenCode,
} from './groupLive';

const plan: GroupPlan = {
  name: 'Siła',
  weeks: 8,
  startDate: '2026-11-23',
  workouts: [
    {
      id: 'a',
      name: 'A',
      exercises: [
        { id: 'sq', name: 'Przysiad ze sztangą', sets: '3', reps: '5', rest: '2:00', loads: { k: '100', m: '60', p: '120' } },
        { id: 'dl', name: 'Martwy ciąg', sets: '3', reps: '5', loads: { k: '130', m: '80', p: '0' } },
        { id: 'pl', name: 'Deska', sets: '3', reps: '40', timed: true, noLoad: true },
      ],
    },
  ],
  exceptions: [{ id: 'x1', clientId: 'p', exId: 'dl', swapName: 'Hip thrust', swapLoad: '90', note: 'plecy', at: '2026-12-01T09:00:00Z' }],
};
const group = { id: 'g', name: 'Poranna', memberIds: ['k', 'm', 'p'], slots: [{ day: 3, time: '07:00', duration: 60 }], capacity: 8, plan } as unknown as Group;
const cls = { id: 'g:2026-12-30:07:00', groupId: 'g', name: 'Poranna', date: '2026-12-30', time: '07:00', duration: 60, signups: [] } as unknown as GroupClass;
const clients = [
  { id: 'k', name: 'Kacper Nowak' },
  { id: 'm', name: 'Marta Krawczyk' },
  { id: 'p', name: 'Paweł Wójcik' },
];
const T = Date.parse('2026-12-30T07:00:00');
const live = () => startLive(initLive(cls, group, clients, 'a'), T);

describe('zajęcia na żywo: start i lista', () => {
  it('bierze listę z grupy, a ćwiczenia, ciężary i wyjątki z planu', () => {
    const s = initLive(cls, group, clients, 'a');
    expect(s.people.map((p) => [p.id, p.mark])).toEqual([['k', 'in'], ['m', 'in'], ['p', 'in']]);
    expect(s.ex.map((e) => [e.id, e.sets])).toEqual([['sq', 3], ['dl', 3], ['pl', 3]]);
    expect(effective(s, 'k', 'sq').load).toBe('100');
    expect(effective(s, 'p', 'dl').name).toBe('Hip thrust');
    expect(effective(s, 'p', 'dl').load).toBe('90');
    expect(s.self).toBe(false);
  });

  it('spóźniony i nieobecny nie są na sali; spóźniony dołącza od wybranej rundy', () => {
    let s = setMark(setMark(initLive(cls, group, clients, 'a'), 'm', 'late'), 'p', 'out');
    s = startLive(s, T);
    expect(active(s).map((p) => p.id)).toEqual(['k']);
    s = allDone(s, 'sq', 1, T + 1000);
    expect(isDone(s, 'k', 'sq', 1)).toBe(true);
    expect(isDone(s, 'm', 'sq', 1)).toBe(false);
    s = joinLate(s, 'm', { fromRound: 2 }, T + 60_000);
    expect(active(s).map((p) => p.id)).toEqual(['k', 'm']);
    // wcześniejsza runda nie liczy się jako pominięta i nie da się jej odhaczyć hurtem
    s = allDone(s, 'sq', 1, T + 61_000);
    expect(isDone(s, 'm', 'sq', 1)).toBe(false);
    s = allDone(s, 'sq', 2, T + 62_000);
    expect(isDone(s, 'm', 'sq', 2)).toBe(true);
    expect(attended(s).map((p) => p.id)).toEqual(['k', 'm']);
  });

  it('wersja dla jednej osoby zapisuje to, co faktycznie robiła; reszta bez zmian', () => {
    let s = live();
    s = setVariant(s, 'm', 'sq', { kind: 'easier', name: 'Przysiad do skrzyni', load: '40' }, T);
    s = setVariant(s, 'p', 'sq', { kind: 'swap', name: 'Wykrok w tył', load: '', why: 'kolano' }, T);
    expect(effective(s, 'm', 'sq')).toMatchObject({ name: 'Przysiad do skrzyni', load: '40', variant: 'easier' });
    expect(effective(s, 'p', 'sq')).toMatchObject({ name: 'Wykrok w tył', load: '', variant: 'swap' });
    expect(effective(s, 'k', 'sq')).toMatchObject({ name: 'Przysiad ze sztangą', load: '100' });
    expect(s.pain.p?.note).toBe('kolano');
    s = allDone(s, 'sq', 1, T);
    const ss = sessionsFromLive({ ...s, endedAt: T + 600_000 }, T + 600_000);
    expect(ss.map((x) => x.id)).toEqual(['k', 'm', 'p'].map((id) => sessionId(cls.id, id)));
    expect(ss.every((x) => x.charge === 'brak')).toBe(true);
    expect(ss.every((x) => x.withIds === undefined)).toBe(true);
    expect(ss[1].exercises[0]).toMatchObject({ name: 'Przysiad do skrzyni', setsLog: [{ load: 40, reps: 5, done: true }] });
    expect(ss[2].exercises[0].name).toBe('Wykrok w tył');
    expect(ss[2].exercises[0].setsLog?.[0].load).toBeUndefined();
  });

  it('wersja „tylko ta runda” wraca do planu w następnej', () => {
    const s = setVariant(live(), 'k', 'sq', { kind: 'harder', name: 'Przysiad przedni', load: '80', round: 1 }, T);
    expect(effective(s, 'k', 'sq', 1).name).toBe('Przysiad przedni');
    expect(effective(s, 'k', 'sq', 2).name).toBe('Przysiad ze sztangą');
  });

  it('„Dalej” włącza wspólną przerwę i przechodzi do następnej serii, potem ćwiczenia', () => {
    let s = live();
    s = nextStep(s, T);
    expect([s.exIdx, s.setNo]).toEqual([0, 2]);
    expect(s.rest && Math.round((s.rest.end - T) / 1000)).toBe(120);
    s = nextStep(nextStep(s, T), T);
    expect([s.exIdx, s.setNo]).toEqual([1, 1]);
  });

  it('zatwierdzone ciężary wracają do planu grupy, bez ruszania nieobecnych i wyjątków', () => {
    let s = setMark(initLive(cls, group, clients, 'a'), 'p', 'out');
    s = confirmLoads(startLive(s, T), 'sq', { k: '102.5', m: '60' });
    const next = planWithLoads(plan, s);
    const sq = next.workouts[0].exercises[0];
    expect(sq.loads).toMatchObject({ k: '102.5', m: '60', p: '120' });
    expect(next.workouts[0].exercises[1].loads).toEqual(plan.workouts[0].exercises[1].loads);
    expect(next.exceptions).toEqual(plan.exceptions);
  });
});

describe('podpowiedź ciężaru', () => {
  const full = [{ load: 100, reps: 5 }, { load: 100, reps: 5 }];
  it('pełne serie: krok w górę', () => expect(loadHint({ planLoad: '100', last: full, reps: '5' })).toMatchObject({ load: '102.5', delta: 2.5, why: 'pełne serie' }));
  it('niepełne serie: bez zmian', () => expect(loadHint({ planLoad: '100', last: [{ load: 100, reps: 5 }, { load: 100, reps: 3 }], reps: '5' })).toMatchObject({ load: '100', delta: 0 }));
  it('po dłuższej przerwie: lżej', () => {
    const h = loadHint({ planLoad: '100', last: full, reps: '5', breakDays: 30 });
    expect(h.why).toBe('po przerwie');
    expect(Number(h.load)).toBeLessThan(100);
  });
  it('uwaga zdrowotna przy tym ćwiczeniu: nie podnosi', () => expect(loadHint({ planLoad: '100', last: full, reps: '5', flagged: true }).delta).toBe(0));
  it('pierwszy raz: ciężar z planu', () => expect(loadHint({ planLoad: '60', last: [], reps: '5' })).toMatchObject({ load: '60', last: 'pierwszy raz' }));
});

describe('stacje, rotacja i zapis rund', () => {
  it('rozstawia osoby po kolei i przesuwa je przy każdej zmianie', () => {
    const s = live();
    expect(stationsAt(s, 0).map((x) => x.people.map((p) => p.name))).toEqual([['Kacper'], ['Marta'], ['Paweł']]);
    expect(stationsAt(s, 1).map((x) => x.people.map((p) => p.name))).toEqual([['Paweł'], ['Kacper'], ['Marta']]);
  });

  it('po zakończonej pracy zapisuje serię każdemu na jego stacji, raz', () => {
    let s: LiveState = { ...live(), tab: 'stations' };
    s = { ...s, clock: toggleClock(s.timer, s.clock, T) };
    // nic do zapisania: ten sam obiekt (bez zbędnych zapisów i wysyłek co pół sekundy)
    expect(autoLog(s, T + 10_000)).toBe(s);
    s = autoLog(s, T + 10_000);
    expect(isDone(s, 'k', 'sq', 1)).toBe(false);
    s = autoLog(autoLog(s, T + 45_000), T + 46_000);
    expect(s.cells.k.sq.log).toHaveLength(1);
    expect(s.cells.k.sq.log[0]).toMatchObject({ r: 1, load: '100', by: 'auto' });
    expect(s.cells.p.pl.log).toHaveLength(1);
    expect(s.cells.m.dl.log[0].load).toBe('80');
  });

  it('kto wyszedł, ma zapisane tylko to, co zrobił', () => {
    let s = allDone(live(), 'sq', 1, T);
    s = leave(s, 'm', 'ból', T + 300_000);
    s = allDone(s, 'sq', 2, T + 400_000);
    expect(s.cells.m.sq.log).toHaveLength(1);
    expect(active(s).map((p) => p.id)).toEqual(['k', 'p']);
    expect(attended(s)).toHaveLength(3);
    expect(s.pain.m).toBeTruthy();
  });

  it('gość ćwiczy z grupą, ale nie dostaje treningu w bazie', () => {
    let s = addGuest(live(), { name: 'Ola', health: 'kolano', consent: true }, 'guest-1', T + 1000);
    expect(addGuest(s, { name: 'Bez zgody', consent: false }, 'guest-2', T)).toBe(s);
    s = allDone(s, 'sq', 1, T + 2000);
    expect(isDone(s, 'guest-1', 'sq', 1)).toBe(true);
    expect(sessionsFromLive(s, T + 9000).some((x) => x.clientId === 'guest-1')).toBe(false);
    const sum = buildSummary({ ...s, phase: 'done', endedAt: T + 600_000 }, [], [], T + 600_000);
    expect(sum.people.find((p) => p.id === 'guest-1')?.guest?.lines.length).toBe(1);
    expect(sum.todo.some((t) => t.startsWith('Ola (gość)'))).toBe(true);
  });
});

describe('grupa bez planu', () => {
  it('ćwiczenia dopisane po starcie stają się stacjami, a osoby rozstawiają się po nich', () => {
    let s = startLive(initLive(cls, { ...group, plan: undefined } as Group, clients), T);
    expect(s.ex).toHaveLength(0);
    s = addEx(addEx(addEx(s, { name: 'Przysiad goblet', sets: 3, reps: '12' }, 'e1'), { name: 'Wiosłowanie', sets: 3, reps: '10' }, 'e2'), { name: ' ', sets: 1, reps: '1' }, 'e3');
    expect(s.stations).toEqual(['e1', 'e2']);
    expect(stationsAt(s, 0).map((x) => x.people.map((p) => p.name))).toEqual([['Kacper', 'Paweł'], ['Marta']]);
    s = allDone(s, 'e1', 1, T);
    expect(sessionsFromLive(s, T + 60_000).map((x) => x.exercises.map((e) => e.name))).toEqual([['Przysiad goblet'], ['Przysiad goblet'], ['Przysiad goblet']]);
  });
});

describe('pary i drużyny', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const scores = { a: 0.9, b: 0.8, c: 0.5, d: 0.3, e: 0.2 };
  it('pary: każdy jest dokładnie raz, nieparzysta osoba dochodzi do trójki', () => {
    const g = makeTeams(ids, scores, 'pairs', 2, 'level');
    expect(g.flat().sort()).toEqual(ids);
    expect(g.map((x) => x.length).sort()).toEqual([2, 3]);
  });
  it('drużyny według poziomu są wyrównane', () => {
    const g = makeTeams(ids, scores, 'teams', 2, 'level');
    expect(g.flat().sort()).toEqual(ids);
    const [x, y] = balance(g, scores);
    expect(x + y).toBe(100);
    expect(Math.abs(x - y)).toBeLessThanOrEqual(20);
  });
  it('losowo: ten sam skład osób, inny podział przy innym losie', () => {
    const g = makeTeams(ids, scores, 'teams', 3, 'random', () => 0.3);
    expect(g).toHaveLength(3);
    expect(g.flat().sort()).toEqual(ids);
  });
});

describe('wyniki grupy', () => {
  it('na czas: szybszy wyżej, dotknięcie drugi raz cofa', () => {
    let s = newResult(live(), 'time', 'Test 500 m', 'r1');
    s = { ...s, results: s.results.map((r) => ({ ...r, startedAt: T })) };
    s = finish(finish(s, 'r1', 'm', T + 95_000), 'r1', 'k', T + 101_000);
    expect(rank(s.results[0], s.people).map((r) => [r.place, r.name, r.text])).toEqual([[1, 'Marta', '1:35'], [2, 'Kacper', '1:41']]);
    s = finish(s, 'r1', 'm', T + 120_000);
    expect(rank(s.results[0], s.people).map((r) => r.name)).toEqual(['Kacper']);
  });
  it('AMRAP: rundy ważniejsze niż dodatkowe powtórzenia; rekord względem wcześniejszych zajęć', () => {
    let s = newResult(live(), 'amrap', 'AMRAP 8 min', 'r2');
    s = setResult(setResult(s, 'r2', 'k', { rounds: 5, reps: 12 }), 'r2', 'm', { rounds: 6, reps: 1 });
    expect(rank(s.results[0], s.people).map((r) => r.name)).toEqual(['Marta', 'Kacper']);
    const before = [{ id: 'old', summary: { results: [{ kind: 'amrap', title: 'amrap 8 MIN', rows: [{ id: 'k', name: 'Kacper', text: '5 + 2', place: 1, rounds: 5, reps: 2 }] }] } }] as unknown as GroupClass[];
    expect(Object.keys(bestBefore(before, cls.id, 'amrap', 'AMRAP 8 min'))).toEqual(['k']);
    const sum = buildSummary({ ...s, phase: 'done', endedAt: T + 600_000 }, [], before, T + 600_000);
    expect(sum.records.map((r) => r.name)).toEqual(['Kacper']);
    const msg = summaryMessage(sum, { records: true, next: true, table: false }, { date: '2027-01-04', time: '07:00' });
    expect(msg.present).toContain('rekord');
    expect(msg.present).toContain('w poniedziałek 4 stycznia o 7:00');
    expect(msg.present).not.toContain('—');
    expect(msg.absent).toContain('Następne zajęcia');
  });
});

describe('ekran sali i telefony: co wychodzi poza urządzenie trenera', () => {
  it('widok publiczny ma tylko imiona, stacje i stoper', () => {
    let s = setVariant(live(), 'p', 'sq', { kind: 'swap', name: 'Wykrok w tył', load: '', why: 'kolano' }, T);
    s = { ...s, tab: 'stations' as const, screen: { code: '123456', timer: true, stations: true, table: false } };
    const json = JSON.stringify(publicView(s, T));
    for (const secret of ['Nowak', 'Krawczyk', 'Wójcik', 'kg', '100', 'kolano', 'plecy', 'Wykrok', 'Hip thrust', '123456']) expect(json).not.toContain(secret);
    expect(screenStations(publicView(s, T), 1).map((x) => x.names)).toEqual([['Paweł'], ['Kacper'], ['Marta']]);
  });

  it('uczestnik dostaje tylko swój wiersz; odhaczyć może dopiero po włączeniu przez trenera i tylko bieżącą serię', () => {
    let s: LiveState = { ...live(), tab: 'stations' };
    let mv = memberViews(s, T);
    expect(Object.keys(mv).sort()).toEqual(['k', 'm', 'p']);
    expect(JSON.stringify(mv.k)).not.toContain('Marta');
    expect(mv.k.open).toEqual([]);
    s = { ...s, self: true };
    mv = memberViews(s, T);
    expect(mv.k.open).toEqual([tickKey('sq', 1)]);
    expect(mv.p.ex[1]).toMatchObject({ name: 'Hip thrust', dose: '90 kg × 5' });
    const mine = mineNow(publicView(s, T), mv.k, 0);
    expect(mine).toMatchObject({ station: 1, canTick: true, done: false });
    expect(mine.ex?.name).toBe('Przysiad ze sztangą');
    // odhaczenie z telefonu trafia do zapisu trenera; obcy klucz i wyłączona opcja są ignorowane
    const ticks = { k: { done: { [tickKey('sq', 1)]: new Date(T).toISOString(), [tickKey('nie-ma', 1)]: 'x', [tickKey('dl', 999)]: 'x' } }, x: { done: { [tickKey('sq', 1)]: 'x' } } };
    const after = applyTicks(s, ticks);
    expect(after.cells.k.sq.log.map((l) => [l.r, l.by])).toEqual([[1, 'self']]);
    expect(after.cells.k.dl.log).toHaveLength(0);
    expect(Object.keys(after.cells)).not.toContain('x');
    expect(applyTicks({ ...s, self: false }, ticks)).toEqual({ ...s, self: false });
    // trener cofa serię: to samo odhaczenie z telefonu już jej nie przywraca
    const undone = setDone(after, 'k', 'sq', 1, false, T);
    expect(undone.cells.k.sq.log).toHaveLength(0);
    expect(applyTicks(undone, ticks).cells.k.sq.log).toHaveLength(0);
  });

  it('kod ekranu: 6 cyfr', () => {
    expect(newScreenCode(() => 0)).toBe('100000');
    expect(newScreenCode(() => 0.999999)).toMatch(/^\d{6}$/);
    expect(cleanCode(' 12 34-56 78')).toBe('123456');
  });
});
