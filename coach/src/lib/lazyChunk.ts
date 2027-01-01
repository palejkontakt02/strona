import { reloadApp } from './showcaseBoot';

/**
 * Paczka ładowana później: gdy jej plik zniknął po nowym wdrożeniu (otwarta stara wersja strony),
 * jedno przeładowanie pobiera aktualną wersję zamiast ekranu błędu.
 */
const KEY = 'fitowa-chunk-reload';
export function lazyChunk<T>(load: () => Promise<T>): Promise<T> {
  return load().then(
    (m) => {
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        // bez sessionStorage
      }
      return m;
    },
    (e) => {
      try {
        const online = typeof navigator === 'undefined' || navigator.onLine !== false;
        if (online && !sessionStorage.getItem(KEY)) {
          sessionStorage.setItem(KEY, '1');
          reloadApp();
          return new Promise<T>(() => {});
        }
      } catch {
        // bez sessionStorage
      }
      throw e;
    },
  );
}
