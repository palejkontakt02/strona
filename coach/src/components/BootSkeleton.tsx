/**
 * Ładowanie (makieta 126): szkielet ma kształt ekranu, który zaraz się pojawi, więc nic nie przeskakuje, gdy dane dojdą.
 * „pulpit” — panel trenera (tytuł i data od razu, czarna karta dnia, kafle liczb, wiersz osoby, dolny pasek);
 * „dzis” — ekran „Dziś” podopiecznego (karta treningu z przyciskiem, dwa kafle, pasek zakładek).
 * Spokojne pulsowanie co 1,2 s, bez przesuwającego się połysku (styles/wyglad-r5.css).
 */
export function BootSkeleton({ variant = 'pulpit' }: { variant?: 'pulpit' | 'dzis' }) {
  const date = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
  const tile = (k: number) => (
    <div className="r5-sk-card" key={k}>
      <i style={{ width: '62%' }} />
      <i className="r5-sk-big" style={{ width: '38%' }} />
      <i style={{ width: '80%' }} />
    </div>
  );
  return (
    <div className={`r5-boot r5-boot-${variant}`} role="status" aria-label="Wczytywanie">
      {variant === 'pulpit' && <h2 className="r5-boot-title">Pulpit</h2>}
      <p className="r5-boot-date">{date.charAt(0).toUpperCase() + date.slice(1)}</p>
      <div className="r5-sk-hero">
        <i style={{ width: '44%' }} />
        <i className="r5-sk-big" style={{ width: '70%' }} />
        <i style={{ width: '52%' }} />
        <i className="r5-sk-btn" />
      </div>
      <div className="r5-sk-grid">{(variant === 'pulpit' ? [0, 1, 2, 3] : [0, 1]).map(tile)}</div>
      <div className="r5-sk-card r5-sk-row">
        <i className="r5-sk-av" />
        <div className="r5-sk-lines">
          <i style={{ width: '58%' }} />
          <i style={{ width: '36%' }} />
        </div>
      </div>
      <div className="r5-boot-bar" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

/** Znak aplikacji (makieta 135, wariant z kropką): hantel z pięciu kształtów i jedna kropka akcentu. */
export function AppMark({ size = 72 }: { size?: number }) {
  return (
    <svg className="r5-mark" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Fitowa">
      <rect width="100" height="100" rx="23" fill="#0d0d0d" />
      <g fill="#fff">
        <rect x="17" y="38" width="8" height="24" rx="4" />
        <rect x="29" y="28" width="11" height="44" rx="5.5" />
        <rect x="38" y="45" width="24" height="10" rx="2" />
        <rect x="60" y="28" width="11" height="44" rx="5.5" />
        <rect x="75" y="38" width="8" height="24" rx="4" />
      </g>
      <circle cx="79" cy="22" r="7.5" fill="#ff5a1f" />
    </svg>
  );
}

/** Ekran startowy, zanim wiadomo, kto wchodzi: sam znak na tle aplikacji zamiast napisu „Wczytywanie…”. */
export function Splash() {
  return (
    <div className="r5-splash" role="status" aria-label="Wczytywanie">
      <AppMark />
    </div>
  );
}
