import { describe, expect, it } from 'vitest';
import { isAthleteDeviceKey, setPreviewClient, isPreviewing, stopInPreview } from './previewStorage';

const fake = () => {
  const data = new Map<string, string>();
  const proto = {
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
  return { data, proto };
};

describe('podgląd „Zobacz jako”: nic nie zapisuje się na urządzeniu', () => {
  it('rozpoznaje klucze aplikacji podopiecznego', () => {
    expect(isAthleteDeviceKey('fitowa-chat-seen:abc', 'abc')).toBe(true);
    expect(isAthleteDeviceKey('fitowa-intake-draft:abc', 'abc')).toBe(true);
    expect(isAthleteDeviceKey('fitowa-mat-seen-abc', 'abc')).toBe(true);
    expect(isAthleteDeviceKey('fitowa-visits-open', 'abc')).toBe(true);
    expect(isAthleteDeviceKey('fitowa-ath-plan-open-p1', 'abc')).toBe(true);
    // dane trenera i logowanie zapisują się normalnie
    expect(isAthleteDeviceKey('panel-trenera:v1', 'abc')).toBe(false);
    expect(isAthleteDeviceKey('sb-abc-auth-token', 'abc')).toBe(false);
    expect(isAthleteDeviceKey('fitowa-trainer-profile', 'abc')).toBe(false);
    expect(isAthleteDeviceKey('fitowa-chat-seen:inna', 'abc')).toBe(false);
  });
  it('w podglądzie pomija zapisy podopiecznego, po zamknięciu wszystko wraca', () => {
    const { data, proto } = fake();
    proto.setItem('fitowa-chat-seen:abc', 'stare');
    setPreviewClient('abc', proto);
    setPreviewClient('abc', proto); // podwójne włączenie (np. podwójne renderowanie) nic nie psuje
    proto.setItem('fitowa-chat-seen:abc', 'nowe');
    proto.setItem('fitowa-streak:abc', '3');
    proto.removeItem('fitowa-chat-seen:abc');
    proto.setItem('panel-trenera:v1', '{}');
    expect(Object.fromEntries(data)).toEqual({ 'fitowa-chat-seen:abc': 'stare', 'panel-trenera:v1': '{}' });
    setPreviewClient(null, proto);
    proto.setItem('fitowa-streak:abc', '4');
    proto.removeItem('fitowa-chat-seen:abc');
    expect(Object.fromEntries(data)).toEqual({ 'fitowa-streak:abc': '4', 'panel-trenera:v1': '{}' });
    // podgląd innej osoby: tylko jej klucze są pomijane
    setPreviewClient('xyz', proto);
    proto.setItem('fitowa-streak:abc', '5');
    proto.setItem('fitowa-streak:xyz', '1');
    expect(data.get('fitowa-streak:abc')).toBe('5');
    expect(data.has('fitowa-streak:xyz')).toBe(false);
    setPreviewClient(null, proto);
  });
  it('w podglądzie pliki nie są wysyłane, po zamknięciu znowu tak', () => {
    const { proto } = fake();
    setPreviewClient('abc', proto);
    expect(isPreviewing()).toBe(true);
    expect(() => stopInPreview()).toThrow('PREVIEW');
    setPreviewClient(null, proto);
    expect(isPreviewing()).toBe(false);
    expect(() => stopInPreview()).not.toThrow();
  });
});
