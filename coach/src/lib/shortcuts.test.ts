import manifestRaw from '../../public/manifest.webmanifest?raw';
import { describe, expect, it } from 'vitest';
import { GO_ACTIONS, parseGo, withoutGo } from './shortcuts';

const icons = import.meta.glob('../../public/shortcut-*.png');

describe('parametr skrótu ?go=', () => {
  it('rozpoznaje akcje', () => {
    expect(parseGo('?go=start')).toBe('start');
    expect(parseGo('go=waga')).toBe('waga');
    expect(parseGo('?athlete=c1&go=plan')).toBe('plan');
    expect(parseGo('?go=WIADOMOSCI')).toBe('wiadomosci');
    expect(parseGo('?go=wiadomości')).toBe('wiadomosci');
    expect(parseGo('?go=wizyta')).toBe('wizyta');
  });
  it('brak albo nieznana akcja', () => {
    expect(parseGo('')).toBeNull();
    expect(parseGo('?c=1&t=Plan')).toBeNull();
    expect(parseGo('?go=')).toBeNull();
    expect(parseGo('?go=usun-wszystko')).toBeNull();
  });
  it('adres bez parametru go (reszta zostaje)', () => {
    expect(withoutGo('/app/', '?go=start')).toBe('/app/');
    expect(withoutGo('/app/', '?athlete=c1&go=plan')).toBe('/app/?athlete=c1');
  });
  it('każdy skrót w manifeście prowadzi do obsługiwanej akcji i ma ikonę 96×96', () => {
    const m = JSON.parse(manifestRaw) as {
      shortcuts: { name: string; url: string; icons: { src: string; sizes: string }[] }[];
    };
    expect(m.shortcuts.length).toBeGreaterThanOrEqual(4);
    for (const s of m.shortcuts) {
      const u = new URL(s.url, 'https://example.com');
      expect(u.pathname, s.name).toBe('/app/');
      const a = parseGo(u.search);
      expect(a, s.name).not.toBeNull();
      expect(GO_ACTIONS[a!]).toBeDefined();
      expect(s.icons.some((i) => i.sizes === '96x96'), s.name).toBe(true);
      for (const i of s.icons) expect(Object.keys(icons), i.src).toContain(`../../public/${i.src.replace(/^\/app\//, '')}`);
    }
  });
});
