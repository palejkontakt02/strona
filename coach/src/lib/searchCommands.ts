/**
 * Wyszukiwarka, która rozumie polecenia: „wpłata Marta 200”, „wizyta Kacper jutro 18”, „notatka Paweł plecy ok”,
 * „waga Ola 64,5”, „plan Kacper”. Rozpoznaje rodzaj akcji, osobę (imię albo nazwisko, bez ogonków, z odmianą),
 * kwotę, dzień i godzinę. Nic nie zapisuje: zwraca gotową akcję do zatwierdzenia.
 */
import type { Appointment, Client, ISODate, Payment } from '../domain';
import { normalize } from '../format';
import { addDays, daysBetween, toMinutes, weekStart } from './dates';

export type CommandKind = 'payment' | 'appt' | 'note' | 'weight' | 'plan';

export interface Command {
  kind: CommandKind;
  /** Pasujące osoby: jedna = gotowe, kilka = aplikacja pyta, o którą chodzi. */
  clients: Client[];
  /** Wpłata: kwota w zł. */
  amount?: number;
  /** Wizyta / wpłata: dzień. */
  date?: ISODate;
  /** Wizyta: godzina „18:00”. */
  time?: string;
  /** Notatka: treść. */
  text?: string;
  /** Waga w kg. */
  weight?: number;
  /** Czego brakuje, żeby zapisać (zwykłym językiem); puste = gotowe. */
  missing: string[];
}

const KEYWORDS: [CommandKind, RegExp][] = [
  ['payment', /^(wplata|wplac|wplacil|wplacila|zaplata|zaplacil|zaplacila|platnosc|kasa)$/],
  ['appt', /^(wizyta|wizyte|umow|trening|termin|spotkanie)$/],
  ['note', /^(notatka|notatke|note|zanotuj|zapisz)$/],
  ['weight', /^(waga|wage|wazy|masa)$/],
  ['plan', /^(plan|plany)$/],
];

export const COMMAND_EXAMPLES = ['wpłata Marta 200', 'wizyta Kacper jutro 18', 'notatka Paweł plecy ok', 'waga Ola 64,5', 'plan Kacper'];

const DOW: [RegExp, number][] = [
  [/^(pon|poniedzialek|poniedzialku)$/, 1],
  [/^(wt|wtorek|wtorku)$/, 2],
  [/^(sr|sroda|srode)$/, 3],
  [/^(czw|czwartek|czwartku)$/, 4],
  [/^(pt|piatek|piatku)$/, 5],
  [/^(sob|sobota|sobote)$/, 6],
  [/^(nd|niedz|niedziela|niedziele)$/, 7],
];
const FILLER = /^(o|na|w|we|dla|od|zl|zlotych|pln|kg|godz|godzina|godzinie|dnia|u|z|ze|do)$/;

/** Słowo pasuje do części imienia / nazwiska: ten sam początek, z tolerancją na odmianę („Marty”, „Kacprowi”, „Pawła”). */
export function nameMatches(word: string, part: string): boolean {
  const w = normalize(word);
  const p = normalize(part);
  if (w.length < 2 || p.length < 2) return false;
  if (p.startsWith(w) || w === p) return w.length >= Math.min(3, p.length);
  // odmiana: wspólny rdzeń (bez 1–2 ostatnich liter imienia), słowo niewiele dłuższe od imienia
  const stem = p.slice(0, Math.max(3, p.length - 2));
  if (w.startsWith(stem) && w.length <= p.length + 3) return true;
  // „Paweł” → „Pawła”, „Kacper” → „Kacpra”: ruchome „e” w ostatniej sylabie
  const noE = p.replace(/e([a-z])$/, '$1');
  return noE !== p && w.startsWith(noE) && w.length <= noE.length + 3;
}

function matchClients(words: string[], clients: Client[]): { found: Client[]; used: Set<number> } {
  const used = new Set<number>();
  let found: Client[] = [];
  const score = new Map<string, number>();
  words.forEach((w, i) => {
    if (/\d/.test(w)) return;
    const hit = clients.filter((c) => c.name.split(/\s+/).some((p) => nameMatches(w, p)));
    if (!hit.length) return;
    used.add(i);
    for (const c of hit) score.set(c.id, (score.get(c.id) ?? 0) + 1);
  });
  if (score.size) {
    const best = Math.max(...score.values());
    found = clients.filter((c) => score.get(c.id) === best);
    // pełne trafienie w imię albo nazwisko ma pierwszeństwo przed samym początkiem („Ola” przed „Olaf”)
    const exact = found.filter((c) => words.some((w) => c.name.split(/\s+/).some((p) => normalize(p) === normalize(w))));
    if (exact.length) found = exact;
    found = [...found].sort((a, b) => Number(b.status === 'aktywny') - Number(a.status === 'aktywny') || a.name.localeCompare(b.name, 'pl'));
  }
  return { found, used };
}

const parseNum = (w: string) => (/^\d{1,5}([.,]\d{1,2})?$/.test(w) ? parseFloat(w.replace(',', '.')) : null);

/** Zapis wyglądający na datę („12.01”, „12/01/2027”). */
const DATE_LIKE = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?$/;

/** `nearest` (wpłaty): data bez roku to najbliższa taka data, także wstecz („30.12” wpisane 1 stycznia to wczorajszy grudzień). */
function parseDay(w: string, today: ISODate, nearest = false): ISODate | null {
  if (/^(dzis|dzisiaj)$/.test(w)) return today;
  if (w === 'jutro') return addDays(today, 1);
  if (w === 'pojutrze') return addDays(today, 2);
  if (w === 'wczoraj') return addDays(today, -1);
  for (const [re, d] of DOW)
    if (re.test(w)) {
      // najbliższy taki dzień tygodnia od dziś (dziś też się liczy)
      const mon = weekStart(today);
      const cand = addDays(mon, d - 1);
      return cand >= today ? cand : addDays(cand, 7);
    }
  const m = w.match(DATE_LIKE);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return null;
    const y = m[3] ? Number(m[3]) : Number(today.slice(0, 4));
    const iso = (yy: number) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    // 30.02, 31.04, 29.02 poza rokiem przestępnym: takiego dnia nie ma
    const ok = (d: string) => addDays(d, 0) === d;
    if (m[3]) return ok(iso(y)) ? iso(y) : null;
    if (nearest) return [iso(y - 1), iso(y), iso(y + 1)].filter(ok).sort((a, b) => Math.abs(daysBetween(a, today)) - Math.abs(daysBetween(b, today)))[0] ?? null;
    const d = iso(y) < addDays(today, -60) ? iso(y + 1) : iso(y);
    return ok(d) ? d : null;
  }
  return null;
}

function parseTime(w: string): string | null {
  const m = w.match(/^(\d{1,2})(?:[:.](\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h < 5 || h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Rozpoznanie polecenia; tekst bez słowa kluczowego na początku — null (zwykłe szukanie). */
export function parseCommand(query: string, clients: Client[], today: ISODate): Command | null {
  const raw = query.trim().split(/\s+/).filter(Boolean);
  if (raw.length < 1) return null;
  const head = normalize(raw[0]).replace(/[:,]$/, '');
  const kind = KEYWORDS.find(([, re]) => re.test(head))?.[0];
  if (!kind || raw.length < 2) return null;
  const rest = raw.slice(1);
  const norm = rest.map((w) => normalize(w).replace(/^[,;]+|[,;]+$/g, ''));
  const { found, used } = matchClients(norm, clients);
  const cmd: Command = { kind, clients: found, missing: [] };
  if (!found.length) cmd.missing.push('osoba (imię albo nazwisko podopiecznego)');

  if (kind === 'note') {
    // treść = wszystko poza imieniem / nazwiskiem na początku
    let start = 0;
    while (used.has(start)) start++;
    cmd.text = rest.slice(start).join(' ').trim();
    if (!cmd.text) cmd.missing.push('treść notatki');
    return cmd;
  }
  if (kind === 'plan') return cmd;

  const left = norm.map((w, i) => ({ w, i })).filter(({ w, i }) => !used.has(i) && !FILLER.test(w));
  if (kind === 'weight') {
    const v = left.map(({ w }) => parseNum(w)).find((x) => x != null && x >= 25 && x <= 300);
    if (v != null) cmd.weight = v;
    else cmd.missing.push('waga w kg, np. 64,5');
    cmd.date = today;
    return cmd;
  }
  // „12.01” bywa datą albo liczbą (kwota 12,01 / godzina 12:01): datą jest wtedy, gdy obok jest druga liczba
  const dotted = (w: string) => /^\d{1,2}\.\d{2}$/.test(w);
  const others = (w: string) => left.some((x) => x.w !== w && (kind === 'payment' ? parseNum(x.w) != null : parseTime(x.w) != null));
  let badDate = false;
  for (const { w } of left) {
    const d = parseDay(w, today, kind === 'payment');
    // data, której nie ma w kalendarzu: pytamy o dzień zamiast po cichu wpisać dzisiejszy
    if (!d && !cmd.date && DATE_LIKE.test(w) && (!dotted(w) || others(w)) && (kind === 'payment' || !parseTime(w))) {
      badDate = true;
      continue;
    }
    if (d && !cmd.date && (!dotted(w) || others(w))) {
      cmd.date = d;
      continue;
    }
    if (kind === 'payment') {
      const v = parseNum(w);
      if (v != null && v > 0 && cmd.amount == null) cmd.amount = v;
    } else {
      const t = parseTime(w);
      if (t && !cmd.time) cmd.time = t;
    }
  }
  if (badDate && !cmd.date) cmd.missing.push('poprawny dzień (takiej daty nie ma w kalendarzu)');
  if (kind === 'payment') {
    if (cmd.amount == null) cmd.missing.push('kwota, np. 200');
    if (!badDate) cmd.date ??= today;
  } else {
    if (!badDate) cmd.date ??= today;
    if (!cmd.time) cmd.missing.push('godzina, np. 18');
  }
  return cmd;
}

/** Wizyta nachodząca na podany termin (inna niż odwołana); brak — termin wolny. */
export function slotClash(appts: Appointment[], date: ISODate, time: string, duration = 60): Appointment | undefined {
  const a = toMinutes(time);
  return appts.find((x) => x.date === date && x.status !== 'cancel' && x.time && toMinutes(x.time) < a + duration && a < toMinutes(x.time) + (x.duration ?? 60));
}

/** Nieopłacona pozycja podopiecznego na dokładnie tę kwotę (najstarsza) — wpłata ją opłaca zamiast tworzyć nową. */
export function dueMatch(client: Client, amount: number): Payment | undefined {
  return [...client.payments].filter((p) => p.status === 'due' && Math.abs(p.amount - amount) < 0.005).sort((a, b) => a.date.localeCompare(b.date))[0];
}
