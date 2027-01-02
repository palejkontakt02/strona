import { useEffect, useState } from 'react';

/** „Ogranicz ruch” w systemie. */
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const EASE = 'cubic-bezier(.2,.8,.2,1)';
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Odświeżanie ekranu co `ms` (zegary liczą z godziny, nie z liczby tyknięć). */
export function useTick(ms: number, on = true) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms, on]);
}

const STACK_KEY = 'fitowa-set-stack';
/** 225: „zrobiona seria odjeżdża” na tym telefonie (domyślnie wyłączone). */
export function setStackOn(): boolean {
  try {
    return localStorage.getItem(STACK_KEY) === '1';
  } catch {
    return false;
  }
}
export function saveSetStack(on: boolean) {
  try {
    localStorage.setItem(STACK_KEY, on ? '1' : '0');
  } catch {
    // tylko do zamknięcia aplikacji
  }
}
