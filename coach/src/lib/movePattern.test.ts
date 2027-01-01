import { describe, expect, it } from 'vitest';
import { MOVE_HINT, MOVE_LABEL, MOVE_SHAPES, movePattern } from './movePattern';

describe('schemat ruchu po nazwie ćwiczenia', () => {
  it('podstawowe wzorce', () => {
    expect(movePattern('Przysiad ze sztangą')).toBe('squat');
    expect(movePattern('Przysiad przedni')).toBe('squat');
    expect(movePattern('Goblet squat')).toBe('squat');
    expect(movePattern('Martwy ciąg')).toBe('hinge');
    expect(movePattern('Martwy ciąg rumuński')).toBe('hinge');
    expect(movePattern('Wyciskanie sztangi leżąc')).toBe('bench');
    expect(movePattern('Wyciskanie hantli na skosie')).toBe('bench');
    expect(movePattern('Podciąganie')).toBe('pullup');
    expect(movePattern('Wiosłowanie sztangą')).toBe('row');
    expect(movePattern('Wiosłowanie hantlem')).toBe('row');
    expect(movePattern('Deska')).toBe('plank');
    expect(movePattern('Plank')).toBe('plank');
  });
  it('niepewne nazwy zostają bez schematu', () => {
    for (const n of ['Przysiad bułgarski', 'Spanish squat', 'Single leg RDL', 'Wyciskanie żołnierskie', 'Wyciskanie nogami na suwnicy', 'Plank boczny', 'Copenhagen plank', 'Wioślarz 500 m', 'Face pull', 'Hip thrust', 'Pompki', 'Ściąganie drążka wyciągu', ''])
      expect(movePattern(n), n).toBeNull();
  });
  it('każdy schemat ma opis i spójne pozycje (tyle samo punktów na początku i końcu)', () => {
    for (const [k, sh] of Object.entries(MOVE_SHAPES)) {
      expect(MOVE_LABEL[k as keyof typeof MOVE_LABEL]).toBeTruthy();
      expect(MOVE_HINT[k as keyof typeof MOVE_HINT]).not.toMatch(/—/);
      for (const l of sh.lines) expect(l.a.length, k).toBe(l.b.length);
      for (const l of sh.lines) for (const [x, y] of [...l.a, ...l.b]) expect(x >= 0 && x <= 200 && y >= 0 && y <= 180, `${k} ${x},${y}`).toBe(true);
    }
  });
});
