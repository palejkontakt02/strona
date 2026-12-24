/*
 * Biblioteka gotowych rozgrzewek (zestawy ćwiczeń przed treningiem) i „Moje rozgrzewki” trenera.
 * Inna rzecz niż lib/warmup.ts (serie wstępne do sztangi) — obie mogą być w jednym treningu.
 *
 * Zapis: gotowe zestawy są w kodzie, własne w profilu trenera (TrainerProfile.warmups, tabela trainer_profile).
 * W planie rozgrzewka to blok jednostki (PlanWorkout.warmup) pokazywany na początku treningu — nie jest ćwiczeniem,
 * więc nie liczy się do tonażu, serii ani rekordów. W odtwarzaczu: lista do odhaczenia (Run.warm),
 * w zapisanym treningu tylko podsumowanie (TrainingSession.warmup).
 */

export interface WarmupItem {
  name: string;
  /** Czas albo powtórzenia, np. „30 s”, „10 powt.”, „8 na stronę”, „2 × 20 m”. */
  dose: string;
}

export interface WarmupPreset {
  id: string;
  name: string;
  /** Szacowany czas (min). */
  min: number;
  /** Rozgrzewka przed bieganiem (filtr „Bieg”). */
  run?: boolean;
  items: WarmupItem[];
  /** Własna rozgrzewka trenera (da się edytować i usunąć). */
  own?: boolean;
}

/** Blok rozgrzewki w jednostce planu. */
export interface WarmupBlock {
  name: string;
  min?: number;
  items: WarmupItem[];
  /** Id zestawu, z którego wstawiono (gotowy albo własny). */
  from?: string;
}

/** Rozgrzewka w trakcie treningu (odtwarzacz): co już odhaczone. */
export interface RunWarm {
  name: string;
  min?: number;
  items: (WarmupItem & { done: boolean })[];
}

const it = (name: string, dose: string): WarmupItem => ({ name, dose });

export const WARMUP_PRESETS: WarmupPreset[] = [
  {
    id: 'wu-lower',
    name: 'Dół ciała',
    min: 8,
    items: [
      it('Rowerek albo trucht w miejscu', '2 min'),
      it('Krążenia bioder', '10 na stronę'),
      it('Mostek biodrowy', '12 powt.'),
      it('Przysiad z zatrzymaniem na dole', '8 powt.'),
      it('Wykrok z rotacją tułowia', '6 na stronę'),
      it('Wymachy nóg przód i tył', '10 na stronę'),
      it('Wspięcia na palce', '15 powt.'),
    ],
  },
  {
    id: 'wu-upper',
    name: 'Góra ciała',
    min: 7,
    items: [
      it('Krążenia ramion', '30 s'),
      it('Rozciąganie gumy przed sobą', '15 powt.'),
      it('Pompki na podwyższeniu', '10 powt.'),
      it('Rotacje odcinka piersiowego w klęku', '8 na stronę'),
      it('Face pull z gumą', '15 powt.'),
      it('Koci grzbiet', '8 powt.'),
      it('Zwis na drążku', '20 s'),
    ],
  },
  {
    id: 'wu-run',
    name: 'Przed biegiem',
    min: 10,
    run: true,
    items: [
      it('Marsz, potem lekki trucht', '3 min'),
      it('Wymachy nóg przód i tył', '10 na stronę'),
      it('Wymachy nóg na boki', '10 na stronę'),
      it('Skip A', '2 × 20 m'),
      it('Skip C', '2 × 20 m'),
      it('Wieloskok', '2 × 20 m'),
      it('Przebieżki', '3 × 60 m'),
    ],
  },
  {
    id: 'wu-full',
    name: 'Całe ciało',
    min: 6,
    items: [
      it('Pajacyki', '45 s'),
      it('Spacer na rękach (inchworm)', '6 powt.'),
      it('Przysiad z wyprostem rąk w górę', '10 powt.'),
      it('Najlepszy rozciąg świata', '4 na stronę'),
      it('Bird dog', '8 na stronę'),
      it('Deska', '30 s'),
    ],
  },
  {
    id: 'wu-hips',
    name: 'Mobilność bioder',
    min: 5,
    items: [
      it('Przejścia 90/90', '8 na stronę'),
      it('Rozciąganie zginaczy bioder w klęku', '30 s na stronę'),
      it('Żabka', '45 s'),
      it('Krążenia bioder w podporze', '5 na stronę'),
      it('Przysiad kozacki', '6 na stronę'),
    ],
  },
];

/* ---------- czas ---------- */

/** Szacowany czas jednej pozycji w sekundach: „30 s”, „2 min”, „1:30”, „10 powt.” (≈ 3 s), „8 na stronę” (× 2), „3 × 60 m”. */
export function itemSeconds(dose: string): number {
  const d = dose.toLowerCase().replace(',', '.');
  const sides = /na stron/.test(d) ? 2 : 1;
  const mult = d.match(/^\s*(\d+)\s*[×x]\s*(.*)$/);
  const times = mult ? Number(mult[1]) : 1;
  const rest = mult ? mult[2] : d;
  let sec: number;
  let m: RegExpMatchArray | null;
  if ((m = rest.match(/(\d+):(\d{2})/))) sec = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = rest.match(/(\d+(?:\.\d+)?)\s*min/))) sec = Number(m[1]) * 60;
  else if ((m = rest.match(/(\d+)\s*(?:s|sek)\b/))) sec = Number(m[1]);
  // odcinek w metrach: przebieżka i powrót marszem
  else if ((m = rest.match(/(\d+)\s*m\b/))) sec = Math.max(10, Number(m[1]) / 2);
  else if ((m = rest.match(/(\d+)/))) sec = Number(m[1]) * 3;
  else sec = 30;
  return Math.round(sec * sides * times);
}

/** Szacowany czas zestawu w minutach (z przejściami między ćwiczeniami, co najmniej 1). */
export function warmupMinutes(items: WarmupItem[]): number {
  if (!items.length) return 0;
  const sec = items.reduce((a, x) => a + itemSeconds(x.dose) + 10, 0);
  return Math.max(1, Math.round(sec / 60));
}

/* ---------- lista: gotowe + moje ---------- */

export type WarmupFilter = 'all' | 'own' | 'run';

/** Gotowe i własne zestawy po filtrze (własne na początku). */
export function warmupList(own: WarmupPreset[] | undefined, filter: WarmupFilter = 'all'): WarmupPreset[] {
  const mine = (own ?? []).map((w) => ({ ...w, own: true }));
  const all = [...mine, ...WARMUP_PRESETS];
  if (filter === 'own') return mine;
  if (filter === 'run') return all.filter((w) => w.run);
  return all;
}

const isRec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');

/** Porządkuje pozycje: bez pustych nazw, najwyżej 20. */
export function cleanItems(raw: unknown): WarmupItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRec)
    .map((x) => ({ name: str(x.name, 80), dose: str(x.dose, 40) }))
    .filter((x) => x.name)
    .slice(0, 20);
}

/** Własne rozgrzewki z profilu trenera (dane z bazy): poprawne wpisy, najwyżej 40. Brak — undefined. */
export function cleanWarmups(raw: unknown): WarmupPreset[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw
    .filter(isRec)
    .map((w) => {
      const items = cleanItems(w.items);
      const min = typeof w.min === 'number' && Number.isFinite(w.min) && w.min >= 1 && w.min <= 60 ? Math.round(w.min) : warmupMinutes(items);
      return { id: str(w.id, 60), name: str(w.name, 60), min, ...(w.run === true ? { run: true } : {}), items };
    })
    .filter((w) => w.id && w.name && w.items.length)
    .slice(0, 40);
  return out.length ? out : undefined;
}

/** Problem z formularzem własnej rozgrzewki (null = można zapisać). */
export function warmupProblem(w: Pick<WarmupPreset, 'name' | 'items'>): string | null {
  if (!w.name.trim()) return 'Wpisz nazwę rozgrzewki.';
  if (!cleanItems(w.items).length) return 'Dodaj przynajmniej jedno ćwiczenie.';
  return null;
}

/** Dodaje albo podmienia własną rozgrzewkę (po id). */
export function upsertWarmup(list: WarmupPreset[] | undefined, w: WarmupPreset): WarmupPreset[] {
  const clean: WarmupPreset = { id: w.id, name: w.name.trim(), min: w.min || warmupMinutes(cleanItems(w.items)), ...(w.run ? { run: true } : {}), items: cleanItems(w.items) };
  const cur = list ?? [];
  return cur.some((x) => x.id === w.id) ? cur.map((x) => (x.id === w.id ? clean : x)) : [clean, ...cur];
}

export const removeWarmup = (list: WarmupPreset[] | undefined, id: string): WarmupPreset[] => (list ?? []).filter((x) => x.id !== id);

/* ---------- plan i odtwarzacz ---------- */

/** Blok do jednostki planu (kopia — późniejsza zmiana zestawu nie zmienia planów). */
export function toBlock(w: WarmupPreset): WarmupBlock {
  return { name: w.name, min: w.min, items: cleanItems(w.items), from: w.id };
}

/** Rozgrzewka do odhaczania na starcie treningu. Pusty blok — brak. */
export function runWarm(b: WarmupBlock | undefined): RunWarm | undefined {
  const items = cleanItems(b?.items);
  if (!b || !items.length) return undefined;
  return { name: b.name || 'Rozgrzewka', ...(b.min ? { min: b.min } : {}), items: items.map((x) => ({ ...x, done: false })) };
}

/** Odhacza / odznacza pozycję (i = -1: wszystkie naraz). */
export function toggleWarm(w: RunWarm, i: number): RunWarm {
  if (i < 0) {
    const all = !w.items.every((x) => x.done);
    return { ...w, items: w.items.map((x) => ({ ...x, done: all })) };
  }
  return { ...w, items: w.items.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) };
}

/** Podsumowanie do zapisanego treningu. */
export function warmSummary(w: RunWarm | undefined): { name: string; done: number; total: number } | undefined {
  if (!w || !w.items.length) return undefined;
  return { name: w.name, done: w.items.filter((x) => x.done).length, total: w.items.length };
}
