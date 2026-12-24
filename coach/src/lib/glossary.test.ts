import { describe, expect, it } from 'vitest';
import { GLOSSARY, searchGlossary, termById } from './glossary';

describe('słowniczek', () => {
  it('każde hasło ma nazwę, opis i przykład', () => {
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(11);
    for (const t of GLOSSARY) {
      expect(t.term.trim(), t.id).not.toBe('');
      expect(t.text.trim().length, t.id).toBeGreaterThan(30);
      expect(t.example.trim().length, t.id).toBeGreaterThan(15);
      // teksty dla użytkownika bez długich myślników
      expect(`${t.term}${t.text}${t.example}`, t.id).not.toMatch(/—/);
    }
  });
  it('wszystkie wymagane pojęcia są w słowniczku', () => {
    for (const id of ['rpe', 'rir', 'tempo', 'superseria', 'seria-robocza', '1rm', 'deload', 'tonaz', 'amrap', 'emom', 'srpe']) expect(termById(id), id).toBeDefined();
  });
  it('id bez powtórzeń', () => {
    expect(new Set(GLOSSARY.map((t) => t.id)).size).toBe(GLOSSARY.length);
  });
  it('wyszukiwanie po nazwie, innym zapisie i bez polskich znaków', () => {
    expect(searchGlossary('')).toHaveLength(GLOSSARY.length);
    expect(searchGlossary('rpe')[0].id).toBe('rpe');
    expect(searchGlossary('tonaz')[0].id).toBe('tonaz');
    expect(searchGlossary('deload')[0].id).toBe('deload');
    expect(searchGlossary('e1RM')[0].id).toBe('1rm');
    expect(searchGlossary('xyz123')).toHaveLength(0);
  });
});
