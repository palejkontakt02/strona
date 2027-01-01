import { expect, it } from 'vitest';
import { DEFAULT_PREFS, lengthText, minuteAt, moveHandle, normalizePrefs, quietAt, quietLength } from './pushPrefs';

it('śmieci z bazy dają ustawienia domyślne', () => {
  expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS);
  expect(normalizePrefs({ from: 5000, to: 'x', off: ['messages', 'visits', 7], visits: 'cancel' })).toMatchObject({ from: 1290, to: 390, off: ['messages'], visits: 'cancel' });
});
it('cisza przez północ i w dzień', () => {
  const p = { ...DEFAULT_PREFS, quiet: true };
  expect([1289, 1290, 0, 389, 390].map((m) => quietAt(p, m))).toEqual([false, true, true, true, false]);
  expect(quietAt({ ...p, from: 780, to: 840 }, 800)).toBe(true);
  expect(quietAt(DEFAULT_PREFS, 0)).toBe(false);
  expect(lengthText(quietLength(p))).toBe('9 godz.');
});
it('tarcza: krok 15 minut, od 1 do 16 godzin', () => {
  expect(minuteAt(90)).toBe(360);
  expect(minuteAt(-1)).toBe(0);
  expect(moveHandle(DEFAULT_PREFS, 'to', 1305)).toBe(DEFAULT_PREFS);
  expect(moveHandle(DEFAULT_PREFS, 'to', 420).to).toBe(420);
});
