/* „Jest nowa wersja — odśwież”: po wdrożeniu otwarta aplikacja sama się nie przeładowuje (żeby nie przerwać treningu),
 * tylko pokazuje pasek. W trakcie treningu (ekran odtwarzacza) pasek czeka. */

const cur = () => [...document.scripts].map((s) => s.src).find((src) => /\/assets\/index-[\w-]+\.js/.test(src));

export function installUpdateBar() {
  if (typeof window === 'undefined') return;
  const mine = cur();
  if (!mine) return; // tryb deweloperski — bez paczek z odciskiem
  let found = false;
  let bar: HTMLElement | null = null;
  const show = () => {
    if (bar || document.querySelector('.player')) return; // trening trwa — pokażemy po nim
    bar = document.createElement('div');
    bar.className = 'update-bar';
    bar.setAttribute('role', 'status');
    const txt = document.createElement('span');
    txt.textContent = 'Jest nowa wersja aplikacji.';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm update-bar-btn';
    btn.textContent = 'Odśwież';
    btn.onclick = () => location.reload();
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'update-bar-x';
    x.setAttribute('aria-label', 'Później');
    x.textContent = '×';
    x.onclick = () => {
      bar?.remove();
      bar = null;
    };
    bar.append(txt, btn, x);
    document.body.append(bar);
  };
  const check = async () => {
    if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
    if (found) return show();
    try {
      const html = await (await fetch('/app/', { cache: 'no-store' })).text();
      const m = html.match(/assets\/index-[\w-]+\.js/);
      if (m && !mine.endsWith(m[0])) {
        found = true;
        show();
      }
    } catch {
      // brak sieci — sprawdzimy następnym razem
    }
  };
  document.addEventListener('visibilitychange', () => void check());
  window.setInterval(() => void check(), 10 * 60 * 1000);
}
