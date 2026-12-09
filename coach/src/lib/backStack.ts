import { useEffect, useRef } from 'react';

/* Systemowy „Wstecz” (Android, gest w przeglądarce) cofa o krok w aplikacji zamiast ją zamykać.
 * Każda otwarta warstwa (sekcja, karta podopiecznego, okno, trening) dokłada wpis do historii przeglądarki;
 * „Wstecz” zdejmuje wierzchnią warstwę. Zamknięcie warstwy z ekranu samo zdejmuje jej wpis. */

type Entry = { onBack: () => boolean | void };
const stack: Entry[] = [];
const depthOf = (s: unknown): number => (s && typeof s === 'object' && typeof (s as { fitowaDepth?: unknown }).fitowaDepth === 'number' ? (s as { fitowaDepth: number }).fitowaDepth : 0);

/** Ile naszych wpisów jest w historii pod bieżącą pozycją. */
let hist = 0;
/** Trwa cofanie wywołane przez aplikację (czekamy na popstate). */
let pending = false;
let scheduled = false;

/* Historia dogania stos warstw z opóźnieniem: zamknięcie jednej warstwy i otwarcie drugiej w tej samej
 * chwili nie rusza historii (przeglądarka liczy cel cofania w momencie wywołania, więc back + pushState naraz się gryzą). */
function sync() {
  scheduled = false;
  if (pending) return;
  if (hist > stack.length) {
    pending = true;
    history.go(stack.length - hist);
    return;
  }
  while (hist < stack.length) {
    hist++;
    history.pushState({ fitowaDepth: hist }, '');
  }
}
function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(sync, 0);
}

let wired = false;
function wire() {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  // po przeładowaniu strony w historii zostają nasze wpisy z poprzedniego uruchomienia — liczymy je, żeby „Wstecz” nie był martwy
  hist = depthOf(history.state);
  window.addEventListener('popstate', (e) => {
    const depth = depthOf(e.state);
    const own = pending;
    pending = false;
    hist = depth;
    if (!own) {
      // użytkownik cofnął: zdejmij tyle warstw, ile wpisów ubyło
      while (stack.length > depth) {
        const top = stack.pop()!;
        if (top.onBack() === false) {
          // warstwa zostaje (np. pyta przed wyjściem z treningu): wpis wróci przy wyrównaniu
          stack.push(top);
          break;
        }
      }
    }
    schedule();
  });
}

/** Gdy `active`, systemowy „Wstecz” woła `onBack` (zwróć false, żeby warstwa została, np. na czas pytania). */
export function useBack(active: boolean, onBack: () => boolean | void) {
  const cb = useRef(onBack);
  cb.current = onBack;
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    wire();
    const entry: Entry = { onBack: () => cb.current() };
    stack.push(entry);
    schedule();
    return () => {
      const i = stack.indexOf(entry);
      if (i < 0) return; // zdjęta przez „Wstecz”
      stack.splice(i, 1);
      schedule();
    };
  }, [active]);
}

// start aplikacji: wpisy z poprzedniego uruchomienia (przeładowanie strony) zdejmujemy od razu, zanim otworzy się jakakolwiek warstwa
if (typeof window !== 'undefined' && typeof history !== 'undefined') {
  wire();
  if (hist > 0) schedule();
}
