import { describe, expect, it } from 'vitest';
import { applyChanges } from '../data/db';
import { scaleLoads } from './planBulk';
import { MAX_VERSIONS, isCurrentVersion, isTechRow, recordVersion, restoredPlan, undonePlan, versionDiff, versionsOf } from './planHistory';
import { fxDb, fxPlan } from './r10fixtures';

describe('historia zmian planu', () => {
  it('pierwsza zmiana zapisuje też wersję sprzed zmiany', () => {
    const db = fxDb();
    const before = fxPlan();
    const after = scaleLoads(before, { weeks: [3], days: null, units: null }, -10).plan;
    const next = applyChanges(db, recordVersion(db, before, after, 'Ciężary w tygodniu 4 zmniejszone o 10%', '2027-01-10T10:00:00.000Z'));
    const v = versionsOf(next, 'p1');
    expect(v.map((x) => x.label)).toEqual(['Ciężary w tygodniu 4 zmniejszone o 10%', 'Wcześniejsza wersja planu']);
    expect(next.trainer_notes[0].clientId.startsWith('__')).toBe(true);
    expect(isTechRow(next.trainer_notes[0])).toBe(true);
  });
  it('zmiana bez różnic nie tworzy wersji; najwyżej 10 wersji', () => {
    let db = fxDb();
    const p = fxPlan();
    expect(recordVersion(db, p, { ...p, updatedAt: 'x' }, 'nic')).toEqual([]);
    let cur = p;
    for (let i = 0; i < 14; i++) {
      const nx = scaleLoads(cur, { weeks: [0], days: null, units: null }, 5).plan;
      db = applyChanges(db, recordVersion(db, cur, nx, `zmiana ${i}`, `2027-01-${String(10 + i).padStart(2, '0')}T10:00:00.000Z`));
      cur = nx;
    }
    const v = versionsOf(db, 'p1');
    expect(v).toHaveLength(MAX_VERSIONS);
    expect(v[0].label).toBe('zmiana 13');
  });
  it('podgląd i przywrócenie: wraca treść, plan zostaje aktywny', () => {
    const db0 = fxDb();
    const before = fxPlan();
    const after = scaleLoads(before, { weeks: [3], days: null, units: ['A – Siła dół'] }, -10).plan;
    const db = applyChanges(db0, recordVersion(db0, before, after, 'zmiana', '2027-01-10T10:00:00.000Z'));
    const old = versionsOf(db, 'p1')[1];
    const d = versionDiff(after, old);
    expect(d.rows).toHaveLength(1);
    expect(d.rows[0]).toMatchObject({ where: 'Tydz. 4 · A – Siła dół', name: 'Wyciskanie na suwnicy', note: '+15 kg' });
    const back = restoredPlan({ ...after, active: true, gsheet: { id: 'g' } }, old);
    expect(back.weeks[3].workouts[0].exercises[0].groups[0].load).toBe('145');
    expect(back.active).toBe(true);
    expect(back.gsheet?.id).toBe('g');
  });
  it('treningi poza planem nie mają historii', () => {
    const db = fxDb();
    expect(recordVersion(db, null, { ...fxPlan(), extra: true }, 'x')).toEqual([]);
  });
  it('zmiana zrobiona poza historią nie przepada przy następnym wpisie', () => {
    let db = fxDb();
    const p = fxPlan();
    const a = scaleLoads(p, { weeks: [0], days: null, units: null }, 10).plan;
    db = applyChanges(db, recordVersion(db, p, a, 'pierwsza', '2027-01-10T10:00:00.000Z'));
    const other = scaleLoads(a, { weeks: [1], days: null, units: null }, 10).plan; // np. arkusz: bez wpisu w historii
    expect(isCurrentVersion(other, versionsOf(db, 'p1')[0])).toBe(false);
    const b = scaleLoads(other, { weeks: [2], days: null, units: null }, 10).plan;
    db = applyChanges(db, recordVersion(db, other, b, 'druga', '2027-01-11T10:00:00.000Z'));
    const v = versionsOf(db, 'p1');
    expect(v.map((x) => x.label)).toEqual(['druga', 'Stan planu przed kolejną zmianą', 'pierwsza', 'Wcześniejsza wersja planu']);
    expect(v[1].plan.weeks[1]).toEqual(other.weeks[1]);
  });
  it('odpuszczenie i przeniesienie przez podopiecznego to nie nowa wersja, a przywrócenie ich nie kasuje', () => {
    let db = fxDb();
    const p = fxPlan();
    const a = scaleLoads(p, { weeks: [3], days: null, units: null }, 10).plan;
    db = applyChanges(db, recordVersion(db, p, a, 'pierwsza', '2027-01-10T10:00:00.000Z'));
    const now = structuredClone(a);
    now.weeks[0].workouts[0].skipped = { at: '2027-01-12T08:00:00.000Z', by: 'client' };
    now.weeks[0].workouts[1].moved = { at: '2027-01-12T08:00:00.000Z', by: 'client', from: '2027-01-06' };
    now.weeks[0].workouts[1].date = '2027-01-07';
    expect(isCurrentVersion(now, versionsOf(db, 'p1')[0])).toBe(true);
    const back = restoredPlan(now, versionsOf(db, 'p1')[1]);
    expect(back.weeks[0].workouts[0].skipped?.by).toBe('client');
    expect(back.weeks[3]).toMatchObject(p.weeks[3]);
  });
  it('inna kolejność pól (plan z bazy) to ten sam plan', () => {
    const p = fxPlan();
    const flip = (v: unknown): unknown => (Array.isArray(v) ? v.map(flip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, flip(x)])) : v);
    expect(recordVersion(fxDb(), p, flip(p) as typeof p, 'nic')).toEqual([]);
  });
  it('„Cofnij” zostawia to, co podopieczny zmienił w międzyczasie', () => {
    const p = fxPlan();
    const a = scaleLoads(p, { weeks: [0], days: null, units: null }, 10).plan;
    const now = structuredClone(a);
    now.weeks[0].workouts[0].skipped = { at: '2027-01-12T08:00:00.000Z', by: 'client' };
    const back = undonePlan(p, a, now);
    expect(back.weeks[0].workouts[0].skipped?.by).toBe('client');
    expect(back.weeks[0].workouts[0].exercises).toEqual(p.weeks[0].workouts[0].exercises);
  });
});
