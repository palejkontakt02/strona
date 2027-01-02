import type { Muscle } from '../../lib/progressMuscles';

const SIDE = 'M60 30H66C66 39 68 42 73 45C83 48 92 50 95 61C98 72 99 82 101 94C104 106 107 118 109 131C112 139 111 149 106 150C101 150 101 142 100 134C97 120 93 110 91 98C89 90 88 84 86 79C85 90 82 98 81 106C80 114 84 122 85 134C87 156 85 176 81 194C83 208 83 222 78 246C78 256 80 262 85 267C86 272 76 272 69 271C68 262 69 252 68 244C65 226 66 210 67 196C66 176 64 160 61 146L60 146Z';
const ARM = 'M87.5 73C92 68 96 72 97.500 80C99 88 99 94 96.500 97C92.500 96 90 86 87.500 73Z';
const DELT = 'M84 51C91 51 94 59 94.500 68C90 69 87 63 86 57Z';
/** Lewa połowa sylwetki: przód. */
const FRONT: [Muscle, string][] = [
  ['klatka', 'M61.500 53C70 49 80 51 84.500 58C84.500 68 78 74 70 74C65 74 61.500 71 61.500 68Z'],
  ['barki', DELT],
  ['biceps', ARM],
  ['brzuch', 'M61.500 80H70C73 92 73 108 69 124C66 131 63.500 134 61.500 134Z'],
  ['czworoglowe', 'M67 143C74 135 82.500 139 83 149C83.500 166 81.500 180 78 190C72 191 69 186 68.500 176C67 164 65 153 67 143Z'],
];
/** Prawa połowa: tył. */
const BACK: [Muscle, string][] = [
  ['plecy', 'M61.500 48C72 48 82 53 84.500 62C84.500 78 81 92 76.500 104C71 109 65 111 61.500 112Z'],
  ['barki', DELT],
  ['triceps', ARM],
  ['posladki', 'M61.500 129C70 120 82 123 83.500 137C84 149 72 152 61.500 147Z'],
  ['dwuglowe', 'M66 155C73 151 82 153 82 161C81.500 175 80 184 77 190C72 191 68.500 185 67.500 176Z'],
  ['lydki', 'M70.500 201C76 197 80.500 203 80.500 214C80 224 77 232 74 236C69.500 230 67.500 212 70.500 201Z'],
];

/** 232: sylwetka z zaznaczonymi partiami: z lewej przód, z prawej tył. `legs`: kadr od pasa w dół. */
export function BodyFigure({ on, legs, label }: { on: readonly Muscle[]; legs: boolean; label: string }) {
  const half = (list: [Muscle, string][]) =>
    list.map(([m, d]) => <path key={m} className={on.includes(m) ? 'is-on' : 'g7-m0'} d={d} />);
  return (
    <svg className="g7-body" viewBox={legs ? '2 100 116 171' : '2 0 116 271'} preserveAspectRatio="xMidYMax meet" role="img" aria-label={label}>
      <ellipse className="g7-by" cx="60" cy="17" rx="11.500" ry="14.500" />
      <path className="g7-by" d={SIDE} />
      <path className="g7-by" transform="matrix(-1 0 0 1 120 0)" d={SIDE} />
      <g transform="matrix(-1 0 0 1 120 0)">{half(FRONT)}</g>
      <g>{half(BACK)}</g>
    </svg>
  );
}
