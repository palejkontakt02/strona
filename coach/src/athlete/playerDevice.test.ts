import { afterEach, describe, expect, it, vi } from 'vitest';
import { restSoundOn, setAudioMode, setRestSound } from './playerDevice';

describe('dźwięk w odtwarzaczu nie przerywa muzyki z innych aplikacji', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('sygnał przy zablokowanym ekranie jest domyślnie wyłączony i zapamiętuje wybór', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    expect(restSoundOn()).toBe(false);
    setRestSound(true);
    expect(restSoundOn()).toBe(true);
    setRestSound(false);
    expect(restSoundOn()).toBe(false);
  });
  it('tryb „mix” ustawia sesję audio „ambient” (miesza się z muzyką), „playback” ją przerywa, „auto” przywraca system', () => {
    const nav = { audioSession: { type: 'auto' } };
    vi.stubGlobal('navigator', nav);
    setAudioMode('mix');
    expect(nav.audioSession.type).toBe('ambient');
    setAudioMode('playback');
    expect(nav.audioSession.type).toBe('playback');
    setAudioMode('auto');
    expect(nav.audioSession.type).toBe('auto');
  });
  it('bez API audioSession nic się nie dzieje', () => {
    vi.stubGlobal('navigator', {});
    expect(() => setAudioMode('mix')).not.toThrow();
  });
});
