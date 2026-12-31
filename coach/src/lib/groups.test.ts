import { describe, expect, it } from 'vitest';
import type { Client, Group, GroupClass } from '../domain';
import { createSeed } from '../data/seed';
import {
  announce, annStatus, attendance, attendanceInsights, canChange, classForMember, classFromSlot, classId, counts, groupForMember, memberData, mergeSeen, mergeSignups,
  myStatus, occurrences, remindUnseen, resolveClass, roster, setMembers, setSignup, slotsLabel, withAnnSeen, withAttendance,
} from './groups';

const client = (id: string, name: string): Client => ({ id, name, status: 'aktywny', payments: [], measurements: [], tests: [], injuryLog: [], checkins: [] });
const people = [client('a', 'Anna Kowalska'), client('b', 'Bartek Nowak'), client('c', 'Celina Lis'), client('d', 'Darek Baran'), client('e', 'Ewa Zając')];
const group = (over: Partial<Group> = {}): Group => ({ id: 'g1', name: 'Poranna siła', memberIds: ['a', 'b'], slots: [{ day: 1, time: '07:00' }, { day: 3, time: '07:00' }], capacity: 3, ...over });
// 2027-01-04 to poniedziałek
const MON = '2027-01-04';
const now = new Date('2027-01-01T10:00:00Z');

describe('terminy grupy', () => {
  it('opisuje stałe terminy', () => {
    expect(slotsLabel(group().slots)).toBe('pon i śr · 7:00');
    expect(slotsLabel(group().slots, true)).toBe('pon i śr · 7:00–8:00');
    expect(slotsLabel([{ day: 6, time: '10:00' }, { day: 1, time: '07:00' }])).toBe('pon 7:00, sob 10:00');
    expect(slotsLabel([])).toBe('bez stałych terminów');
  });

  it('wylicza terminy tygodnia ze stałych terminów i podmienia je zapisanymi zajęciami', () => {
    const g = group();
    const stored: GroupClass = { ...classFromSlot(g, '2027-01-06', g.slots[1]), signups: [{ clientId: 'c', status: 'in', at: '2027-01-01T00:00:00Z' }] };
    const extra: GroupClass = { id: 'x1', name: 'Warsztat', date: '2027-01-05', time: '18:00', open: true, signups: [] };
    const occ = occurrences([g], [stored, extra], MON, '2027-01-10');
    expect(occ.map((o) => [o.cls.date, o.cls.name, o.stored])).toEqual([[MON, 'Poranna siła', false], ['2027-01-05', 'Warsztat', true], ['2027-01-06', 'Poranna siła', true]]);
    expect(occ[0].cls.id).toBe(classId('g1', MON, '07:00'));
    expect(occ[2].cls.signups).toHaveLength(1);
  });

  it('nie tworzy terminów przed startem grupy ani dla grupy w archiwum', () => {
    expect(occurrences([group({ since: '2027-01-05' })], [], MON, '2027-01-10')).toHaveLength(1);
    expect(occurrences([group({ archived: true })], [], MON, '2027-01-10')).toHaveLength(0);
  });

  it('znajduje zajęcia po odnośniku i odrzuca termin, którego grupa nie ma', () => {
    expect(resolveClass([group()], [], { groupId: 'g1', date: MON, time: '07:00' })?.stored).toBe(false);
    expect(resolveClass([group()], [], { groupId: 'g1', date: '2027-01-05', time: '07:00' })).toBeNull();
    expect(resolveClass([group()], [], { groupId: 'g1', date: MON, time: '09:00' })).toBeNull();
    expect(resolveClass([], [{ id: 'x', name: 'W', date: MON, time: '10:00', signups: [] }], { id: 'x', date: MON, time: '10:00' })?.stored).toBe(true);
  });
});

describe('zapisy z limitem miejsc', () => {
  const g = group();
  const cls = classFromSlot(g, MON, g.slots[0]);

  it('członkowie grupy mają miejsce z góry, osoba spoza grupy zajmuje wolne', () => {
    expect(roster(cls, g).in).toEqual(['a', 'b']);
    expect(counts(cls, g)).toEqual({ taken: 2, waiting: 0, free: 1, capacity: 3 });
    const c1 = setSignup(cls, g, 'c', true, now);
    expect(myStatus(c1, g, 'c')).toBe('in');
    expect(counts(c1, g).free).toBe(0);
  });

  it('ponad limit trafia do rezerwy, a po wypisaniu wchodzi pierwsza osoba z rezerwy', () => {
    let c = setSignup(cls, g, 'c', true, new Date('2027-01-01T10:00:00Z'));
    c = setSignup(c, g, 'd', true, new Date('2027-01-01T11:00:00Z'));
    c = setSignup(c, g, 'e', true, new Date('2027-01-01T12:00:00Z'));
    expect(roster(c, g)).toMatchObject({ in: ['a', 'b', 'c'], wait: ['d', 'e'] });
    expect(myStatus(c, g, 'd')).toBe('wait');
    c = setSignup(c, g, 'a', false, new Date('2027-01-02T08:00:00Z'));
    expect(roster(c, g)).toMatchObject({ in: ['b', 'c', 'd'], wait: ['e'] });
    expect(myStatus(c, g, 'a')).toBe('out');
    // członek grupy wraca bez kolejki (miejsce ma zawsze)
    c = setSignup(c, g, 'a', true, new Date('2027-01-02T09:00:00Z'));
    expect(myStatus(c, g, 'a')).toBe('in');
  });

  it('powtórzony zapis albo wypisanie niczego nie zmienia', () => {
    const c = setSignup(cls, g, 'c', true, now);
    expect(setSignup(c, g, 'c', true, now)).toBe(c);
    expect(setSignup(cls, g, 'e', false, now)).toBe(cls);
  });

  it('łączy zapisy trenera i z aplikacji: wygrywa nowszy wpis osoby', () => {
    const m = mergeSignups([{ clientId: 'c', status: 'in', at: '2027-01-01T10:00:00Z' }], [{ clientId: 'c', status: 'out', at: '2027-01-02T10:00:00Z' }, { clientId: 'd', status: 'wait', at: '2027-01-01T09:00:00Z' }]);
    expect(m).toEqual([{ clientId: 'd', status: 'wait', at: '2027-01-01T09:00:00Z' }, { clientId: 'c', status: 'out', at: '2027-01-02T10:00:00Z' }]);
  });

  it('zapis tylko przed początkiem zajęć i nie na odwołane', () => {
    expect(canChange(cls, new Date('2027-01-03T12:00:00Z'))).toBe(true);
    expect(canChange(cls, new Date('2027-01-04T06:30:00Z'))).toBe(false); // 7:30 czasu polskiego
    expect(canChange({ ...cls, cancelled: true }, now)).toBe(false);
  });

  it('osoba, która dołączyła później, nie jest na liście wcześniejszych zajęć', () => {
    const g2 = group({ joined: { b: '2027-01-05' } });
    expect(roster(cls, g2).in).toEqual(['a']);
  });
});

describe('frekwencja', () => {
  const g = group({ memberIds: ['a', 'b'], capacity: 8 });
  const mk = (date: string, a: boolean, b: boolean): GroupClass => ({ ...classFromSlot(g, date, g.slots[0]), attendance: { a, b }, attendanceAt: `${date}T20:00:00Z` });
  const days = ['2026-11-30', '2026-12-02', '2026-12-07', '2026-12-09', '2026-12-14', '2026-12-16', '2026-12-21', '2026-12-23'];

  it('zapisuje listę obecności tylko dla osób z listy', () => {
    const c = withAttendance(classFromSlot(g, MON, g.slots[0]), g, ['a', 'zzz'], now);
    expect(c.attendance).toEqual({ a: true, b: false });
  });

  it('liczy obecności, odrobienie w innej grupie i średnią', () => {
    const classes = days.map((d, i) => mk(d, true, i < 4));
    // b odrabia w innej grupie w tygodniu 14–20 grudnia (raz)
    classes.push({ id: 'o1', groupId: 'g2', name: 'Inna', date: '2026-12-17', time: '18:00', signups: [], attendance: { b: true }, attendanceAt: 'x' });
    const att = attendance(g, classes, '2026-12-27');
    expect(att.classes).toHaveLength(8);
    expect(att.rows[0]).toMatchObject({ was: 8, of: 8 });
    expect(att.rows[1].cells).toEqual(['yes', 'yes', 'yes', 'yes', 'makeup', 'no', 'no', 'no']);
    // obecność w grupie, w której b i tak jest w stałym składzie, nie jest odrobieniem
    const own = attendance(g, classes, '2026-12-27', 8, [g, group({ id: 'g2', memberIds: ['b'] })]);
    expect(own.rows[1].cells[4]).toBe('no');
    expect(att.rows[1]).toMatchObject({ was: 5, of: 8 });
    expect(att.avg).toBe(81);
  });

  it('wskazuje serię nieobecności i stale omijany dzień', () => {
    const streak = attendance(g, days.map((d, i) => mk(d, true, i < 4)), '2026-12-27');
    const ins = attendanceInsights(streak, people);
    expect(ins).toHaveLength(1);
    expect(ins[0]).toMatchObject({ clientId: 'b', kind: 'streak', title: '4 z rzędu' });
    expect(ins[0].text).toContain('Ostatni raz był 9 grudnia');
    // a przychodzi tylko w poniedziałki
    const pattern = attendance(g, days.map((d, i) => mk(d, i % 2 === 0, true)), '2026-12-27');
    const p = attendanceInsights(pattern, people);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ clientId: 'a', kind: 'pattern' });
    expect(p[0].text).toBe('Od 4 tygodni przychodzi tylko w poniedziałki. Może środa jej nie pasuje.');
  });

  it('bez list obecności nie ma średniej', () => {
    expect(attendance(g, [], '2026-12-27').avg).toBeNull();
  });
});

describe('ogłoszenia', () => {
  const g = group({ memberIds: ['a', 'b', 'c'] });

  it('wysyła do całej grupy: wpis w grupie i wiadomość w rozmowie każdej osoby', () => {
    const r = announce(g, people, '  Jutro nie ma zajęć. ', now, 'ann1')!;
    expect(r.group.announcements).toEqual([{ id: 'ann1', at: now.toISOString(), text: 'Jutro nie ma zajęć.', to: ['a', 'b', 'c'] }]);
    expect(r.clients.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(r.clients[0].replies?.[0]).toMatchObject({ id: 'ann1-a', text: 'Jutro nie ma zajęć.', group: { id: 'g1', name: 'Poranna siła', ann: 'ann1' } });
    expect(announce(g, people, '   ', now)).toBeNull();
    expect(announce(group({ memberIds: [] }), people, 'x', now)).toBeNull();
  });

  it('pokazuje, kto przeczytał i kto odpisał; przypomnienie idzie tylko do tych, którzy nie otworzyli', () => {
    let gr = announce(g, people, 'Jutro nie ma zajęć.', now, 'ann1')!.group;
    gr = withAnnSeen(gr, 'ann1', 'a', new Date('2027-01-01T11:00:00Z'));
    gr = withAnnSeen(gr, 'ann1', 'b', new Date('2027-01-01T11:30:00Z'), 'Ok, będę');
    // osoba spoza odbiorców niczego nie oznaczy
    gr = withAnnSeen(gr, 'ann1', 'e', now, 'x');
    const st = annStatus(gr.announcements![0], people);
    expect(st).toMatchObject({ seen: 2, replies: 1, total: 3 });
    expect(st.rows.map((r) => [r.name, r.state])).toEqual([['Anna Kowalska', 'seen'], ['Bartek Nowak', 'replied'], ['Celina Lis', 'unseen']]);
    expect(gr.announcements![0].seen).not.toHaveProperty('e');
    // ponowne otwarcie nie kasuje odpowiedzi ani pierwszej godziny otwarcia
    gr = withAnnSeen(gr, 'ann1', 'b', new Date('2027-01-02T08:00:00Z'));
    expect(gr.announcements![0].seen!.b).toEqual({ at: '2027-01-01T11:30:00.000Z', reply: 'Ok, będę', replyAt: '2027-01-01T11:30:00.000Z' });
    const rem = remindUnseen(gr, 'ann1', people, new Date('2027-01-02T09:00:00Z'))!;
    expect(rem.clients.map((c) => c.id)).toEqual(['c']);
    expect(rem.clients[0].replies?.[0].text).toBe('Przypomnienie: Jutro nie ma zajęć.');
    expect(rem.group.announcements![0].remindedAt).toBeTruthy();
  });

  it('dokłada znaczniki przeczytania zapisane przez podopiecznych w bazie', () => {
    const gr = announce(g, people, 'Info', now, 'ann1')!.group;
    const m = mergeSeen(gr, { ann1: { c: { at: 'x', reply: 'ok' } } });
    expect(m.announcements![0].seen).toEqual({ c: { at: 'x', reply: 'ok' } });
    expect(mergeSeen(gr, null)).toBe(gr);
  });
});

describe('wersja dla podopiecznego', () => {
  const g = group({
    memberIds: ['a', 'b'],
    joined: { a: '2026-10-01', b: '2026-11-01' },
    plan: {
      name: 'Siła',
      workouts: [{ id: 'w', name: 'A', exercises: [{ id: 'e1', name: 'Przysiad', sets: '4', reps: '5', loads: { a: '60', b: '100' } }] }],
      exceptions: [{ id: 'x', clientId: 'b', exId: 'e1', note: 'kolano', at: 'x' }],
    },
    announcements: [{ id: 'n1', at: 'x', text: 'Info', to: ['a', 'b'], seen: { b: { at: 'y', reply: 'prywatne' } } }, { id: 'n2', at: 'x', text: 'Tylko b', to: ['b'] }],
    blocks: [{ id: 'k', kind: 'emom', title: 'EMOM', minutes: 10, needs: [{ name: 'Kettlebell', qty: 1, per: 'person' }] }],
  });

  it('członek widzi imiona bez nazwisk, swój ciężar, swoje wyjątki i ogłoszenia do siebie', () => {
    const v = groupForMember(g, 'a', people)!;
    expect(v.memberIds).toEqual(['a']);
    expect(v.view).toEqual({ member: true, names: ['Anna', 'Bartek'], count: 2 });
    expect(v.joined).toEqual({ a: '2026-10-01' });
    expect(v.plan!.workouts[0].exercises[0].loads).toEqual({ a: '60' });
    expect(v.plan!.exceptions).toEqual([]);
    expect(v.announcements).toEqual([{ id: 'n1', at: 'x', text: 'Info', to: ['a'] }]);
    const txt = JSON.stringify(v);
    for (const secret of ['Kowalska', 'Nowak', 'kolano', 'prywatne', '"100"', 'Tylko b', 'needs']) expect(txt).not.toContain(secret);
  });

  it('osoba spoza grupy widzi tylko grupę z otwartymi zapisami: grafik i liczbę osób', () => {
    expect(groupForMember(g, 'c', people)).toBeNull();
    const v = groupForMember({ ...g, open: true }, 'c', people)!;
    expect(v).toEqual({ id: 'g1', name: 'Poranna siła', memberIds: [], slots: g.slots, capacity: 3, open: true, view: { member: false, names: [], count: 2 } });
    expect(groupForMember({ ...g, open: true, archived: true }, 'c', people)).toBeNull();
  });

  it('zajęcia: liczby miejsc, własny zapis i obecność; imiona tylko gdy sam jest na liście', () => {
    let cls = classFromSlot(g, MON, g.slots[0]);
    cls = setSignup(cls, g, 'c', true, now);
    cls = { ...cls, attendance: { a: true, b: false, c: true }, attendanceAt: 'z' };
    const mine = classForMember(cls, g, 'a', people)!;
    expect(mine.signups).toEqual([]);
    expect(mine.attendance).toEqual({ a: true });
    expect(mine.view).toEqual({ taken: 3, waiting: 0, names: ['Anna', 'Bartek', 'Celina'] });
    expect(counts(mine, groupForMember(g, 'a', people)!)).toMatchObject({ taken: 3, free: 0 });
    // spoza grupy, bez zapisu i bez otwartych zapisów: nie widzi
    expect(classForMember(cls, g, 'd', people)).toBeNull();
    const open = classForMember(cls, { ...g, open: true }, 'd', people)!;
    expect(open.view).toEqual({ taken: 3, waiting: 0 });
    expect(open.signups).toEqual([]);
    expect(open.attendance).toBeUndefined();
    expect(myStatus(classForMember(cls, g, 'c', people)!, undefined, 'c')).toBe('in');
  });

  it('termin stałej grupy bez rekordu: zajęte miejsca to skład grupy', () => {
    const v = groupForMember({ ...g, open: true }, 'c', people)!;
    const occ = occurrences([v], [], MON, MON)[0];
    expect(counts(occ.cls, v)).toEqual({ taken: 2, waiting: 0, free: 1, capacity: 3 });
    expect(myStatus(occ.cls, v, 'c')).toBe('none');
    const own = groupForMember(g, 'a', people)!;
    expect(myStatus(occurrences([own], [], MON, MON)[0].cls, own, 'a')).toBe('in');
  });

  it('dane demo: podopieczny dostaje tylko swoje grupy i otwarte grafiki, bez cudzych danych', () => {
    const db = createSeed('2026-12-31');
    const kacper = db.clients.find((c) => c.name === 'Kacper Nowak')!;
    const m = memberData(db, kacper.id);
    expect(m.groups.map((x) => [x.name, x.view!.member])).toEqual([['Poranna siła', true], ['Obwód od zera', false], ['Sobotni obwód', true], ['Mobilność', false]]);
    const txt = JSON.stringify(m);
    for (const c of db.clients) if (c.id !== kacper.id) expect(txt).not.toContain(c.id);
    expect(txt).not.toContain('odcinek lędźwiowy');
    expect(txt).not.toContain('Wójcik');
    // drugi raz to samo (dane już okrojone przechodzą bez zmian)
    expect(memberData({ groups: m.groups, group_classes: m.classes, clients: [] }, kacper.id)).toEqual(m);
  });
});

describe('skład', () => {
  it('nowa osoba dostaje datę dołączenia, usunięta traci ciężary i wyjątki w planie', () => {
    const g = group({
      memberIds: ['a', 'b'],
      plan: { name: 'P', workouts: [{ id: 'w', name: 'A', exercises: [{ id: 'e1', name: 'Przysiad', sets: '4', reps: '5', loads: { a: '60', b: '100' } }] }], exceptions: [{ id: 'x', clientId: 'b', exId: 'e1', at: 'x' }] },
    });
    const n = setMembers(g, ['a', 'c', 'c'], '2027-01-04');
    expect(n.memberIds).toEqual(['a', 'c']);
    expect(n.joined).toEqual({ c: '2027-01-04' });
    expect(n.plan!.workouts[0].exercises[0].loads).toEqual({ a: '60' });
    expect(n.plan!.exceptions).toEqual([]);
  });
});
