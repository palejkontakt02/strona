/**
 * Tytuł ekranu chowający się przy przewijaniu (jak duży tytuł w iOS): gdy duży nagłówek (.page-head h2 u trenera,
 * .ath-page-title u podopiecznego) znika pod górnym paskiem, jego tekst przechodzi do paska (CSS: styles/features.css).
 * Instalowany raz przy starcie; sam nic nie rysuje — tylko ustawia data-title-collapsed i zmienną --nav-title na <html>.
 */
export function installCollapsingTitle(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  let raf = 0;
  let last = '';
  const run = () => {
    raf = 0;
    const h = document.querySelector<HTMLElement>('.page-head h2, .ath-page-title');
    let text = '';
    if (h && window.scrollY > 8 && h.getBoundingClientRect().bottom < 56) text = (h.textContent ?? '').trim();
    if (text === last) return;
    last = text;
    if (text) {
      root.dataset.titleCollapsed = '1';
      root.style.setProperty('--nav-title', JSON.stringify(text));
    } else {
      delete root.dataset.titleCollapsed;
    }
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(run);
  };
  window.addEventListener('scroll', schedule, { passive: true });
  // zmiana ekranu bez przewijania (inny tytuł) — przelicz po zmianie drzewa
  new MutationObserver(schedule).observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true });
}
