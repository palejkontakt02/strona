import { useEffect } from 'react';
import { BEEP_SEC, buildRestWav } from '../lib/restWav';

/**
 * Urządzenie w trakcie treningu: ekran nie gaśnie (Wake Lock), a koniec przerwy słychać przy
 * zablokowanym telefonie (element <audio> z plikiem „cisza + sygnał”, Media Session na ekranie blokady).
 * Wszystko z bezpiecznym brakiem działania, gdy przeglądarka nie ma danego API.
 */

type Sentinel = { release: () => Promise<void>; released?: boolean };
type WakeNav = Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } };

/** Ekran nie gaśnie, dopóki `active`; po powrocie do aplikacji blokada jest żądana ponownie (system ją zwalnia). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    const nav = navigator as WakeNav;
    if (!active || !nav.wakeLock) return;
    let lock: Sentinel | null = null;
    let stop = false;
    const req = async () => {
      if (stop || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const l = await nav.wakeLock!.request('screen');
        if (stop) void l.release().catch(() => {});
        else lock = l;
      } catch {
        // odmowa (np. tryb oszczędzania baterii) — ekran zgaśnie normalnie
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') void req();
    };
    void req();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stop = true;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => {});
      lock = null;
    };
  }, [active]);
}

/**
 * Sesja audio telefonu (Safari 16.4+: navigator.audioSession). „ambient” = dźwięki aplikacji mieszają się z muzyką
 * z innych aplikacji (Spotify, Apple Music…) i jej nie zatrzymują; „playback” (domyślne dla <audio>) muzykę przerywa.
 * Brak API (starsze przeglądarki, Android) — nic się nie dzieje, a Android i tak nie przerywa muzyki dźwiękiem Web Audio.
 */
type AudioSessionNav = Navigator & { audioSession?: { type: string } };
export function setAudioMode(mode: 'mix' | 'playback' | 'auto') {
  try {
    const as = (navigator as AudioSessionNav).audioSession;
    if (as) as.type = mode === 'mix' ? 'ambient' : mode;
  } catch {
    // starsza przeglądarka — bez zmian
  }
}
/** W odtwarzaczu treningu: dźwięki aplikacji nie przerywają muzyki; po wyjściu wraca ustawienie systemu. */
export function useMixedAudio() {
  useEffect(() => {
    setAudioMode('mix');
    return () => setAudioMode('auto');
  }, []);
}

const SOUND_KEY = 'fitowa-rest-sound';

/**
 * Sygnał końca przerwy przy zablokowanym ekranie — domyślnie WYŁĄCZONY: żeby zagrał przy zablokowanym telefonie,
 * aplikacja musi „grać” ciszę przez całą przerwę, a to zatrzymuje muzykę z innych aplikacji.
 */
export function restSoundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === '1';
  } catch {
    return false;
  }
}
export function setRestSound(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {
    // bez zapamiętania
  }
  if (!on) stopRestAudio();
}

let el: HTMLAudioElement | null = null;
let url: string | null = null;
/** Koniec przerwy, do której gra obecny plik (ms) i długość ciszy (s). */
let playingEnd = 0;
let silence = 0;

function audioEl(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!el) {
    el = new Audio();
    el.preload = 'auto';
    el.setAttribute('playsinline', '');
  }
  return el;
}

/**
 * Pierwsze dotknięcie w odtwarzaczu „odblokowuje” element audio (iOS pozwala potem grać
 * bez kolejnego gestu, np. z efektu po zaliczeniu serii).
 */
export function primeRestAudio() {
  const a = audioEl();
  if (!a || a.dataset.primed || !restSoundOn()) return;
  a.dataset.primed = '1';
  const blob = new Blob([buildRestWav(0.05, 0).buffer as ArrayBuffer], { type: 'audio/wav' });
  const u = URL.createObjectURL(blob);
  a.src = u;
  a.volume = 0;
  void a
    .play()
    .then(() => a.pause())
    .catch(() => delete a.dataset.primed)
    .finally(() => {
      a.volume = 1;
      URL.revokeObjectURL(u);
    });
}

/** Gra „ciszę do końca przerwy + sygnał”; zwraca false, gdy się nie da (brak API, odmowa autoodtwarzania). */
export function startRestAudio(end: number, info: { title: string; subtitle?: string }, actions: { plus?: () => void; skip?: () => void } = {}): boolean {
  const a = audioEl();
  if (!a || !restSoundOn()) return false;
  const sec = (end - Date.now()) / 1000;
  if (sec < 2) return false;
  if (playingEnd === end && !a.paused) {
    restActions = actions;
    return true;
  }
  stopRestAudio();
  // przyciski ekranu blokady należą do odtwarzacza, którego przerwa gra (w treningu grupowym — konkretnej osoby)
  restActions = actions;
  // świadomie włączony sygnał przy zablokowanym ekranie: sesja „playback” (inaczej system go ucisza)
  setAudioMode('playback');
  silence = sec;
  playingEnd = end;
  url = URL.createObjectURL(new Blob([buildRestWav(sec).buffer as ArrayBuffer], { type: 'audio/wav' }));
  a.src = url;
  a.currentTime = 0;
  a.play().catch(() => {
    playingEnd = 0;
  });
  setMedia(end, info);
  return true;
}

/** Czy sygnał końca przerwy zagra z pliku (wtedy bez dodatkowego piknięcia w aplikacji). */
export function restAudioPlaying(end?: number): boolean {
  // z `end`: plik gra do końca właśnie tej przerwy (w parze plik jest jeden, a przerwy osób mogą się różnić)
  return !!el && !el.paused && playingEnd > 0 && (end == null || playingEnd === end);
}

/**
 * Zatrzymuje dźwięk przerwy. `keepTail` — gdy sygnał końca już gra, niech wybrzmi
 * (przerwa skończyła się sama, nie została pominięta).
 */
export function stopRestAudio(keepTail = false) {
  setAudioMode('mix');
  if (!el) return;
  if (keepTail && !el.paused && el.currentTime >= silence - 0.4 && el.currentTime < silence + BEEP_SEC) {
    const u = url;
    el.onended = () => {
      if (u) URL.revokeObjectURL(u);
      if (el) el.onended = null;
    };
    url = null;
    playingEnd = 0;
    clearMedia();
    return;
  }
  el.onended = null;
  el.pause();
  if (url) URL.revokeObjectURL(url);
  url = null;
  playingEnd = 0;
  el.removeAttribute('src');
  try {
    el.load();
  } catch {
    // nic
  }
  clearMedia();
}

const clock = (t: number) => new Date(t).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * Przyciski na ekranie blokady w trakcie przerwy: „następny” = pomiń przerwę, „poprzedni” = +15 s.
 * (iPhone pokazuje albo parę „poprzedni / następny”, albo przewijanie — dlatego obie funkcje są na tej pierwszej parze,
 * a przewijanie w przód dodatkowo daje +15 s tam, gdzie system je pokazuje.)
 */
let restActions: { plus?: () => void; skip?: () => void } = {};
const MEDIA_ACTIONS = ['pause', 'stop', 'nexttrack', 'previoustrack', 'seekforward'] as const;

/** Ekran blokady: „Przerwa do 14:32:10” + pasek postępu odtwarzania = odliczanie. */
function setMedia(end: number, info: { title: string; subtitle?: string }) {
  const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
  if (!ms || typeof MediaMetadata === 'undefined') return;
  try {
    ms.metadata = new MediaMetadata({ title: `${info.title} do ${clock(end)}`, artist: restActions.skip ? '⏮ +15 s · ⏭ pomiń przerwę' : (info.subtitle ?? ''), album: info.subtitle || 'Fitowa' });
    ms.playbackState = 'playing';
    // „pauza” na ekranie blokady wycisza tylko tę przerwę (odliczanie w aplikacji zostaje)
    ms.setActionHandler('pause', () => stopRestAudio());
    ms.setActionHandler('stop', () => stopRestAudio());
    for (const [name, fn] of [
      ['nexttrack', () => restActions.skip?.()],
      ['previoustrack', () => restActions.plus?.()],
      ['seekforward', () => restActions.plus?.()],
    ] as const) {
      try {
        ms.setActionHandler(name, fn);
      } catch {
        // przeglądarka nie zna tej akcji — zostają pozostałe
      }
    }
  } catch {
    // starsza przeglądarka — bez opisu na ekranie blokady
  }
}
function clearMedia() {
  restActions = {};
  const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
  if (!ms) return;
  try {
    ms.metadata = null;
    ms.playbackState = 'none';
    for (const name of MEDIA_ACTIONS) {
      try {
        ms.setActionHandler(name, null);
      } catch {
        // nic
      }
    }
  } catch {
    // nic
  }
}

/* ---------- koniec przerwy na cały ekran i zapowiedzi głosowe ---------- */

const FLASH_KEY = 'fitowa-rest-flash';
const VOICE_KEY = 'fitowa-voice';

function readFlag(key: string, def: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v == null ? def : v === '1';
  } catch {
    return def;
  }
}
function writeFlag(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // bez zapamiętania
  }
}

/** Pełnoekranowy sygnał końca przerwy — domyślnie włączony. */
export const restFlashOn = () => readFlag(FLASH_KEY, true);
export const setRestFlash = (on: boolean) => writeFlag(FLASH_KEY, on);

/** Zapowiedzi głosowe („Następna seria: …”) — domyślnie wyłączone. */
export const voiceOn = () => readFlag(VOICE_KEY, false);
export function setVoice(on: boolean) {
  writeFlag(VOICE_KEY, on);
  if (!on) {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // nic
    }
  }
}

/** Czy przeglądarka w ogóle ma syntezę mowy. */
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/** Polski głos, jeśli jest (lista głosów bywa pusta przy pierwszym wywołaniu). */
function plVoice(): SpeechSynthesisVoice | undefined {
  try {
    return window.speechSynthesis.getVoices().find((v) => /^pl(-|_|$)/i.test(v.lang));
  } catch {
    return undefined;
  }
}

/**
 * Mówi tekst po polsku (pl-PL), gdy zapowiedzi są włączone. Bez polskiego głosu — język pl-PL i domyślny głos
 * systemu; brak API albo błąd — po cichu nic. Poprzednia zapowiedź jest przerywana.
 */
export function speak(text: string, force = false): boolean {
  if ((!force && !voiceOn()) || !canSpeak() || !text.trim()) return false;
  try {
    const s = window.speechSynthesis;
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'pl-PL';
    const v = plVoice();
    if (v) u.voice = v;
    u.rate = 1;
    u.onerror = () => undefined;
    s.speak(u);
    return true;
  } catch {
    return false;
  }
}

/**
 * Krótkie „stuknięcie” przy zaliczeniu serii: potwierdzenie bez patrzenia na ekran (Android; iOS Safari
 * nie ma `navigator.vibrate`, wtedy nic się nie dzieje). Rekord ma osobny, dłuższy wzór w odtwarzaczu.
 */
export function doneHaptic() {
  try {
    navigator.vibrate?.(35);
  } catch {
    // brak wibracji
  }
}

/* ---------- ustawienia „Podczas treningu”: ekran nie gaśnie, sygnał końca przerwy, odliczanie 3 s ---------- */

const AWAKE_KEY = 'fitowa-keep-awake';
const BUZZ_KEY = 'fitowa-rest-buzz';
const COUNT_KEY = 'fitowa-rest-count3';

/** Ekran nie gaśnie w trakcie treningu — domyślnie włączone. */
export const keepAwakeOn = (): boolean => readFlag(AWAKE_KEY, true);
export const setKeepAwake = (on: boolean) => writeFlag(AWAKE_KEY, on);
/** Wibracja i krótki dźwięk na koniec przerwy (przy otwartej aplikacji) — domyślnie włączone. */
export const restBuzzOn = (): boolean => readFlag(BUZZ_KEY, true);
export const setRestBuzz = (on: boolean) => writeFlag(BUZZ_KEY, on);
/** Krótkie sygnały w ostatnich 3 sekundach przerwy — domyślnie wyłączone. */
export const restCountOn = (): boolean => readFlag(COUNT_KEY, false);
export const setRestCount = (on: boolean) => writeFlag(COUNT_KEY, on);
