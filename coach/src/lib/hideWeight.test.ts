import { describe, expect, it } from 'vitest';
import type { Client } from '../domain';
import type { Db } from '../data/db';
import { hideWeightDb, noWeightSummary, stripWeight } from './hideWeight';

const c = {
  id: 'c', checkins: [],
  measurements: [{ id: '1', date: '2026-04-01', weight: 71.3, waist: 80 }, { id: '2', date: '2026-05-01', weight: 70.4, waist: 78 }],
  selfMeasurements: [{ id: '3', date: '2026-05-02', weight: 70.4 }],
  weeklyReports: [{ id: 'w', weight: 70.4, text: 'ok' }],
  monthReports: [{ id: 'm', weightDelta: -0.9, picks: [{ title: 'Masa −0,9 kg, talia −2 cm' }, { title: 'Przysiad 70,5 kg' }], plan: [{ label: 'Waga', value: '70' }] }],
  goals: [{ id: 'g', kind: 'weight' }, { id: 'h', kind: 'lift' }],
  prefs: [{ id: 'hideWeight', on: true }],
} as unknown as Client;
describe('197 postępy bez kilogramów', () => {
  it('z danych podopiecznego znika masa ciała, a ciężary zostają', () => {
    const t = JSON.stringify(stripWeight(c));
    expect(t).not.toMatch(/71\.3|70\.4|0,9/);
    expect(t).toContain('Przysiad 70,5 kg');
    expect(t).toContain('Talia −2 cm');
    expect(stripWeight(c).goals).toHaveLength(1);
  });
  it('tylko u osób, które ją ukryły; oryginał bez zmian', () => {
    const open = { ...c, id: 'd', prefs: [] } as Client;
    const db = { clients: [c, open] } as unknown as Db;
    const out = hideWeightDb(db);
    expect(out.clients[1]).toBe(open);
    expect(c.measurements[0].weight).toBe(71.3);
    expect(hideWeightDb({ clients: [open] } as unknown as Db).clients[0]).toBe(open);
  });
  it('podsumowanie z pasa; bez danych puste', () => {
    expect(noWeightSummary(c, [], '2026-05-03').waist).toEqual({ from: 80, to: 78, delta: -2 });
    expect(noWeightSummary({ measurements: [], checkins: [] }, [], '2026-05-03')).toMatchObject({ waist: null, thigh: null, lift: null, mood: null });
  });
});
