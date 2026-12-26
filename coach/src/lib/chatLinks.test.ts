import { describe, expect, it } from 'vitest';
import { splitLinks } from './chat';

describe('linki w wiadomości', () => {
  it('wyłuskuje adres strony, znak końca zdania zostaje poza linkiem', () => {
    expect(splitLinks('Zostaw opinię: https://g.page/r/Cabc123/review. Dzięki!')).toEqual([
      { text: 'Zostaw opinię: ' },
      { text: 'https://g.page/r/Cabc123/review', href: 'https://g.page/r/Cabc123/review' },
      { text: '. Dzięki!' },
    ]);
    expect(splitLinks('(patrz https://example.com/a)')).toEqual([{ text: '(patrz ' }, { text: 'https://example.com/a', href: 'https://example.com/a' }, { text: ')' }]);
    expect(splitLinks('https://pl.wikipedia.org/wiki/Przysiad_(sport)')[0].href).toBe('https://pl.wikipedia.org/wiki/Przysiad_(sport)');
  });
  it('zwykły tekst i nietypowe adresy zostają tekstem', () => {
    expect(splitLinks('Przysiad 3 x 5, godz. 17:00')).toEqual([{ text: 'Przysiad 3 x 5, godz. 17:00' }]);
    expect(splitLinks('javascript:alert(1) oraz www.example.com')).toEqual([{ text: 'javascript:alert(1) oraz www.example.com' }]);
    expect(splitLinks('http://x')).toEqual([{ text: 'http://x' }]);
    expect(splitLinks('')).toEqual([{ text: '' }]);
  });
  it('kilka linków w jednej wiadomości, tekst w całości zachowany', () => {
    const p = splitLinks('A https://a.pl/1 i http://b.pl/2');
    expect(p.filter((x) => x.href).map((x) => x.href)).toEqual(['https://a.pl/1', 'http://b.pl/2']);
    expect(p.map((x) => x.text).join('')).toBe('A https://a.pl/1 i http://b.pl/2');
  });
});
