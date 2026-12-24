import { describe, expect, it } from 'vitest';
import { normalizeWelcome, parseVideoLink, videoLinkProblem, welcomeOnToday, welcomeSeenKey, welcomeTitle } from './welcomeVideo';

describe('parseVideoLink', () => {
  it('YouTube: watch, youtu.be, shorts, embed', () => {
    const want = { kind: 'youtube', id: 'dQw4w9WgXcQ', embed: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1' };
    expect(parseVideoLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s')).toEqual(want);
    expect(parseVideoLink('youtu.be/dQw4w9WgXcQ?si=abc')).toEqual(want);
    expect(parseVideoLink('https://youtube.com/shorts/dQw4w9WgXcQ')).toEqual(want);
    expect(parseVideoLink('https://m.youtube.com/embed/dQw4w9WgXcQ')).toEqual(want);
  });
  it('Vimeo: publiczny i z kluczem', () => {
    expect(parseVideoLink('https://vimeo.com/123456789')).toEqual({ kind: 'vimeo', id: '123456789', embed: 'https://player.vimeo.com/video/123456789?dnt=1' });
    expect(parseVideoLink('https://vimeo.com/123456789/abcdef1234')?.kind).toBe('vimeo');
    expect((parseVideoLink('https://vimeo.com/123456789/abcdef1234') as { embed: string }).embed).toContain('&h=abcdef1234');
  });
  it('plik wideo tylko przez https', () => {
    expect(parseVideoLink('https://example.com/film.mp4')).toEqual({ kind: 'file', src: 'https://example.com/film.mp4' });
    expect(parseVideoLink('http://example.com/film.mp4')).toBeNull();
  });
  it('odrzuca inne adresy i złe id', () => {
    expect(parseVideoLink('javascript:alert(1)')).toBeNull();
    expect(parseVideoLink('https://example.com/strona')).toBeNull();
    expect(parseVideoLink('https://youtube.com/watch?v=za-krotkie')).toBeNull();
    expect(parseVideoLink('https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseVideoLink('')).toBeNull();
  });
});

describe('zapis i karta na Dziś', () => {
  it('normalizeWelcome', () => {
    expect(normalizeWelcome({ url: ' https://youtu.be/dQw4w9WgXcQ ', note: '  Cześć! ' })).toEqual({ url: 'https://youtu.be/dQw4w9WgXcQ', note: 'Cześć!' });
    expect(normalizeWelcome({ url: 'https://example.com' })).toBeUndefined();
    expect(normalizeWelcome('x')).toBeUndefined();
  });
  it('komunikat formularza', () => {
    expect(videoLinkProblem('')).toBeNull();
    expect(videoLinkProblem('https://youtu.be/dQw4w9WgXcQ')).toBeNull();
    expect(videoLinkProblem('abc')).toMatch(/YouTube/);
  });
  it('obejrzane znika, nowy film wraca', () => {
    const v = { url: 'https://youtu.be/dQw4w9WgXcQ' };
    expect(welcomeOnToday(v, false)).toBe(true);
    expect(welcomeOnToday(v, true)).toBe(false);
    expect(welcomeOnToday(undefined, false)).toBe(false);
    expect(welcomeSeenKey('c1', v)).toBe(welcomeSeenKey('c1', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }));
    expect(welcomeSeenKey('c1', v)).not.toBe(welcomeSeenKey('c1', { url: 'https://vimeo.com/123456789' }));
  });
  it('tytuł z imieniem trenera', () => {
    expect(welcomeTitle('Sebastian Palej')).toBe('Powitanie od Sebastiana');
    expect(welcomeTitle('Anna Kowalska')).toBe('Powitanie od Anny');
    expect(welcomeTitle('Kinga')).toBe('Powitanie od Kingi');
    expect(welcomeTitle('Marek')).toBe('Powitanie od Marka');
    expect(welcomeTitle('Paweł')).toBe('Powitanie od Pawła');
    expect(welcomeTitle('Kasia')).toBe('Powitanie od Kasi');
    expect(welcomeTitle(undefined)).toBe('Powitanie od trenera');
  });
});
