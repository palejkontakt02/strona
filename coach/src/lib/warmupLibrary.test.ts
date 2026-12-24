import { describe, expect, it } from 'vitest';
import type { PlanWorkout } from '../domain';
import { buildRun } from './run';
import { normalizeProfile } from './trainerProfile';
import {
  cleanWarmups,
  itemSeconds,
  removeWarmup,
  runWarm,
  toBlock,
  toggleWarm,
  upsertWarmup,
  WARMUP_PRESETS,
  warmSummary,
  warmupList,
  warmupMinutes,
  warmupProblem,
} from './warmupLibrary';

describe('biblioteka rozgrzewek', () => {
  it('ma 5 gotowych zestawów z czasem i ćwiczeniami', () => {
    expect(WARMUP_PRESETS.map((w) => [w.name, w.min])).toEqual([
      ['Dół ciała', 8],
      ['Góra ciała', 7],
      ['Przed biegiem', 10],
      ['Całe ciało', 6],
      ['Mobilność bioder', 5],
    ]);
    for (const w of WARMUP_PRESETS) expect(w.items.every((x) => x.name && x.dose)).toBe(true);
  });

  it('filtr: moje na początku, „Bieg” tylko rozgrzewki przed bieganiem', () => {
    const own = [{ id: 'm1', name: 'Przed przysiadem', min: 4, items: [{ name: 'Goblet', dose: '10 powt.' }] }, { id: 'm2', name: 'Mój bieg', min: 5, run: true, items: [{ name: 'Skip A', dose: '20 m' }] }];
    expect(warmupList(own).slice(0, 2).map((w) => [w.id, w.own])).toEqual([
      ['m1', true],
      ['m2', true],
    ]);
    expect(warmupList(own, 'own').map((w) => w.id)).toEqual(['m1', 'm2']);
    expect(warmupList(own, 'run').map((w) => w.id)).toEqual(['m2', 'wu-run']);
    expect(warmupList(undefined, 'own')).toEqual([]);
  });

  it('czas pozycji i zestawu', () => {
    expect(itemSeconds('30 s')).toBe(30);
    expect(itemSeconds('2 min')).toBe(120);
    expect(itemSeconds('1:30')).toBe(90);
    expect(itemSeconds('10 powt.')).toBe(30);
    expect(itemSeconds('8 na stronę')).toBe(48);
    expect(itemSeconds('30 s na stronę')).toBe(60);
    expect(itemSeconds('3 × 60 m')).toBe(90);
    expect(itemSeconds('2 x 20 m')).toBe(20);
    expect(warmupMinutes([])).toBe(0);
    expect(warmupMinutes([{ name: 'Deska', dose: '20 s' }])).toBe(1);
    // gotowe zestawy: szacunek zbliżony do podanego czasu
    for (const w of WARMUP_PRESETS) expect(Math.abs(warmupMinutes(w.items) - w.min)).toBeLessThanOrEqual(3);
  });

  it('moje rozgrzewki: dodanie, edycja, usunięcie, walidacja', () => {
    expect(warmupProblem({ name: ' ', items: [] })).toMatch(/nazwę/);
    expect(warmupProblem({ name: 'X', items: [{ name: '', dose: '1' }] })).toMatch(/ćwiczenie/);
    let list = upsertWarmup(undefined, { id: 'a', name: ' Przed klatą ', min: 0, items: [{ name: 'Pompki', dose: '10 powt.' }, { name: ' ', dose: '' }] });
    expect(list).toEqual([{ id: 'a', name: 'Przed klatą', min: 1, items: [{ name: 'Pompki', dose: '10 powt.' }] }]);
    list = upsertWarmup(list, { id: 'b', name: 'Druga', min: 3, run: true, items: [{ name: 'Skip', dose: '20 m' }] });
    expect(list.map((w) => w.id)).toEqual(['b', 'a']);
    list = upsertWarmup(list, { ...list[1], name: 'Przed klatą 2' });
    expect(list.map((w) => w.name)).toEqual(['Druga', 'Przed klatą 2']);
    expect(removeWarmup(list, 'b').map((w) => w.id)).toEqual(['a']);
  });

  it('zapis w profilu trenera: porządkowanie i odrzucanie śmieci', () => {
    expect(cleanWarmups('x')).toBeUndefined();
    expect(cleanWarmups([{ id: 'a', name: 'Bez ćwiczeń', items: [] }, 5])).toBeUndefined();
    const raw = [{ id: 'a', name: 'Moja', min: 999, items: [{ name: 'Krążenia', dose: '30 s' }, { dose: 'bez nazwy' }], run: 'tak' }];
    expect(cleanWarmups(raw)).toEqual([{ id: 'a', name: 'Moja', min: 1, items: [{ name: 'Krążenia', dose: '30 s' }] }]);
    expect(normalizeProfile({ name: 'Trener', warmups: raw }).warmups).toEqual(cleanWarmups(raw));
    expect(normalizeProfile({ name: 'Trener' }).warmups).toBeUndefined();
  });

  it('blok w planie → lista do odhaczenia w odtwarzaczu → podsumowanie (bez wpływu na serie)', () => {
    const block = toBlock(WARMUP_PRESETS[0]);
    expect(block).toMatchObject({ name: 'Dół ciała', min: 8, from: 'wu-lower' });
    // kopia: zmiana bloku nie zmienia zestawu
    block.items[0].name = 'zmienione';
    expect(WARMUP_PRESETS[0].items[0].name).not.toBe('zmienione');

    const workout: PlanWorkout = { id: 'w', name: 'Trening A', warmup: toBlock(WARMUP_PRESETS[4]), exercises: [{ id: 'e', name: 'Przysiad', groups: [{ type: 'Robocze', reps: '5', load: '100', rpe: '' }] }] };
    const run = buildRun({ id: 'p', name: 'Plan' }, 'Tydzień 1', workout, [], {}, '2026-12-24');
    expect(run.ex.map((e) => e.name)).toEqual(['Przysiad']);
    expect(run.warm?.items.length).toBe(5);
    let w = run.warm!;
    w = toggleWarm(w, 1);
    w = toggleWarm(w, 2);
    expect(warmSummary(w)).toEqual({ name: 'Mobilność bioder', done: 2, total: 5 });
    w = toggleWarm(w, -1);
    expect(w.items.every((x) => x.done)).toBe(true);
    w = toggleWarm(w, -1);
    expect(w.items.some((x) => x.done)).toBe(false);
    expect(runWarm(undefined)).toBeUndefined();
    expect(runWarm({ name: 'Pusta', items: [] })).toBeUndefined();
    expect(buildRun({ id: 'p', name: 'Plan' }, 'T1', { ...workout, warmup: undefined }, [], {}, '2026-12-24').warm).toBeUndefined();
    expect(warmSummary(undefined)).toBeUndefined();
  });
});
