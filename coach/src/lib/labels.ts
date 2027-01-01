/**
 * Własne etykiety osób (208): krótkie słowa trenera („online”, „rano”, „zawody”). Leżą w prywatnych notatkach trenera,
 * podopieczny ich nie czyta. Słowa o zdrowiu nie przechodzą: etykiety widać na liście. Testy: labels.test.ts.
 */
import type { Client, TrainerNotes } from '../domain';
import { normalize } from '../format';

export const LABEL_MAX = 24;
export const LABELS_PER_PERSON = 12;

export const cleanLabel = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX).trim();
const key = (s: string) => normalize(cleanLabel(s));

/** Rdzenie słów o zdrowiu (bez polskich znaków), dopasowanie od początku wyrazu. */
const STEMS = [
  'cukrzyc', 'insulin', 'diabet', 'hashimoto', 'tarczyc', 'niedoczynn', 'nadczynn', 'nadcisn', 'cisnieni', 'astm', 'alergi', 'padaczk', 'epileps', 'depres', 'nerwic', 'lekow', 'autyz', 'bulimi', 'anoreks',
  'nowotw', 'chemioterap', 'onkolog', 'zawal', 'udar', 'sercow', 'arytmi', 'miazdzyc', 'kardiolog', 'przepuklin', 'dyskopat', 'skolioz', 'kregoslup', 'kontuzj', 'zlaman', 'skrecen', 'zwichn', 'lakotk', 'wiezad',
  'zwyrodn', 'artroz', 'osteopor', 'reumat', 'luszczyc', 'endometrioz', 'ciaz', 'pologu', 'menopauz', 'operacj', 'rehabilit', 'chorob', 'bolesn', 'bolac', 'alkohol', 'uzalezn', 'otyl', 'celiaki', 'crohn',
  'niepelnospr', 'migren', 'anemi', 'endoprotez',
];
/** Tylko całe słowo: te same litery zaczynają zwykłe wyrazy („rak” i „rakieta”, „lek” i „lekki”). */
const WHOLE = new Set(['rak', 'raka', 'lek', 'leki', 'bol', 'bolu', 'bole', 'boli', 'rwa', 'acl', 'hiv', 'ibs', 'rzs', 'pcos', 'adhd', 'sm', 'bark', 'barku', 'kolano', 'kolana', 'uraz', 'urazu', 'urazy', 'serce', 'serca', 'zabieg', 'zabiegu', 'chory', 'chora', 'rehab']);

export function isHealthWord(s: string): boolean {
  return normalize(s)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .some((w) => WHOLE.has(w) || STEMS.some((h) => w.startsWith(h)));
}

export interface LabelCount {
  label: string;
  ids: string[];
}

/** Etykiety z liczbą osób, od najczęstszej. Zakończeni się nie liczą. */
export function labelCounts(clients: Client[], notes: TrainerNotes[]): LabelCount[] {
  const live = new Set(clients.filter((c) => c.status !== 'zakończony').map((c) => c.id));
  const m = new Map<string, LabelCount>();
  for (const n of notes) {
    if (!live.has(n.clientId)) continue;
    for (const l of n.labels ?? []) {
      const k = key(l);
      if (!k) continue;
      const e = m.get(k) ?? { label: l, ids: [] };
      if (!e.ids.includes(n.clientId)) e.ids.push(n.clientId);
      m.set(k, e);
    }
  }
  return [...m.values()].sort((a, b) => b.ids.length - a.ids.length || a.label.localeCompare(b.label, 'pl'));
}

export const sameLabel = (a: string, b: string) => key(a) === key(b);

/** Notatki z dodaną albo zdjętą etykietą. */
export function withLabel(tn: TrainerNotes, label: string, on: boolean): TrainerNotes {
  const l = cleanLabel(label);
  const rest = (tn.labels ?? []).filter((x) => !sameLabel(x, l));
  const labels = on && l ? [...rest, l].slice(0, LABELS_PER_PERSON) : rest;
  const { labels: _l, ...base } = tn;
  void _l;
  return labels.length ? { ...base, labels } : base;
}

/** Rozmiar słowa (px) od liczby osób: najczęstsze 66, najrzadsze 34; długie słowo zmniejsza się do szerokości ekranu. */
export function labelSize(n: number, max: number, label: string, width = 330): number {
  const byCount = max <= 1 ? 50 : 34 + Math.round((32 * (n - 1)) / (max - 1));
  const fit = Math.floor(width / (Math.max(1, label.length) * 0.43));
  return Math.max(24, Math.min(byCount, fit));
}
