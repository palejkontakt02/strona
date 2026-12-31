/**
 * Jedna wyszukiwarka trenera: wiadomości, notatki, ćwiczenia z biblioteki, plany i podopieczni.
 * Dopasowanie jak w bibliotece ćwiczeń (format.ts → fuzzyMatch): fragmenty słów, bez ogonków, drobne literówki.
 * Wynik niesie fragment tekstu do pokazania i zakresy do podświetlenia.
 */
import type { Db } from '../data/db';
import { fuzzyMatch, normalize } from '../format';

export type SearchKind = 'msg' | 'note' | 'ex' | 'plan' | 'person';
export const SEARCH_GROUPS: { kind: SearchKind | 'all'; label: string }[] = [
  { kind: 'all', label: 'Wszystko' },
  { kind: 'msg', label: 'Wiadomości' },
  { kind: 'note', label: 'Notatki' },
  { kind: 'ex', label: 'Ćwiczenia' },
  { kind: 'plan', label: 'Plany' },
  { kind: 'person', label: 'Osoby' },
];

/** Dokąd prowadzi dotknięcie wyniku. */
export type SearchTarget =
  | { to: 'chat'; clientId: string }
  | { to: 'client'; clientId: string; tab: 'Przegląd' | 'Treningi' | 'Profil' | 'Plan' }
  /** Komentarz do treningu: karta osoby (Treningi) i od razu okno tego treningu, gdzie komentarz widać. */
  | { to: 'session'; clientId: string; sessionId: string }
  | { to: 'exercise'; exerciseId: string }
  | { to: 'plan'; planId: string };

export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  /** Kontekst pod tytułem (np. „Kacper Nowak · 12.12”). */
  sub?: string;
  /** Fragment tekstu z trafieniem (może być pusty, gdy trafienie jest w tytule). */
  snippet: string;
  target: SearchTarget;
  /** Do sortowania: trafienie w tytule wyżej, potem nowsze. */
  score: number;
  at?: string;
}

/** Litery bez ogonków znak po znaku, z mapą pozycji do oryginału (do podświetlania). */
function fold(text: string): { s: string; map: number[] } {
  let s = '';
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const f = normalize(text[i]);
    for (const ch of f) {
      s += ch;
      map.push(i);
    }
  }
  return { s, map };
}

const words = (query: string) => normalize(query.trim()).split(/\s+/).filter(Boolean);

/** Zakresy [od, do) w oryginalnym tekście, gdzie występują słowa zapytania (bez ogonków; literówka — początek słowa). */
export function matchRanges(text: string, query: string): [number, number][] {
  const { s, map } = fold(text);
  const out: [number, number][] = [];
  for (const w of words(query)) {
    let found = false;
    let i = s.indexOf(w);
    while (i >= 0) {
      found = true;
      out.push([map[i], map[i + w.length - 1] + 1]);
      i = s.indexOf(w, i + w.length);
    }
    // literówka: podświetl słowo zaczynające się od tych samych 3 liter
    if (!found && w.length >= 4) {
      const re = new RegExp(`(^|[^a-z0-9])(${w.slice(0, 3).replace(/[^a-z0-9]/g, '')}[a-z0-9]*)`, 'g');
      for (const m of s.matchAll(re)) {
        const at = (m.index ?? 0) + m[1].length;
        out.push([map[at], map[at + m[2].length - 1] + 1]);
      }
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  // scalanie nakładających się
  const merged: [number, number][] = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

/** Tekst podzielony na kawałki zwykłe / podświetlone. */
export function highlight(text: string, query: string): { t: string; hit: boolean }[] {
  const rs = matchRanges(text, query);
  if (!rs.length) return [{ t: text, hit: false }];
  const out: { t: string; hit: boolean }[] = [];
  let pos = 0;
  for (const [a, b] of rs) {
    if (a > pos) out.push({ t: text.slice(pos, a), hit: false });
    out.push({ t: text.slice(a, b), hit: true });
    pos = b;
  }
  if (pos < text.length) out.push({ t: text.slice(pos), hit: false });
  return out;
}

/** Fragment ok. `len` znaków wokół pierwszego trafienia (z wielokropkami). */
export function snippet(text: string, query: string, len = 110): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= len) return flat;
  const first = matchRanges(flat, query)[0]?.[0] ?? 0;
  let start = Math.max(0, first - Math.floor(len / 3));
  // początek od pełnego słowa
  if (start > 0) {
    const sp = flat.indexOf(' ', start);
    if (sp >= 0 && sp < first) start = sp + 1;
  }
  const end = Math.min(flat.length, start + len);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}

const dm = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '');

/** Wszystkie trafienia, posortowane: najpierw trafienie w tytule, potem najnowsze. Puste zapytanie (< 2 znaki) — brak wyników. */
export function searchAll(db: Db, query: string, limitPerKind = 50): SearchHit[] {
  const q = query.trim();
  if (normalize(q).replace(/\s+/g, '').length < 2) return [];
  const hits: SearchHit[] = [];
  const name = new Map(db.clients.map((c) => [c.id, c.name]));
  const push = (h: Omit<SearchHit, 'score'>, titleHit = fuzzyMatch(h.title, q)) => hits.push({ ...h, score: titleHit ? 1 : 0 });

  // osoby
  for (const c of db.clients) {
    const info = [c.goal, c.sport, c.position, c.phone, c.email, c.level].filter(Boolean).join(' · ');
    const digits = q.replace(/\D/g, '');
    if (fuzzyMatch(`${c.name} · ${info}`, q) || (digits.length >= 4 && (c.phone ?? '').replace(/\D/g, '').includes(digits)))
      push({ kind: 'person', id: `p-${c.id}`, title: c.name, sub: c.status === 'aktywny' ? 'podopieczny' : c.status, snippet: fuzzyMatch(c.name, q) ? [c.goal, c.sport].filter(Boolean).join(' · ') : snippet(info, q), target: { to: 'client', clientId: c.id, tab: 'Przegląd' } });
  }

  // wiadomości (od podopiecznego i odpowiedzi trenera)
  for (const c of db.clients) {
    for (const n of c.inbox ?? []) {
      if (n.hidden || n.textAuto || !fuzzyMatch(n.text, q)) continue;
      push({ kind: 'msg', id: `m-${n.id}`, title: c.name, sub: `od ${c.name.split(' ')[0]} · ${dm(n.at)}`, snippet: snippet(n.text, q), at: n.at, target: { to: 'chat', clientId: c.id } }, false);
    }
    for (const r of c.replies ?? []) {
      if (r.textAuto || !fuzzyMatch(r.text, q)) continue;
      push({ kind: 'msg', id: `r-${r.id}`, title: c.name, sub: `Ty · ${dm(r.at)}`, snippet: snippet(r.text, q), at: r.at, target: { to: 'chat', clientId: c.id } }, false);
    }
  }

  // notatki trenera: prywatne, z wizyt, w profilu, komentarze do treningów
  for (const tn of db.trainer_notes) {
    const who = name.get(tn.clientId);
    if (!who) continue;
    if (tn.notes && fuzzyMatch(tn.notes, q)) push({ kind: 'note', id: `n-${tn.id}`, title: who, sub: 'notatka prywatna', snippet: snippet(tn.notes, q), target: { to: 'client', clientId: tn.clientId, tab: 'Przegląd' } }, false);
    for (const v of tn.visits ?? []) {
      if (fuzzyMatch(v.text, q)) push({ kind: 'note', id: `v-${v.id}`, title: who, sub: `notatka z wizyty · ${dm(v.date)}`, snippet: snippet(v.text, q), at: v.date, target: { to: 'client', clientId: tn.clientId, tab: 'Profil' } }, false);
    }
  }
  for (const c of db.clients) {
    if (c.notes && fuzzyMatch(c.notes, q)) push({ kind: 'note', id: `cn-${c.id}`, title: c.name, sub: 'uwagi w profilu', snippet: snippet(c.notes, q), target: { to: 'client', clientId: c.id, tab: 'Przegląd' } }, false);
  }
  for (const s of db.sessions) {
    const who = name.get(s.clientId);
    if (!who || !s.coachNote || !fuzzyMatch(s.coachNote, q)) continue;
    push({ kind: 'note', id: `s-${s.id}`, title: who, sub: `komentarz do treningu · ${s.workoutName || 'trening'} · ${dm(s.date)}`, snippet: snippet(s.coachNote, q), at: s.date, target: { to: 'session', clientId: s.clientId, sessionId: s.id } }, false);
  }

  // ćwiczenia z biblioteki
  for (const e of db.library) {
    const hay = [e.name, ...(e.aka ?? []), ...(e.muscles ?? []), e.cat, e.cues].filter(Boolean).join(' · ');
    if (!fuzzyMatch(hay, q)) continue;
    push({ kind: 'ex', id: `e-${e.id}`, title: e.name, sub: [e.cat, ...(e.muscles ?? []).slice(0, 2)].filter(Boolean).join(' · '), snippet: fuzzyMatch(e.name, q) ? '' : snippet(hay, q), target: { to: 'exercise', exerciseId: e.id } });
  }

  // plany: nazwa, notatki, jednostki i ćwiczenia w nich
  for (const p of db.plans) {
    const who = name.get(p.clientId);
    const inner = p.weeks.flatMap((w) => w.workouts.flatMap((k) => [k.name, ...k.exercises.map((x) => x.name)])).filter(Boolean);
    const found = fuzzyMatch(p.name, q) ? '' : [p.notes ?? '', ...inner].find((t) => t && fuzzyMatch(t, q));
    if (found === undefined) continue;
    push({ kind: 'plan', id: `pl-${p.id}`, title: p.name, sub: p.template ? 'szablon' : [who, p.active ? 'aktywny' : p.extra ? 'treningi dodatkowe' : 'plan'].filter(Boolean).join(' · '), snippet: found ? snippet(found, q) : '', target: { to: 'plan', planId: p.id } });
  }

  const byKind = new Map<SearchKind, number>();
  return hits
    .sort((a, b) => b.score - a.score || (b.at ?? '').localeCompare(a.at ?? '') || a.title.localeCompare(b.title, 'pl'))
    .filter((h) => {
      const n = (byKind.get(h.kind) ?? 0) + 1;
      byKind.set(h.kind, n);
      return n <= limitPerKind;
    });
}

/** Liczniki do zakładek (Wszystko + każda grupa). */
export function countByKind(hits: SearchHit[]): Record<SearchKind | 'all', number> {
  const out: Record<SearchKind | 'all', number> = { all: hits.length, msg: 0, note: 0, ex: 0, plan: 0, person: 0 };
  for (const h of hits) out[h.kind]++;
  return out;
}
