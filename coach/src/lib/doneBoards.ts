/** 232: cztery plansze po treningu. Sama treść, rysuje athlete/ruch/DoneBoards.tsx. */
import type { TrainingSession } from '../domain';
import { plural } from '../format';
import { addDays, daysBetween } from './dates';
import { MUSCLES, musclesOf, workingSets, type Muscle } from './progressMuscles';
import type { RecordStory } from './recordStory';

const nf = (v: number, d = 1) => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: d, useGrouping: false }).format(v);
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
const setsText = (n: number) => `${n} ${plural(n, 'seria', 'serie', 'serii')}`;

const LEGS: Muscle[] = ['czworoglowe', 'dwuglowe', 'posladki', 'lydki'];
const SHORT: Record<Muscle, string> = { klatka: 'klatka', plecy: 'plecy', barki: 'barki', biceps: 'biceps', triceps: 'triceps', czworoglowe: 'uda', dwuglowe: 'uda', posladki: 'pośladki', lydki: 'łydki', brzuch: 'brzuch' };
type Zone = 'nogi' | 'góra ciała' | 'brzuch';
const zoneOf = (m: Muscle): Zone => (LEGS.includes(m) ? 'nogi' : m === 'brzuch' ? 'brzuch' : 'góra ciała');
const ACC: Record<Zone, string> = { nogi: 'nogi', 'góra ciała': 'góra ciała', brzuch: 'brzuch' };

export interface MuscleBoard {
  title: string;
  text: string;
  on: Muscle[];
  /** Kadr sylwetki: same nogi, gdy pracowały głównie one. */
  legs: boolean;
}

/** Partie z zapisanego treningu; `null`, gdy żadnego ćwiczenia nie da się przypisać (bieg, mobilność). */
export function muscleBoard(s: TrainingSession): MuscleBoard | null {
  const by = new Map<Muscle, number>();
  const zone = new Map<Zone, number>();
  let total = 0;
  for (const e of s.exercises) {
    const n = workingSets(e);
    const { primary } = musclesOf(e.name);
    if (!n || !primary.length) continue;
    total += n;
    for (const m of primary) by.set(m, (by.get(m) ?? 0) + n);
    // seria liczy się raz: do okolicy pierwszej partii ćwiczenia
    const z = zoneOf(primary[0]);
    zone.set(z, (zone.get(z) ?? 0) + n);
  }
  if (!total) return null;
  const zones = [...zone.entries()].sort((a, b) => b[1] - a[1]);
  const [top, n] = zones[0];
  const names = [...new Set([...by.entries()].filter(([m]) => zoneOf(m) === top).sort((a, b) => b[1] - a[1]).map(([m]) => SHORT[m]))].slice(0, 2);
  const title = names.join(' i ');
  const rest = zones.slice(1).map(([z]) => ACC[z]);
  // „1 z 18 serii zrobiła”, „3 z 18 zrobiły”, „15 z 18 zrobiło” psuje rytm; stałe zdanie działa dla każdej liczby
  const text = rest.length ? `${n} z ${setsText(total).replace(/^(\d+) \S+$/, '$1 serii')} na ${top === 'góra ciała' ? 'górę ciała' : top}, reszta na ${rest.map((z) => (z === 'góra ciała' ? 'górę ciała' : z)).join(' i ')}` : `Cały trening na ${top === 'góra ciała' ? 'górę ciała' : top}, ${setsText(total)}`;
  return { title: title.charAt(0).toLocaleUpperCase('pl') + title.slice(1), text, on: MUSCLES.filter((m) => by.has(m)), legs: top === 'nogi' };
}

export interface TotalBoard {
  big: string;
  unit: string;
  text: string;
}

/** Plansza „Razem”: kilogramy, a bez ciężarów kilometry albo serie. Gorszy wynik nie jest porównywany. */
export function totalBoard(x: { tonnage: number; sets: number; km?: number; duration?: number; diff: { tonnage: number; sets: number; date: string } | null; date: string }): TotalBoard {
  const min = x.duration ? ` w ${x.duration} ${plural(x.duration, 'minutę', 'minuty', 'minut')}` : '';
  const when = x.diff ? (daysBetween(x.diff.date, x.date) === 7 ? 'tydzień temu' : day(x.diff.date)) : '';
  const more = x.diff && x.diff.tonnage > 0 && x.diff.sets >= 0 ? `, o ${nf(x.diff.tonnage, 0)} kg więcej niż ${when}` : '';
  if (x.tonnage > 0) return { big: nf(x.tonnage, 0), unit: 'kilogramów', text: `${setsText(x.sets)}${min}${more}` };
  if (x.km) return { big: nf(x.km), unit: 'kilometrów', text: x.duration ? `${x.duration} ${plural(x.duration, 'minuta', 'minuty', 'minut')}` : setsText(x.sets) };
  return { big: String(x.sets), unit: plural(x.sets, 'seria', 'serie', 'serii'), text: x.duration ? `${x.duration} ${plural(x.duration, 'minuta', 'minuty', 'minut')}` : 'Zapisane.' };
}

export interface RecordBoard {
  big: string;
  title: string;
  text: string;
}
export function recordBoard(records: { name: string; story?: RecordStory }[]): RecordBoard | null {
  const r = records.find((x) => x.story?.kind === 'load') ?? records.find((x) => x.story);
  if (!r?.story) return null;
  const s = r.story;
  const prev = s.past[0];
  const more = records.length > 1 ? ` Rekordy dziś: ${records.length}.` : '';
  return {
    big: nf(s.value, 2),
    title: `${r.name}, ${nf(s.load, 2)} kg × ${s.reps}`,
    text: `${s.kind === 'e1' ? 'szacowane maksimum, ' : ''}${prev ? `poprzednio ${nf(prev.value, 2)} kg${prev.date ? `, ${day(prev.date)}` : ', wcześniej dziś'}` : 'nowy najlepszy wynik'}${more ? `.${more}` : ''}`,
  };
}

/** Plansza „Co dalej”: dzień słowem i data „13.01”. */
export function nextBoard(next: { name: string; date?: string | null } | null | undefined, today: string): { word: string; big: string; title: string } | null {
  if (!next) return null;
  if (!next.date) return { word: 'kolejny w planie', big: '', title: next.name };
  const d = new Date(`${next.date}T12:00:00`);
  const word = next.date <= today ? 'dziś' : next.date === addDays(today, 1) ? 'jutro' : d.toLocaleDateString('pl-PL', { weekday: 'long' });
  return { word, big: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`, title: next.name };
}
