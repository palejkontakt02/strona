import { describe, expect, it } from 'vitest';
import { cleanUrl } from './Materials';

describe('cleanUrl', () => {
  it('dopisuje https i przepuszcza zwykłe adresy', () => {
    expect(cleanUrl('examine.com/sleep')).toBe('https://examine.com/sleep');
    expect(cleanUrl(' https://youtu.be/abc ')).toBe('https://youtu.be/abc');
  });
  it('odrzuca puste, bez domeny i inne protokoły', () => {
    expect(cleanUrl('')).toBeNull();
    expect(cleanUrl('cokolwiek')).toBeNull();
    expect(cleanUrl('javascript:alert(1)')).toBeNull();
    expect(cleanUrl('data:text/html,x')).toBeNull();
  });
});
