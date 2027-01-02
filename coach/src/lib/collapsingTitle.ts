/**
 * 231. Wielki tytuł zwija się do paska (telefon). Na górze ekranu stoi zwykły nagłówek (.page-head h2, .cl-title u trenera,
 * .ath-page-title u podopiecznego). Przy przewijaniu jego kopia jedzie razem z palcem, maleje i siada w górnym pasku.
 * Kopia jest w position: fixed i zmienia tylko transform, a prawdziwy nagłówek zostaje na swoim miejscu (przezroczysty),
 * więc treść nie skacze. „Ogranicz ruch”: bez lotu, tytuł w pasku pojawia się, gdy duży zniknie pod paskiem.
 * Instalowane raz przy starcie. Style: styles/powloka.css.
 */
const SEL = '.page-head h2, .cl-title, .ath-page-title';
/** Wielkość tytułu w pasku (px). */
const BAR_SIZE = 26;
/** Połowa wysokości ikon z podpisami w pasku (px). */
const ICONS_HALF = 18;

export interface TitleBox {
  /** Położenie nagłówka od góry strony (bez przewinięcia), lewa krawędź i wysokość. */
  top: number;
  left: number;
  height: number;
  /** Szerokość napisu w jednej linii, wielkość pisma i ile linii zajmuje. */
  width: number;
  size: number;
  lines: number;
}
export interface BarBox {
  /** Środek paska w pionie, lewa krawędź i ile miejsca jest do pierwszej ikony. */
  center: number;
  left: number;
  room: number;
}

/** Skala w pasku: 26 px, a długi tytuł mniej, żeby nie wszedł na ikony. */
export const barScale = (t: TitleBox, b: BarBox): number => Math.min(1, BAR_SIZE / t.size, t.width > 0 ? b.room / t.width : 1);

/** Gdzie jest tytuł przy danym przewinięciu. p: 0 = na górze strony, 1 = siedzi w pasku. */
export function titleAt(t: TitleBox, b: BarBox, scrolled: number): { p: number; x: number; y: number; k: number } {
  const end = barScale(t, b);
  const h = t.height * end;
  const s = Math.max(0, scrolled);
  // dół napisu jedzie równo z palcem; zanim góra wejdzie między ikony, napis jest już w docelowej wielkości
  const way = Math.max(1, t.top + t.height - (b.center + h / 2));
  const shrink = Math.max(1, Math.min(way, t.top + t.height - h - (b.center + ICONS_HALF)));
  const p = Math.min(1, s / way);
  const q = Math.min(1, s / shrink);
  const k = 1 + (end - 1) * q;
  return { p, x: t.left + (b.left - t.left) * q, y: t.top + t.height - way * p - t.height * k, k };
}

export function installCollapsingTitle(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const phone = matchMedia('(max-width: 640px)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let raf = 0;
  let h: HTMLElement | null = null;
  let fly: HTMLElement | null = null;
  let key = '';
  let t: TitleBox | null = null;
  let b: BarBox | null = null;

  const drop = () => {
    fly?.remove();
    fly = null;
    t = null;
    b = null;
    key = '';
    if (h) h.style.opacity = '';
    h = null;
    delete root.dataset.titleCollapsed;
    delete root.dataset.titleFly;
    delete root.dataset.titleBig;
  };

  const measure = (el: HTMLElement, bar: HTMLElement, text: string) => {
    const cs = getComputedStyle(el);
    if (!fly) {
      fly = document.createElement('div');
      fly.className = 'fly-title';
      fly.setAttribute('aria-hidden', 'true');
      document.body.appendChild(fly);
    }
    fly.textContent = el.dataset.bar ?? text;
    Object.assign(fly.style, { font: cs.font, letterSpacing: cs.letterSpacing, textTransform: cs.textTransform, lineHeight: cs.lineHeight, transform: 'none' });
    const r = el.getBoundingClientRect();
    const line = fly.offsetHeight || 1;
    t = { top: r.top - document.body.getBoundingClientRect().top, left: r.left, height: line, width: fly.offsetWidth, size: parseFloat(cs.fontSize) || 46, lines: Math.round(r.height / line) };
    const bs = getComputedStyle(bar);
    const padTop = parseFloat(bs.paddingTop) || 0;
    const padBottom = parseFloat(bs.paddingBottom) || 0;
    const left = parseFloat(bs.paddingLeft) + bar.getBoundingClientRect().left;
    const first = [...bar.querySelectorAll<HTMLElement>('button, a')].filter((x) => x.offsetWidth && !x.matches('.logo, .ath-coach') && x.getBoundingClientRect().left > left + 60)[0];
    const end = first ? first.getBoundingClientRect().left : left + bar.clientWidth;
    b = { center: (parseFloat(bs.top) || 0) + padTop + (bar.offsetHeight - padTop - padBottom) / 2, left, room: Math.max(60, end - left - 10) };
  };

  const run = () => {
    raf = 0;
    const el = !phone.matches || root.dataset.style === 'lookbook' ? null : ([...document.querySelectorAll<HTMLElement>(SEL)].find((x) => x.offsetWidth > 0) ?? null);
    const bar = el && document.querySelector<HTMLElement>('.ath .ath-top, .topbar');
    // data-bar: krótsza nazwa do paska, gdy pełna nie mieści się w jednej linii
    const text = el ? (el.textContent ?? '').trim() : '';
    if (!el || !bar || !text) return drop();
    if (el !== h) drop();
    h = el;
    const scrolled = -document.body.getBoundingClientRect().top;
    const now = `${text}|${innerWidth}|${el.offsetWidth}|${el.offsetHeight}|${bar.childElementCount}|${Math.round(el.getBoundingClientRect().top + scrolled)}|${getComputedStyle(el).fontSize}`;
    if (now !== key || !t || !b) {
      measure(el, bar, text);
      key = now;
    }
    const at = titleAt(t!, b!, scrolled);
    // tytuł w dwóch liniach nie zwinie się w jedną, a przy „ogranicz ruch” nic nie lata: zwykła podmiana
    const plain = calm.matches || t!.lines > 1;
    const seated = plain ? el.getBoundingClientRect().bottom < b!.center + 10 : at.p >= 1;
    const show = plain ? seated : at.p > 0;
    const end = plain ? titleAt(t!, b!, 1e6) : at;
    fly!.style.visibility = show ? 'visible' : 'hidden';
    fly!.style.transform = `translate3d(${end.x.toFixed(2)}px, ${end.y.toFixed(2)}px, 0) scale(${end.k.toFixed(4)})`;
    el.style.opacity = show && !plain ? '0' : '';
    root.toggleAttribute('data-title-collapsed', seated);
    root.toggleAttribute('data-title-big', !seated);
    // logo ustępuje miejsca, zanim tytuł na nie najedzie
    root.toggleAttribute('data-title-fly', show && (seated || end.y < b!.center + 30));
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(run);
  };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  phone.addEventListener?.('change', schedule);
  // pismo wczytało się po pierwszym pomiarze
  void document.fonts?.ready.then(() => {
    // czcionka marki się nie wczytała: pasek trenera dostaje mniejsze logo, żeby ikony się zmieściły
    root.toggleAttribute('data-nofont', ![...document.fonts].some((f) => /Sofia/.test(f.family) && f.status === 'loaded'));
    key = '';
    schedule();
  });
  // zmiana ekranu bez przewijania (inny tytuł): przelicz po zmianie drzewa
  new MutationObserver(schedule).observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true });
  schedule();
}
