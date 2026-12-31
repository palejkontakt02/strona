import { describe, expect, it } from 'vitest';
import type { ClassBlock, EquipItem } from '../domain';
import { addStock, blocksOf, equipmentCheck, fits, moveBlock, needCount, needLabel, savedBlocks, setStock, shiftsToFit, totalMinutes, withShifts, withSwap } from './classBlocks';

const blocks: ClassBlock[] = [
  { id: 'b1', kind: 'warmup', title: 'Rozgrzewka', minutes: 8, needs: [{ name: 'Maty', qty: 1, per: 'person' }] },
  { id: 'b2', kind: 'strength', title: 'Siła', minutes: 20, needs: [{ name: 'Hantle 8–14 kg, pary', qty: 1, per: 'person' }] },
  { id: 'b3', kind: 'circuit', title: 'Obwód', minutes: 14, needs: [{ name: 'Taśmy TRX', qty: 2, per: 'all' }, { name: 'Skrzynie', qty: 2, per: 'all' }] },
  { id: 'b4', kind: 'emom', title: 'EMOM', minutes: 10, needs: [{ name: 'kettlebell 16 kg', qty: 1, per: 'person' }] },
  { id: 'b5', kind: 'cooldown', title: 'Wyciszenie', minutes: 5, needs: [{ name: 'Maty', qty: 1, per: 'person' }] },
];
const stock: EquipItem[] = [
  { id: '1', name: 'Kettlebell 16 kg', count: 4 },
  { id: '2', name: 'Hantle 8–14 kg, pary', count: 8 },
  { id: '3', name: 'Taśmy TRX', count: 3 },
  { id: '4', name: 'Skrzynie', count: 2 },
  { id: '5', name: 'Maty', count: 10 },
];

describe('kreator zajęć z bloków', () => {
  it('sumuje czas i mówi, czy mieści się w zajęciach', () => {
    expect(totalMinutes(blocks)).toBe(57);
    expect(fits(blocks, 60)).toEqual({ total: 57, left: 3, ok: true, text: 'mieści się w 60 min' });
    expect(fits(blocks, 45)).toMatchObject({ left: -12, ok: false, text: 'o 12 min za długo (zajęcia mają 45 min)' });
    expect(fits([], 60)).toMatchObject({ total: 0, ok: true });
  });

  it('przesuwa blok', () => {
    expect(moveBlock(blocks, 3, 1).map((b) => b.id)).toEqual(['b1', 'b4', 'b2', 'b3', 'b5']);
    expect(moveBlock(blocks, 0, 0)).toBe(blocks);
    expect(moveBlock(blocks, 0, 9)).toBe(blocks);
  });

  it('układ zajęć: własny, a bez niego domyślny grupy', () => {
    expect(blocksOf({ blocks: [blocks[0]] }, { blocks })).toHaveLength(1);
    expect(blocksOf({}, { blocks })).toBe(blocks);
    expect(blocksOf(undefined, undefined)).toEqual([]);
  });

  it('zapisane bloki bez powtórek', () => {
    const s = savedBlocks([{ blocks }], [{ date: '2027-01-02', blocks: [blocks[0], { ...blocks[1], id: 'inne', minutes: 15 }] }]);
    expect(s.map((b) => `${b.title} ${b.minutes}`)).toEqual(['Rozgrzewka 8', 'Siła 15', 'Siła 20', 'Obwód 14', 'EMOM 10', 'Wyciszenie 5']);
  });
});

describe('sprzęt na zajęcia', () => {
  it('liczy potrzebę: na osobę, na grupę, na zmiany i z zamiennikiem', () => {
    expect(needCount({ name: 'x', qty: 1, per: 'person' }, 6)).toBe(6);
    expect(needCount({ name: 'x', qty: 2, per: 'all' }, 6)).toBe(2);
    expect(needCount({ name: 'x', qty: 1, per: 'person', shifts: 2 }, 5)).toBe(3);
    expect(needCount({ name: 'x', qty: 1, per: 'person', swap: 2 }, 6)).toBe(4);
    expect(needLabel({ name: 'Kettlebell 16 kg', qty: 1, per: 'person', shifts: 2 }, 6)).toBe('3 × Kettlebell 16 kg (każdy) · na 2 zmiany');
  });

  it('porównuje największą potrzebę z bloków ze stanem miejsca i wskazuje braki', () => {
    const r = equipmentCheck(blocks, 6, stock);
    expect(r.rows.map((x) => [x.name, x.need, x.have])).toEqual([['kettlebell 16 kg', 6, 4], ['Hantle 8–14 kg, pary', 6, 8], ['Maty', 6, 10], ['Skrzynie', 2, 2], ['Taśmy TRX', 2, 3]]);
    expect(r.shortages).toHaveLength(1);
    expect(r.shortages[0]).toMatchObject({ short: 2, blockId: 'b4', blockTitle: 'EMOM', perPerson: true });
    expect(equipmentCheck(blocks, 4, stock).shortages).toEqual([]);
  });

  it('sprzęt spoza spisu miejsca nie daje ostrzeżenia', () => {
    const r = equipmentCheck([{ id: 'x', kind: 'custom', title: 'Sanki', minutes: 5, needs: [{ name: 'Sanki', qty: 2, per: 'all' }] }], 6, stock);
    expect(r.rows[0]).toMatchObject({ have: null, short: 0 });
  });

  it('podpowiada zmiany i przelicza po wyborze wyjścia', () => {
    const row = equipmentCheck(blocks, 6, stock).shortages[0];
    expect(shiftsToFit(row)).toBe(2);
    expect(equipmentCheck(withShifts(blocks, 'b4', 'Kettlebell 16 kg', 2), 6, stock).shortages).toEqual([]);
    expect(equipmentCheck(withSwap(blocks, 'b4', 'Kettlebell 16 kg', 2), 6, stock).shortages).toEqual([]);
    expect(shiftsToFit({ ...row, have: 1, need: 9 })).toBeNull();
  });

  it('stan sprzętu: zmiana liczby i dopisanie', () => {
    expect(setStock(stock, '1', -3)[0].count).toBe(0);
    expect(addStock(stock, ' kettlebell 16 KG ', 2, 'n')[0].count).toBe(6);
    expect(addStock(stock, 'Sanki', 1, 'n')).toHaveLength(6);
    expect(addStock(stock, '  ', 1, 'n')).toBe(stock);
  });
});
