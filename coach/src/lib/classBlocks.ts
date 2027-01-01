import type { BlockKind, ClassBlock, EquipItem, EquipNeed, Group, GroupClass } from '../domain';
import { plural } from '../format';

/*
 * Kreator zajęć z gotowych bloków (łączny czas na górze) i sprzęt na zajęcia („potrzeba / jest”).
 * Bloki idą po kolei, więc sprzętu trzeba tyle, ile w najbardziej wymagającym bloku. Opis: budowa/GRUPY-model.md.
 */

export interface BlockPreset {
  kind: BlockKind;
  title: string;
  desc: string;
  /** Typowy czas do podpowiedzi, np. „5–10 min”. */
  range: string;
  minutes: number;
}

export const BLOCK_PRESETS: BlockPreset[] = [
  { kind: 'warmup', title: 'Rozgrzewka', desc: 'lista ćwiczeń na czas', range: '5–10 min', minutes: 8 },
  { kind: 'strength', title: 'Siła', desc: 'serie i powtórzenia, każdy swój ciężar', range: '15–25 min', minutes: 20 },
  { kind: 'circuit', title: 'Obwód', desc: 'stacje, rundy, praca i zmiana', range: '10–20 min', minutes: 14 },
  { kind: 'emom', title: 'EMOM / AMRAP / tabata', desc: 'stoper prowadzi sam', range: '4–15 min', minutes: 10 },
  { kind: 'cooldown', title: 'Wyciszenie', desc: 'rozciąganie, oddech', range: '5 min', minutes: 5 },
];

export const totalMinutes = (blocks: ClassBlock[]) => blocks.reduce((a, b) => a + (Number.isFinite(b.minutes) ? Math.max(0, b.minutes) : 0), 0);

export interface Fit {
  total: number;
  /** Zapas (ujemny: o tyle za długo). */
  left: number;
  ok: boolean;
  text: string;
}

/** Czy układ mieści się w czasie zajęć: „mieści się w 60 min” / „o 7 min za długo”. */
export function fits(blocks: ClassBlock[], duration = 60): Fit {
  const total = totalMinutes(blocks);
  const left = duration - total;
  return { total, left, ok: left >= 0, text: left >= 0 ? `mieści się w ${duration} min` : `o ${-left} min za długo (zajęcia mają ${duration} min)` };
}

/** Przesunięcie bloku z pozycji `from` na `to`. */
export function moveBlock<T>(blocks: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= blocks.length || to < 0 || to >= blocks.length) return blocks;
  const out = [...blocks];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

/** Układ zajęć: własny tych zajęć, a gdy go nie ma, domyślny grupy. */
export const blocksOf = (cls: Pick<GroupClass, 'blocks'> | undefined, group?: Pick<Group, 'blocks'>): ClassBlock[] => cls?.blocks ?? group?.blocks ?? [];

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const blockKey = (b: ClassBlock) => [b.kind, norm(b.title), norm(b.desc ?? ''), b.minutes].join('|');

/** „Moje zapisane bloki”: bloki użyte wcześniej w grupach i zajęciach, bez powtórek (najnowsze zajęcia pierwsze). */
export function savedBlocks(groups: Pick<Group, 'blocks'>[], classes: Pick<GroupClass, 'blocks' | 'date'>[]): ClassBlock[] {
  const seen = new Set<string>();
  const out: ClassBlock[] = [];
  const all = [...[...classes].sort((a, b) => b.date.localeCompare(a.date)).flatMap((c) => c.blocks ?? []), ...groups.flatMap((g) => g.blocks ?? [])];
  for (const b of all) {
    const k = blockKey(b);
    if (!b.title.trim() || seen.has(k)) continue;
    seen.add(k);
    out.push(b);
  }
  return out;
}

/** Ile sztuk naraz przy `people` osobach: na osobę albo na całą grupę, mniej o osoby z zamiennikiem, dzielone na zmiany. */
export function needCount(n: EquipNeed, people: number): number {
  const base = n.per === 'person' ? Math.max(0, n.qty) * Math.max(0, people - Math.max(0, n.swap ?? 0)) : Math.max(0, n.qty);
  return Math.ceil(base / Math.max(1, n.shifts ?? 1));
}

export interface EquipRow {
  name: string;
  need: number;
  /** Stan w miejscu; null — tego sprzętu nie ma w spisie miejsca. */
  have: number | null;
  /** Ile brakuje (0, gdy wystarcza albo nie ma go w spisie). */
  short: number;
  /** Blok, który potrzebuje najwięcej. */
  blockId: string;
  blockTitle: string;
  /** Czy w tym bloku każdy używa sprzętu naraz (wtedy pomagają zmiany albo zamiennik). */
  perPerson: boolean;
}

/** Sprzęt na zajęcia: dla każdej nazwy największa potrzeba spośród bloków i porównanie ze stanem miejsca. */
export function equipmentCheck(blocks: ClassBlock[], people: number, stock: EquipItem[] = []): { rows: EquipRow[]; shortages: EquipRow[] } {
  const rows = new Map<string, EquipRow>();
  for (const b of blocks) {
    // ten sam sprzęt wpisany w bloku dwa razy sumuje się
    const inBlock = new Map<string, { need: number; name: string; perPerson: boolean }>();
    for (const n of b.needs ?? []) {
      if (!n.name.trim()) continue;
      const k = norm(n.name);
      const cur = inBlock.get(k);
      inBlock.set(k, { need: (cur?.need ?? 0) + needCount(n, people), name: cur?.name ?? n.name.trim(), perPerson: (cur?.perPerson ?? false) || n.per === 'person' });
    }
    for (const [k, v] of inBlock) {
      const cur = rows.get(k);
      if (cur && cur.need >= v.need) continue;
      const item = stock.find((s) => norm(s.name) === k);
      const have = item ? item.count : null;
      rows.set(k, { name: v.name, need: v.need, have, short: have == null ? 0 : Math.max(0, v.need - have), blockId: b.id, blockTitle: b.title, perPerson: v.perPerson });
    }
  }
  const all = [...rows.values()].filter((r) => r.need > 0).sort((a, b) => b.short - a.short || a.name.localeCompare(b.name, 'pl'));
  return { rows: all, shortages: all.filter((r) => r.short > 0) };
}

/** Na ile zmian trzeba podzielić blok, żeby sprzętu wystarczyło (najwyżej 4); null — nie pomoże. */
export function shiftsToFit(row: EquipRow): number | null {
  if (!row.have || !row.perPerson) return null;
  for (let s = 2; s <= 4; s++) if (Math.ceil(row.need / s) <= row.have) return s;
  return null;
}

const mapNeed = (blocks: ClassBlock[], blockId: string, name: string, f: (n: EquipNeed) => EquipNeed) =>
  blocks.map((b) => (b.id === blockId ? { ...b, needs: (b.needs ?? []).map((n) => (norm(n.name) === norm(name) ? f(n) : n)) } : b));

/** „Na 2 zmiany”: blok robiony na zmiany, potrzeba tego sprzętu dzielona. */
export const withShifts = (blocks: ClassBlock[], blockId: string, name: string, shifts: number) => mapNeed(blocks, blockId, name, (n) => ({ ...n, shifts }));

/** „Zamień u N osób”: tyle osób robi w tym bloku zamiennik bez tego sprzętu. */
export const withSwap = (blocks: ClassBlock[], blockId: string, name: string, people: number) => mapNeed(blocks, blockId, name, (n) => ({ ...n, swap: (n.swap ?? 0) + people }));

/** Stan sprzętu w miejscu: zmiana liczby (0 lub więcej), dopisanie nowej pozycji, usunięcie. */
export function setStock(stock: EquipItem[] = [], id: string, count: number): EquipItem[] {
  return stock.map((s) => (s.id === id ? { ...s, count: Math.max(0, Math.round(count)) } : s));
}

export function addStock(stock: EquipItem[] = [], name: string, count: number, id: string): EquipItem[] {
  const n = name.trim().slice(0, 60);
  if (!n) return stock;
  const cur = stock.find((s) => norm(s.name) === norm(n));
  return cur ? setStock(stock, cur.id, cur.count + count) : [...stock, { id, name: n, count: Math.max(0, Math.round(count)) }];
}

/** Opis potrzeby w bloku: „6 × Kettlebell 16 kg (na 2 zmiany)”. */
export function needLabel(n: EquipNeed, people: number): string {
  const extra = [n.shifts && n.shifts > 1 ? `na ${n.shifts} ${plural(n.shifts, 'zmianę', 'zmiany', 'zmian')}` : '', n.swap ? `${n.swap} os. z zamiennikiem` : ''].filter(Boolean).join(', ');
  return `${needCount(n, people)} × ${n.name}${n.per === 'person' ? ' (każdy)' : ''}${extra ? ` · ${extra}` : ''}`;
}
