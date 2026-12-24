/**
 * Słowniczek pojęć treningowych dla podopiecznego: krótko, zwykłym językiem, z przykładem.
 * Używany w zakładce Trener / Ustawieniach (cały słowniczek) i jako „?” przy pojęciach
 * w odtwarzaczu treningu i w planie (components/Term.tsx). Testy: glossary.test.ts.
 */

export type TermId =
  | 'rpe'
  | 'rir'
  | 'tempo'
  | 'superseria'
  | 'seria-robocza'
  | '1rm'
  | 'deload'
  | 'tonaz'
  | 'amrap'
  | 'emom'
  | 'srpe';

export interface GlossaryTerm {
  id: TermId;
  /** Nazwa hasła, jak w aplikacji. */
  term: string;
  /** Inne zapisy tego samego pojęcia (do wyszukiwania). */
  aka?: string[];
  /** Wyjaśnienie: 1–2 zdania, bez żargonu. */
  text: string;
  /** Przykład z treningu. */
  example: string;
}

export const GLOSSARY: GlossaryTerm[] = [
  {
    id: 'rpe',
    term: 'RPE',
    aka: ['skala wysiłku'],
    text: 'Jak ciężka była seria, w skali 1–10. 10 to seria, po której nie dało się zrobić ani jednego powtórzenia więcej.',
    example: 'RPE 8 = mogłeś zrobić jeszcze ok. 2 powtórzenia.',
  },
  {
    id: 'rir',
    term: 'RIR',
    aka: ['powtórzenia w zapasie'],
    text: 'Ile powtórzeń zostało Ci „w zapasie” po skończonej serii. To druga strona RPE: RIR 2 to mniej więcej RPE 8.',
    example: 'RIR 1 = kończysz serię, gdy czujesz, że dałbyś radę jeszcze jedno powtórzenie.',
  },
  {
    id: 'tempo',
    term: 'Tempo',
    aka: ['3-1-1', 'tempo ruchu'],
    text: 'Ile sekund trwa każda część powtórzenia: opuszczanie, pauza na dole, podnoszenie (czasem jeszcze pauza na górze).',
    example: 'Tempo 3-1-1 w przysiadzie: 3 s schodzisz w dół, 1 s pauzy na dole, 1 s wstajesz.',
  },
  {
    id: 'superseria',
    term: 'Superseria',
    aka: ['obwód', 'triseria'],
    text: 'Dwa ćwiczenia (albo więcej, wtedy obwód) robione na zmianę, przerwa dopiero po całej rundzie.',
    example: 'A1 wiosłowanie, od razu A2 pompki, potem 90 s przerwy i kolejna runda.',
  },
  {
    id: 'seria-robocza',
    term: 'Seria robocza',
    aka: ['seria właściwa'],
    text: 'Seria, która liczy się do treningu, z docelowym ciężarem. Serie rozgrzewkowe (oznaczone W) przygotowują do niej i się nie liczą.',
    example: '2 serie rozgrzewkowe z 40 i 60 kg, potem 3 serie robocze po 5 powtórzeń z 80 kg.',
  },
  {
    id: '1rm',
    term: '1RM / szac. maks.',
    aka: ['1RM', 'szacowane maksimum', 'e1RM', 'maks'],
    text: 'Największy ciężar, który podniesiesz raz. Aplikacja szacuje go z Twoich serii (ciężar, powtórzenia, RPE), bez potrzeby dźwigania maksa.',
    example: '100 kg na 5 powtórzeń przy RPE 8 to szac. maks. ok. 123 kg.',
  },
  {
    id: 'deload',
    term: 'Lżejszy tydzień (deload)',
    aka: ['deload', 'tydzień regeneracyjny'],
    text: 'Zaplanowany tydzień z mniejszym ciężarem albo mniejszą liczbą serii, żeby ciało odpoczęło i dalej robiło postępy.',
    example: 'Zamiast 4 serii po 8 z 60 kg robisz 2 serie po 8 z 50 kg.',
  },
  {
    id: 'tonaz',
    term: 'Tonaż',
    aka: ['objętość', 'kg łącznie'],
    text: 'Suma podniesionych kilogramów: ciężar × powtórzenia, dodane ze wszystkich serii roboczych.',
    example: '3 serie po 10 powtórzeń z 50 kg = 1500 kg tonażu.',
  },
  {
    id: 'amrap',
    term: 'AMRAP',
    aka: ['ile się da', 'max powtórzeń'],
    text: 'Tyle powtórzeń, ile dasz radę zrobić technicznie dobrze (albo tyle rund w podanym czasie).',
    example: 'Ostatnia seria AMRAP z 60 kg: robisz, dopóki technika jest czysta, np. 12 powtórzeń.',
  },
  {
    id: 'emom',
    term: 'EMOM',
    aka: ['co minutę'],
    text: 'Na początku każdej minuty robisz zadaną liczbę powtórzeń, a resztę minuty odpoczywasz.',
    example: 'EMOM 10 min, 5 przysiadów: 5 przysiadów, odpoczynek do pełnej minuty, i tak 10 razy.',
  },
  {
    id: 'srpe',
    term: 'sRPE',
    aka: ['wysiłek całego treningu'],
    text: 'Jak ciężki był cały trening, w skali 0–10, wpisany po skończeniu. Razem z czasem treningu pokazuje trenerowi Twoje obciążenie.',
    example: 'Trening 60 minut oceniony na 7 daje obciążenie 420 (60 × 7).',
  },
];

const BY_ID = new Map(GLOSSARY.map((t) => [t.id, t]));

/** Hasło po id (undefined dla nieznanego). */
export function termById(id: string): GlossaryTerm | undefined {
  return BY_ID.get(id as TermId);
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .trim();

/** Wyszukiwanie w słowniczku: nazwa, inne zapisy, opis. Puste zapytanie = cały słowniczek. */
export function searchGlossary(q: string): GlossaryTerm[] {
  const f = fold(q);
  if (!f) return GLOSSARY;
  const hit = (t: GlossaryTerm) => [t.term, ...(t.aka ?? [])].some((x) => fold(x).includes(f));
  const inText = (t: GlossaryTerm) => fold(t.text).includes(f);
  return [...GLOSSARY.filter(hit), ...GLOSSARY.filter((t) => !hit(t) && inText(t))];
}
