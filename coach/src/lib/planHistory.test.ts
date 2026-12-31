import { describe, expect, it } from 'vitest';
import { applyChanges } from '../data/db';
import { scaleLoads } from './planBulk';
import { MAX_VERSIONS, isTechRow, recordVersion, restoredPlan, versionDiff, versionsOf } from './planHistory';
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
});
