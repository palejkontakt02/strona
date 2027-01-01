import { videoUrl } from './videos';

/**
 * Nagranie pobrane do pamięci i otwarte jako blob. Klatkę z takiego filmu wolno narysować i zapisać jako obrazek
 * (film z podpisanego adresu „brudzi” płótno: canvas tainted), a przewijanie działa płynnie także na iPhonie.
 */
export async function videoBlobUrl(ref: string, signal?: AbortSignal): Promise<string> {
  const url = await videoUrl(ref);
  if (url.startsWith('blob:')) return url;
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error('Nie udało się pobrać nagrania.');
  return URL.createObjectURL(await r.blob());
}

/** Film gotowy do przewijania: nagrania z przeglądarki (WebM) nie mają długości, dopóki nie dojdzie się do końca. */
export function fixDuration(v: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(v.duration)) return Promise.resolve(v.duration);
  return new Promise((done) => {
    const ok = () => {
      if (!Number.isFinite(v.duration)) return;
      v.removeEventListener('durationchange', ok);
      v.currentTime = 0;
      done(v.duration);
    };
    v.addEventListener('durationchange', ok);
    v.currentTime = 1e7;
  });
}

/**
 * Przewijanie bez zacinania: w trakcie jednego przewinięcia zapamiętuje tylko ostatnie życzenie (Safari na iPhonie
 * gubi klatki, gdy kolejne przewinięcie przyjdzie przed „seeked”).
 */
export function seeker(v: HTMLVideoElement): (t: number) => void {
  let want: number | null = null;
  const go = () => {
    if (want == null || v.seeking) return;
    const t = want;
    want = null;
    if (Math.abs(v.currentTime - t) > 0.01) v.currentTime = t;
  };
  v.addEventListener('seeked', go);
  return (t) => {
    want = Math.max(0, t);
    go();
  };
}
