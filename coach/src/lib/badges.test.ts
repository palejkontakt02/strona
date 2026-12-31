import { describe, expect, it } from 'vitest';
import type { Absence, TrainingSession } from '../domain';
import { badges, newBadges } from './badges';
import { addDays } from './dates';
import { gapRange, historyTimeline, sessionRecord } from './historyTimeline';
import { lift } from './progressFixtures';
import { records } from './strength';

const today = '2026-12-30';
// 12 tygodni, 1 trening na tydzień, przysiad od 80 kg co tydzień +2,5 kg
const sessions = Array.from({ length: 12 }, (_x, i) => lift(addDays('2026-10-12', i * 7), 'Przysiad', 80 + i * 2.5, [5]));

describe('odznaki', () => {
  it('zdobyte z datą, następne z tym, ile brakuje', () => {
    const b = badges(sessions, today);
    expect(b.earned.map((x) => x.id)).toEqual(expect.arrayContaining(['s10', 'w4', 'w8', 'w12', 'l:przysiad:100', 'l:przysiad:90']));
    expect(b.earned.find((x) => x.id === 'l:przysiad:100')).toMatchObject({ big: '100', unit: 'kg', title: 'Przysiad 100 kg', earned: '2026-12-07' });
    expect(b.next.find((x) => x.id === 's25')).toMatchObject({ left: 'masz 12', title: '25 treningów' });
    expect(b.next.find((x) => x.id === 'l:przysiad:110')).toMatchObject({ left: 'brakuje 2,5 kg' });
    expect(b.next.find((x) => x.id === 'w16')).toMatchObject({ left: 'jeszcze 4 tyg.' });
    expect(b.total).toBe(b.earned.length + b.next.length);
    expect(b.nearest?.id).toBe('l:przysiad:110');
    // od najnowszej
    expect(b.earned[0].earned! >= b.earned[b.earned.length - 1].earned!).toBe(true);
  });
  it('nowa odznaka po treningu: tylko ta, której bez niego nie było', () => {
    const hit = sessions[8]; // 100 kg
    expect(newBadges(sessions.slice(0, 9), hit.id, hit.date).map((b) => b.id)).toEqual(['l:przysiad:100']);
    expect(newBadges(sessions.slice(0, 8), sessions[7].id, sessions[7].date).map((b) => b.id)).toEqual(['w8']);
    expect(newBadges(sessions, 'brak', today)).toEqual([]);
    expect(badges([], today)).toMatchObject({ earned: [], total: 1 });
  });
});

describe('historia jako oś czasu', () => {
  const list: TrainingSession[] = [
    lift('2026-11-28', 'Przysiad', 95, [5], { workoutName: 'C' }),
    lift('2026-12-07', 'Przysiad', 97.5, [5], { workoutName: 'A', solo: true }),
    lift('2026-12-09', 'Wyciskanie', 60, [5], { workoutName: 'B' }),
    lift('2026-12-21', 'Przysiad', 100, [5], { workoutName: 'A' }),
    lift('2026-12-28', 'Przysiad', 100, [5], { workoutName: 'A', solo: true }),
  ];
  const abs: Absence[] = [{ id: 'a', from: '2026-12-10', to: '2026-12-18', reason: 'choroba', at: '2026-12-10T08:00:00Z' }];
  const solo = (s: TrainingSession) => !!s.solo;
  const recs = records(list);
  it('miesiące z licznikiem, rekordy przy treningu, przerwa z powodem', () => {
    const t = historyTimeline(list, recs, abs, 'wszystko', solo);
    expect(t.map((g) => [g.title, g.summary])).toEqual([['Grudzień 2026', '4 treningi · 2 rekordy'], ['Listopad 2026', '1 trening']]);
    const dec = t[0].items;
    expect(dec.map((i) => i.kind)).toEqual(['session', 'session', 'gap', 'session', 'session', 'gap']);
    expect(dec[1]).toMatchObject({ kind: 'session', record: 'rekord 100 kg', withTrainer: true });
    expect(dec[2]).toEqual({ kind: 'gap', from: '2026-12-10', to: '2026-12-20', days: 11, reason: 'choroba' });
    expect(dec[5]).toMatchObject({ kind: 'gap', days: 8, reason: undefined });
    expect(gapRange('2026-12-10', '2026-12-18')).toBe('10–18 gru');
    expect(gapRange('2026-11-29', '2026-12-06')).toBe('29 lis – 6 gru');
  });
  it('filtry: rekordy i z trenerem (bez wpisów o przerwach)', () => {
    const r = historyTimeline(list, recs, abs, 'rekordy', solo);
    expect(r).toHaveLength(1);
    expect(r[0].items.map((i) => (i.kind === 'session' ? i.session.date : 'gap'))).toEqual(['2026-12-21', '2026-12-07']);
    const tr = historyTimeline(list, recs, abs, 'z trenerem', solo);
    expect(tr.flatMap((g) => g.items).every((i) => i.kind === 'session' && i.withTrainer)).toBe(true);
    expect(tr.flatMap((g) => g.items)).toHaveLength(3);
    expect(sessionRecord(list[0], recs)).toBeUndefined();
    expect(historyTimeline([], [], [], 'wszystko', solo)).toEqual([]);
  });
});
