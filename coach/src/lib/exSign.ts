/**
 * 237: ćwiczenie jako ruszający się znak. Sylwetka z kresek zbudowana ze stawów: każda kość obraca się razem z tymi,
 * które na niej „wiszą”, więc ruch to same obroty (transform). Rozpoznawanie podstawowych wzorców bierze z
 * lib/movePattern.ts i dokłada kilka własnych; ćwiczenie spoza listy zostaje przy zwykłym hantlu.
 */
import { normalize } from '../format';
import { movePattern, type Pt } from './movePattern';

export type SignId = 'squat' | 'hinge' | 'bench' | 'row' | 'pullup' | 'plank' | 'lunge' | 'bulgarian' | 'press' | 'pushup' | 'thrust';

export const SIGN_LABEL: Record<SignId, string> = {
  squat: 'przysiad',
  hinge: 'martwy ciąg',
  bench: 'wyciskanie leżąc',
  row: 'wiosłowanie w opadzie',
  pullup: 'podciąganie',
  plank: 'deska',
  lunge: 'wykrok',
  bulgarian: 'przysiad bułgarski',
  press: 'wyciskanie nad głowę',
  pushup: 'pompka',
  thrust: 'unoszenie bioder',
};

const RULES: [SignId, RegExp, RegExp?][] = [
  ['bulgarian', /bulgar/],
  ['lunge', /(wykrok|zakrok|lunge|split squat)/, /(boczn|side|skok|wyskok|jump|przeskok)/],
  ['press', /(zolniersk|\bohp\b|overhead press|nad glowe|military press)/, /(siedzac|suwnic|maszyn|prostowani|przysiad|francusk|triceps|jednoracz|landmine)/],
  ['pushup', /(pompk|push[- ]?up)/, /(staniu na rekach|pike|handstand|klask)/],
  ['thrust', /(hip thrust|wypychanie bioder)/, /(jednonoz|single leg|stojac|maszyn|wyciag)/],
];

/** Znak dla nazwy ćwiczenia albo `null` (wtedy zwykły hantel). */
export function exSign(name: string): SignId | null {
  const n = normalize(name).replace(/\s+/g, ' ').trim();
  if (!n) return null;
  for (const [id, yes, no] of RULES) if (yes.test(n) && !(no && no.test(n))) return id;
  return movePattern(name);
}

interface Chain {
  /** Kolejne stawy od punktu podparcia; `a` początek, `b` koniec ruchu. Tyle samo punktów w obu pozycjach. */
  a: Pt[];
  b: Pt[];
  /** Głowa jedzie z ostatnią kością. */
  head?: { a: Pt; b: Pt };
  /** Sztanga albo hantel na końcu kości o tym numerze. */
  weight?: { bone: number; r: number };
  /** Kolejny łańcuch zaczyna się w stawie o tym numerze. */
  kids?: { at: number; chain: Chain }[];
}
export interface SignShape {
  view: string;
  /** Sprzęt: ławka, podwyższenie, drążek. */
  props?: string;
  /** Nieruchome części ciała. */
  still?: string;
  /** Nieruchoma głowa. */
  head?: Pt;
  /** Początek ruchu: góra (najpierw w dół) albo dół (najpierw w górę). `hold`: pozycja trzymana. */
  start: 'top' | 'bottom' | 'hold';
  chains: Chain[];
}

const arm = (a: Pt[], b: Pt[], r = 13): Chain => ({ a, b, weight: { bone: 1, r } });

export const SIGNS: Record<SignId, SignShape> = {
  squat: {
    view: '26 28 148 148',
    still: 'M96 168H113',
    start: 'top',
    chains: [
      {
        a: [[96, 168], [98, 134], [96, 98], [98, 54]],
        b: [[96, 168], [116, 141], [81, 133], [105, 96]],
        head: { a: [99, 40], b: [112, 85] },
        kids: [{ at: 3, chain: arm([[98, 54], [89, 70], [94, 57]], [[105, 96], [96, 112], [101, 99]]) }],
      },
    ],
  },
  hinge: {
    view: '26 28 148 148',
    still: 'M96 168H113',
    start: 'top',
    chains: [
      {
        a: [[96, 168], [97, 134], [96, 98], [97, 54]],
        b: [[96, 168], [101, 134], [77, 107], [117, 89]],
        head: { a: [98, 40], b: [130, 83] },
        kids: [{ at: 3, chain: arm([[97, 54], [98, 78], [99, 102]], [[117, 89], [117, 113], [117, 137]]) }],
      },
    ],
  },
  bench: {
    view: '34 52 132 124',
    props: 'M38 132H122M48 132V173M114 132V173',
    still: 'M66 121H110L144 133 146 167H160',
    head: [50, 118],
    start: 'top',
    chains: [arm([[66, 121], [67, 97], [67, 73]], [[66, 121], [72, 140], [72, 116]])],
  },
  row: {
    view: '40 52 132 124',
    still: 'M113 168H96L101 134 77 107 117 89',
    head: [130, 83],
    start: 'bottom',
    chains: [arm([[117, 89], [117, 113], [117, 137]], [[117, 89], [98, 82], [104, 106]])],
  },
  pullup: {
    view: '26 10 148 168',
    props: 'M68 20H140',
    start: 'bottom',
    chains: [
      {
        a: [[104, 24], [105, 49], [101, 73], [99, 117], [103, 144], [87, 166]],
        b: [[104, 24], [119, 44], [97, 50], [92, 94], [100, 120], [80, 138]],
        kids: [{ at: 2, chain: { a: [[101, 73], [101, 70]], b: [[97, 50], [97, 47]], head: { a: [108, 57], b: [95, 33] } } }],
      },
    ],
  },
  plank: {
    view: '34 62 152 114',
    still: 'M64 138V167H88',
    head: [48, 133],
    start: 'hold',
    chains: [{ a: [[64, 138], [107, 148], [142, 156.5], [175, 164]], b: [[64, 138], [107, 148], [142, 156.5], [175, 164]] }],
  },
  lunge: {
    view: '28 42 144 134',
    still: 'M132 168H149',
    start: 'top',
    chains: [
      {
        a: [[132, 168], [123.1, 134.1], [94, 113], [96, 69]],
        b: [[132, 168], [131.9, 133], [96, 131], [98, 87]],
        head: { a: [97, 55], b: [99, 73] },
        kids: [
          { at: 3, chain: arm([[96, 69], [96, 93], [96, 117]], [[98, 87], [98, 111], [98, 135]], 9) },
          { at: 2, chain: { a: [[94, 113], [78.2, 144.2], [50, 165]], b: [[96, 131], [85, 164.2], [50, 165]] } },
        ],
      },
    ],
  },
  bulgarian: {
    view: '24 32 144 144',
    props: 'M34 142H68M51 142V173',
    still: 'M114 168H131',
    start: 'top',
    chains: [
      {
        a: [[114, 168], [115, 133], [103, 100], [106, 56]],
        b: [[114, 168], [121, 134], [88, 121], [97, 78]],
        head: { a: [108, 42], b: [102, 64] },
        kids: [
          { at: 3, chain: arm([[106, 56], [106, 80], [106, 104]], [[97, 78], [97, 102], [97, 126]], 9) },
          { at: 2, chain: { a: [[103, 100], [90, 131], [57, 136]], b: [[88, 121], [84, 154], [57, 136]] } },
        ],
      },
    ],
  },
  press: {
    view: '16 2 168 174',
    still: 'M113 168H96L98 134 96 98 98 60',
    head: [99, 45],
    start: 'bottom',
    chains: [arm([[98, 60], [107, 82], [116, 60]], [[98, 60], [108, 38], [108, 14]])],
  },
  pushup: {
    view: '30 72 152 104',
    start: 'top',
    chains: [
      {
        a: [[172, 165], [116, 143], [66, 121]],
        b: [[172, 165], [113, 156], [61, 147]],
        head: { a: [52, 114], b: [47, 144] },
        kids: [{ at: 2, chain: { a: [[66, 121], [67, 145], [66, 168]], b: [[61, 147], [80, 150], [66, 168]] } }],
      },
    ],
  },
  thrust: {
    view: '28 62 144 114',
    props: 'M34 130H66M50 130V173',
    still: 'M142 168H159',
    head: [45, 111],
    start: 'bottom',
    chains: [{ a: [[59, 119], [89, 151], [127, 131], [142, 168]], b: [[59, 119], [103, 119], [143, 127], [142, 168]], weight: { bone: 0, r: 13 } }],
  },
};

export interface Bone {
  from: Pt;
  to: Pt;
  /** Obrót (stopnie) względem kości wyżej, który prowadzi do drugiej pozycji. */
  turn: number;
  head?: Pt;
  weight?: number;
  next: Bone[];
}

const deg = (p: Pt, q: Pt) => (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
const norm = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const r1 = (v: number) => Math.round(v * 10) / 10;

function bones(c: Chain, base: 'a' | 'b', parent: number): Bone[] {
  const other = base === 'a' ? 'b' : 'a';
  const p = c[base];
  const q = c[other];
  const turns = p.slice(1).map((_, i) => norm(deg(q[i], q[i + 1]) - deg(p[i], p[i + 1])));
  const make = (i: number): Bone[] => {
    const own: Bone[] =
      i < p.length - 1
        ? [
            {
              from: p[i],
              to: p[i + 1],
              turn: r1(norm(turns[i] - (i ? turns[i - 1] : parent))),
              ...(c.head && i === p.length - 2 ? { head: c.head[base] } : {}),
              ...(c.weight?.bone === i ? { weight: c.weight.r } : {}),
              next: make(i + 1),
            },
          ]
        : [];
    const abs = i ? turns[i - 1] : parent;
    return [...own, ...(c.kids ?? []).filter((k) => k.at === i).flatMap((k) => bones(k.chain, base, abs))];
  };
  return make(0);
}

/** Kości gotowe do narysowania w pozycji `base` z obrotami do drugiej pozycji. */
export const signBones = (id: SignId, base: 'a' | 'b'): Bone[] => SIGNS[id].chains.flatMap((c) => bones(c, base, 0));

/** Druga pozycja jako jasny cień (łamane). */
export function signGhost(id: SignId, pos: 'a' | 'b'): Pt[][] {
  if (SIGNS[id].start === 'hold') return [];
  const all = (c: Chain): Pt[][] => [c[pos], ...(c.kids ?? []).flatMap((k) => all(k.chain))];
  return SIGNS[id].chains.flatMap(all).filter((l) => Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]) > 5);
}

export interface TempoPart {
  sec: number;
  text: string;
  /** Pozycja na końcu tej części: 0 = początek ruchu, 1 = koniec. */
  to: 0 | 1;
}

/**
 * Jedno powtórzenie w tempie z planu (w dół, pauza, w górę, pauza) w kolejności, w jakiej robi się to ćwiczenie:
 * przysiad zaczyna od zejścia, podciąganie od ruchu w górę. Części zerowe znikają, ruch trwa co najmniej 1 s.
 */
export function tempoParts(id: SignId, tempo: readonly [number, number, number, number]): TempoPart[] {
  const s = SIGNS[id].start;
  if (s === 'hold') return [];
  const [down, low, up, top] = tempo;
  const t = s === 'top';
  const d: TempoPart = { sec: Math.max(1, down), text: 'w dół', to: t ? 1 : 0 };
  const u: TempoPart = { sec: Math.max(1, up), text: 'w górę', to: t ? 0 : 1 };
  const pause = (sec: number, to: 0 | 1): TempoPart => ({ sec, text: 'stop', to });
  const list = t ? [d, pause(low, 1), u, pause(top, 0)] : [u, pause(top, 1), d, pause(low, 0)];
  return list.filter((x) => x.sec > 0);
}
