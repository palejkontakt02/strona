import type { WorkHours } from './freeSlots';

/*
 * Godziny pracy osobno dla każdego dnia tygodnia, z przerwą w środku albo bez. Zapis siedzi w tych samych
 * „Godzinach pracy” profilu (pole `week`), więc kalendarz, wolne terminy, obłożenie i podpowiedzi czytają jedno źródło.
 */

export type WorkSpan = { from: string; to: string };
/** Klucz „1” (poniedziałek) – „7” (niedziela); brak klucza = dzień wolny. */
export type WorkWeek = Record<string, WorkSpan[]>;

/** Ile zakresów może mieć jeden dzień (dwie przerwy). */
export const MAX_SPANS = 3;
export const DAY_KEYS = ['1', '2', '3', '4', '5', '6', '7'] as const;
export const DAY_SHORT = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
export const DAY_FULL = ['Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'];

const isTime = (x: unknown): x is string => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** „06:00” → „6:00”. */
export const clock = (t: string) => t.replace(/^0(\d)/, '$1');
/** „06:00” → „6”, „06:30” → „6:30”. */
const short = (t: string) => clock(t).replace(/:00$/, '');

/** Porządkuje zapis z bazy: złe godziny znikają, zakresy są po kolei i nie zachodzą na siebie. Nic sensownego = undefined. */
export function cleanWeek(raw: unknown): WorkWeek | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: WorkWeek = {};
  for (const k of DAY_KEYS) {
    if (!Array.isArray(r[k])) continue;
    const spans = (r[k] as Partial<WorkSpan>[])
      .filter((s): s is WorkSpan => !!s && isTime(s.from) && isTime(s.to) && s.to > s.from)
      .map((s) => ({ from: s.from, to: s.to }))
      .sort((a, b) => a.from.localeCompare(b.from));
    const ok: WorkSpan[] = [];
    for (const s of spans) {
      const last = ok[ok.length - 1];
      if (last && s.from <= last.to) last.to = s.to > last.to ? s.to : last.to;
      else if (ok.length < MAX_SPANS) ok.push(s);
    }
    if (ok.length) out[k] = ok;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Tydzień jako „Godziny pracy” profilu: z dopisanym skrótem od–do i listą dni (dla miejsc, które czytają tylko skrót). */
export function withWeek(week: WorkWeek | undefined): WorkHours | undefined {
  const w = cleanWeek(week);
  if (!w) return undefined;
  const all = Object.values(w).flat();
  return {
    from: all.map((s) => s.from).sort()[0],
    to: all.map((s) => s.to).sort()[all.length - 1],
    days: Object.keys(w).map(Number).sort(),
    week: w,
  };
}

/** Punkt startu edycji: własny tydzień albo dzisiejsze „tak samo codziennie” rozpisane na dni. */
export function weekOf(wh: WorkHours | undefined | null): WorkWeek {
  if (wh?.week) return cleanWeek(wh.week) ?? {};
  if (!wh) return {};
  return cleanWeek(Object.fromEntries(wh.days.map((d) => [String(d), [{ from: wh.from, to: wh.to }]]))) ?? {};
}

/** Czy wszystkie dni pracy mają te same godziny, bez przerw (wtedy wystarcza zwykły zapis od–do). */
export function sameEveryDay(week: WorkWeek): boolean {
  const days = Object.values(week);
  return days.every((d) => d.length === 1 && d[0].from === days[0][0].from && d[0].to === days[0][0].to);
}

/** Minuty pracy w całym tygodniu. */
export const weekMinutes = (week: WorkWeek) => Object.values(week).flat().reduce((a, s) => a + mins(s.to) - mins(s.from), 0);

/** 2460 → „41 godz.”, 2490 → „41 godz. 30 min”. */
export function hoursLabel(min: number): string {
  const h = Math.floor(min / 60);
  return `${h} godz.${min % 60 ? ` ${min % 60} min` : ''}`;
}

/** „6–13” */
export const spanLabel = (s: WorkSpan) => `${short(s.from)}–${short(s.to)}`;

/** Dokłada przerwę: dzieli najdłuższy zakres albo dopisuje drugi po ostatnim. null = nie ma już miejsca. */
export function addBreak(spans: WorkSpan[]): WorkSpan[] | null {
  if (spans.length >= MAX_SPANS) return null;
  if (!spans.length) return [{ from: '08:00', to: '16:00' }];
  const i = spans.reduce((best, s, n) => (mins(s.to) - mins(s.from) > mins(spans[best].to) - mins(spans[best].from) ? n : best), 0);
  const s = spans[i];
  const len = mins(s.to) - mins(s.from);
  if (len < 180) return null;
  const mid = Math.round((mins(s.from) + len / 2) / 30) * 30;
  return [...spans.slice(0, i), { from: s.from, to: time(mid - 30) }, { from: time(mid + 30), to: s.to }, ...spans.slice(i + 1)];
}

/** Co jest nie tak z godzinami dnia (po polsku), albo null. */
export function dayProblem(spans: WorkSpan[]): string | null {
  for (const [i, s] of spans.entries()) {
    if (!isTime(s.from) || !isTime(s.to)) return 'Wpisz obie godziny.';
    if (s.to <= s.from) return 'Godzina „do” musi być później niż „od”.';
    if (i > 0 && s.from <= spans[i - 1].to) return 'Druga część dnia musi się zaczynać po przerwie.';
  }
  return null;
}

/** Pierwszy kłopot w całym tygodniu, z nazwą dnia; pusty tydzień też jest kłopotem. */
export function weekProblem(week: WorkWeek): string | null {
  if (!DAY_KEYS.some((k) => week[k]?.length)) return 'ustaw godziny przynajmniej w jednym dniu.';
  for (const [i, k] of DAY_KEYS.entries()) {
    const p = dayProblem(week[k] ?? []);
    if (p) return `${DAY_FULL[i].toLowerCase()}. ${p}`;
  }
  return null;
}

/** „pn 6:00–13:00, wt 6:00–10:00 i 15:00–20:00”; takie same sąsiednie dni razem: „czw–pt 7:00–15:00”. */
export function weekLine(week: WorkWeek): string {
  const names = ['pn', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'];
  const txt = (k: string) => (week[k] ?? []).map((s) => `${clock(s.from)}–${clock(s.to)}`).join(' i ');
  const out: { from: number; to: number; t: string }[] = [];
  DAY_KEYS.forEach((k, i) => {
    const t = txt(k);
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.to === i - 1 && last.t === t) last.to = i;
    else out.push({ from: i, to: i, t });
  });
  return out.map((g) => `${names[g.from]}${g.to > g.from ? `${g.to - g.from === 1 ? ', ' : '–'}${names[g.to]}` : ''} ${g.t}`).join(', ');
}

/** Oś godzin rysunku (pełne godziny): zwykle 6–22, szerzej, gdy ktoś pracuje wcześniej albo później. */
export function weekAxis(week: WorkWeek): { from: number; to: number } {
  const all = Object.values(week).flat();
  return {
    from: Math.min(6, ...all.map((s) => Math.floor(mins(s.from) / 60))),
    to: Math.max(22, ...all.map((s) => Math.ceil(mins(s.to) / 60))),
  };
}

/** Położenie zakresu na osi, w procentach. */
export function spanPos(s: WorkSpan, axis: { from: number; to: number }): { left: number; width: number } {
  const len = (axis.to - axis.from) * 60;
  return { left: ((mins(s.from) - axis.from * 60) / len) * 100, width: ((mins(s.to) - mins(s.from)) / len) * 100 };
}
