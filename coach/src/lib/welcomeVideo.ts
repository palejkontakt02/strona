/**
 * Wideo powitalne od trenera (Mój profil → „Wideo powitalne”, trainer_profile.data.welcomeVideo).
 * Tylko odnośnik: YouTube, Vimeo albo bezpośredni plik wideo (https, .mp4 / .webm / .mov).
 * Odtwarzacz osadzamy wyłącznie z adresów zbudowanych tutaj (youtube-nocookie.com, player.vimeo.com),
 * nigdy z adresu wklejonego wprost. Testy: welcomeVideo.test.ts.
 */

export interface WelcomeVideo {
  url: string;
  /** Krótki dopisek pod filmem, np. „Kilka słów, jak będziemy pracować”. */
  note?: string;
}

export type ParsedVideo =
  | { kind: 'youtube'; id: string; embed: string }
  | { kind: 'vimeo'; id: string; embed: string }
  | { kind: 'file'; src: string };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** Rozpoznaje odnośnik do filmu. null = nieobsługiwany adres. */
export function parseVideoLink(raw: string | undefined | null): ParsedVideo | null {
  const s = (raw ?? '').trim();
  if (!s || s.length > 500) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  const yt = (id: string | null | undefined): ParsedVideo | null =>
    id && YT_ID.test(id) ? { kind: 'youtube', id, embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1` } : null;
  if (host === 'youtu.be') return yt(u.pathname.split('/')[1]);
  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    if (u.pathname === '/watch') return yt(u.searchParams.get('v'));
    const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
    return yt(m?.[1]);
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    // vimeo.com/123456789, vimeo.com/123456789/abcdef (film niepubliczny z kluczem), player.vimeo.com/video/123
    const m = u.pathname.match(/^\/(?:video\/)?(\d{6,12})(?:\/([0-9a-f]{6,20}))?/i);
    if (!m) return null;
    const hash = m[2] ?? u.searchParams.get('h');
    const h = hash && /^[0-9a-f]{6,20}$/i.test(hash) ? `&h=${hash}` : '';
    return { kind: 'vimeo', id: m[1], embed: `https://player.vimeo.com/video/${m[1]}?dnt=1${h}` };
  }
  if (u.protocol === 'https:' && /\.(mp4|m4v|webm|mov)$/i.test(u.pathname)) return { kind: 'file', src: u.href };
  return null;
}

/** Komunikat w formularzu profilu (null = w porządku albo puste pole). */
export function videoLinkProblem(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  return parseVideoLink(raw) ? null : 'Wklej link do filmu z YouTube albo Vimeo (albo bezpośredni link https do pliku .mp4).';
}

/** Porządkowanie zapisu (profil z bazy / formularza). */
export function normalizeWelcome(raw: unknown): WelcomeVideo | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const url = typeof r.url === 'string' ? r.url.trim().slice(0, 500) : '';
  if (!parseVideoLink(url)) return undefined;
  const note = typeof r.note === 'string' && r.note.trim() ? r.note.trim().slice(0, 200) : undefined;
  return { url, ...(note ? { note } : {}) };
}

/** Klucz „obejrzane” na urządzeniu podopiecznego: nowy film od trenera pokazuje się znowu. */
export const welcomeSeenKey = (clientId: string, v: WelcomeVideo) => {
  const p = parseVideoLink(v.url);
  const id = !p ? v.url : p.kind === 'file' ? p.src : `${p.kind}:${p.id}`;
  return `fitowa-welcome-seen:${clientId}:${id}`;
};

/** Karta na Dziś: film jest, podopieczny go nie obejrzał (i nie zamknął). */
export function welcomeOnToday(v: WelcomeVideo | undefined, seen: boolean): boolean {
  return !!v && !!parseVideoLink(v.url) && !seen;
}

/** „Powitanie od Sebastiana” — imię trenera w dopełniaczu (proste końcówki). */
export function welcomeTitle(trainerName: string | undefined): string {
  const first = (trainerName ?? '').trim().split(/\s+/)[0] ?? '';
  if (!first) return 'Powitanie od trenera';
  const gen = /ia$/i.test(first)
    ? first.replace(/a$/i, '')
    : /a$/i.test(first)
      ? first.replace(/a$/i, 'y').replace(/([gk])y$/i, '$1i')
      : /ek$/i.test(first)
        ? first.replace(/ek$/i, 'ka')
        : /eł$/i.test(first)
          ? first.replace(/eł$/i, 'ła')
          : /[^aeiouyąęó]$/i.test(first)
            ? `${first}a`
            : first;
  return `Powitanie od ${gen}`;
}
