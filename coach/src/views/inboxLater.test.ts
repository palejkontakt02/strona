import { expect, it } from 'vitest';
import { withLater, type Convo } from './Inbox';

it('kolejność: pilne, pora odpisać, nowe, reszta; odłożone nie wiszą na górze', () => {
  const x = (id: string, at: string, unread = 0, urgent = 0) => ({ c: { id }, last: { at }, unread, urgent }) as unknown as Convo;
  const list = [x('pilne', '1', 1, 1), x('odlozone', '5', 1), x('nowe', '4', 1), x('stare', '3'), x('pora', '2')];
  const st = (id: string) => (id === 'pora' ? 'due' : id === 'odlozone' ? 'later' : undefined) as 'due' | 'later' | undefined;
  expect(withLater(list, st).map((y) => y.c.id)).toEqual(['pilne', 'pora', 'nowe', 'odlozone', 'stare']);
});
