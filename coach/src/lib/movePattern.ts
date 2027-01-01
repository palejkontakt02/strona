/**
 * 13: schemat wykonania w arkuszu „Film i wskazówka”, gdy ćwiczenie nie ma filmu. Tylko kilka podstawowych wzorców
 * ruchu (przysiad, zawias / martwy ciąg, wyciskanie leżąc, podciąganie, wiosłowanie, deska), rozpoznawanych po nazwie
 * ćwiczenia z biblioteki. Każdy schemat to dwie pozycje sylwetki z kresek; rysuje je athlete/MoveFigure.tsx.
 * Nazwa, której nie jesteśmy pewni, nie dostaje schematu (lepiej nic niż mylący rysunek).
 */
import { normalize } from '../format';

export type MovePattern = 'squat' | 'hinge' | 'bench' | 'pullup' | 'row' | 'plank';

export const MOVE_LABEL: Record<MovePattern, string> = {
  squat: 'przysiad',
  hinge: 'martwy ciąg, zawias w biodrach',
  bench: 'wyciskanie leżąc',
  pullup: 'podciąganie',
  row: 'wiosłowanie w opadzie',
  plank: 'deska',
};

/** Jedno zdanie pod schematem: na co patrzeć. */
export const MOVE_HINT: Record<MovePattern, string> = {
  squat: 'Biodra w dół i lekko w tył, kolana w linii stóp, plecy proste.',
  hinge: 'Ruch z bioder: biodra w tył, plecy proste, ciężar blisko nóg.',
  bench: 'Łopatki ściągnięte, sztanga do klatki i prosto w górę.',
  pullup: 'Od pełnego zwisu do brody nad drążkiem, bez bujania.',
  row: 'Tułów nieruchomo, łokieć prowadź wzdłuż ciała do biodra.',
  plank: 'Głowa, biodra i pięty w jednej linii. Brzuch napięty.',
};

// kolejność ma znaczenie: bardziej szczegółowe wzorce najpierw
const RULES: [MovePattern, RegExp, RegExp?][] = [
  ['plank', /\b(plank|deska)\b/, /(boczn|side|copenhagen|z rotacj|z unoszeniem)/],
  ['pullup', /(podciagani|pull[- ]?up|chin[- ]?up)/, /(sciagani|wyciag|lat pull)/],
  ['row', /(wioslowani|\brow\b)/, /(wioslarz|ergometr|siedzac|na maszynie|wyciag|trx|australijsk|inverted|pod sztanga)/],
  ['bench', /(bench press|wyciskani.*(lezac|lawce|skos))/, /(nogami|suwnic|zolniersk|stojac|nad glowe|siedzac)/],
  ['hinge', /(martwy ciag|deadlift|\brdl\b|rumunski|good morning|dzien dobry)/, /(jednonoz|single leg|sumo)/],
  ['squat', /(przysiad|squat)/, /(bulgarsk|wykrok|pistol|jednonoz|spanish|hack|sissy|wyskok|jump)/],
];

/** Wzorzec ruchu dla nazwy ćwiczenia albo null, gdy nie pasuje pewnie do żadnego. */
export function movePattern(name: string): MovePattern | null {
  const n = normalize(name).replace(/\s+/g, ' ').trim();
  if (!n) return null;
  for (const [p, yes, no] of RULES) if (yes.test(n) && !(no && no.test(n))) return p;
  return null;
}

export type Pt = readonly [number, number];
export interface MoveShape {
  /** Łamane ciała (tułów z nogą, ręka…): każda ma tyle samo punktów w obu pozycjach. */
  lines: { a: Pt[]; b: Pt[] }[];
  head: { a: Pt; b: Pt };
  /** Sztanga / hantel widziane z boku (koło) albo nic. */
  weight?: { a: Pt; b: Pt };
  /** Nieruchome tło: podłoga, ławka, drążek (odcinki). */
  props: [Pt, Pt][];
  /** Czas jednego powtórzenia na schemacie (s). */
  dur: number;
}

const FLOOR: [Pt, Pt] = [[24, 168], [176, 168]];

/** Pozycje w układzie 200 × 180 (podłoga na y = 168). */
export const MOVE_SHAPES: Record<MovePattern, MoveShape> = {
  squat: {
    lines: [
      { a: [[112, 168], [96, 168], [98, 134], [96, 98], [98, 54]], b: [[112, 168], [96, 168], [116, 141], [81, 133], [105, 96]] },
      { a: [[98, 54], [89, 70], [94, 57]], b: [[105, 96], [96, 112], [101, 99]] },
    ],
    head: { a: [99, 41], b: [112, 85] },
    weight: { a: [93, 57], b: [100, 99] },
    props: [FLOOR],
    dur: 3.2,
  },
  hinge: {
    lines: [
      { a: [[112, 168], [96, 168], [97, 134], [96, 98], [97, 54]], b: [[112, 168], [96, 168], [101, 134], [77, 107], [117, 89]] },
      { a: [[97, 54], [98, 78], [99, 102]], b: [[117, 89], [117, 113], [117, 137]] },
    ],
    head: { a: [98, 41], b: [129, 84] },
    weight: { a: [99, 102], b: [117, 137] },
    props: [FLOOR],
    dur: 3.2,
  },
  row: {
    lines: [
      { a: [[112, 168], [96, 168], [101, 134], [77, 107], [117, 89]], b: [[112, 168], [96, 168], [101, 134], [77, 107], [117, 89]] },
      { a: [[117, 89], [117, 113], [117, 137]], b: [[117, 89], [98, 82], [104, 106]] },
    ],
    head: { a: [129, 84], b: [129, 84] },
    weight: { a: [117, 137], b: [104, 106] },
    props: [FLOOR],
    dur: 2.6,
  },
  bench: {
    lines: [
      { a: [[66, 121], [110, 121], [144, 133], [146, 167], [160, 168]], b: [[66, 121], [110, 121], [144, 133], [146, 167], [160, 168]] },
      { a: [[66, 121], [67, 97], [67, 73]], b: [[66, 121], [72, 131], [72, 107]] },
    ],
    head: { a: [50, 118], b: [50, 118] },
    weight: { a: [67, 73], b: [72, 107] },
    props: [FLOOR, [[38, 131], [122, 131]], [[48, 131], [48, 168]], [[114, 131], [114, 168]]],
    dur: 3,
  },
  pullup: {
    lines: [
      { a: [[72, 24], [80, 48], [88, 71], [112, 71], [120, 48], [128, 24]], b: [[72, 24], [66, 47], [88, 39], [112, 39], [134, 47], [128, 24]] },
      { a: [[100, 71], [100, 115]], b: [[100, 39], [100, 83]] },
      { a: [[94, 171], [93, 145], [100, 115], [107, 145], [106, 171]], b: [[94, 139], [93, 113], [100, 83], [107, 113], [106, 139]] },
    ],
    head: { a: [100, 57], b: [100, 25] },
    props: [[[52, 24], [148, 24]]],
    dur: 3.4,
  },
  plank: {
    lines: [
      { a: [[64, 138], [107, 148], [142, 156], [175, 163], [179, 168]], b: [[64, 138], [107, 150], [142, 157], [175, 163], [179, 168]] },
      { a: [[64, 138], [64, 165], [88, 165]], b: [[64, 138], [64, 165], [88, 165]] },
    ],
    head: { a: [51, 133], b: [51, 133] },
    props: [FLOOR],
    dur: 4,
  },
};
