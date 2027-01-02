// tryb pokazowy: musi zostać pierwszym importem (odcina prawdziwe dane, zanim ruszy reszta)
import { isShowcase } from './lib/showcaseBoot';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './auth/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';
import './styles/tokens-data.css';
// warstwy designu (kolejność ma znaczenie: fundamenty, potem obszary)
import './styles/foundation.css';
import './styles/shell.css';
import './styles/client.css';
import './styles/tables.css';
import './styles/athlete.css';
import './styles/habits.css';
import './styles/rodo.css';
import './styles/progress.css';
import './styles/player.css';
import './styles/kontakt.css';
import './styles/inbox.css';
import './styles/onboarding.css';
import './styles/automaty.css';
import './styles/plan.css';
import './styles/podopieczny.css';
import './styles/zapis.css';
import './styles/listy.css';
import './styles/r7-player.css';
import './styles/r7-ai.css';
import './styles/r7-platnosci.css';
import './styles/r7-klienci.css';
import './styles/r7-kalpulpit.css';
import './styles/r7-podopieczny.css';
import './styles/trainer-r8.css';
import './styles/athlete-r8.css';
import './styles/lookbook.css';
import './styles/ios.css';
import './styles/sport.css';
import './styles/motion.css';
import './styles/features.css';
import './styles/trener-stawka.css';
import './styles/wspolpraca.css';
import './styles/brand.css';
import './styles/plan-read.css';
import './styles/plan-assist.css';
import './styles/r9-c.css';
import './styles/r9-funkcje-f.css';
import './styles/neon-akcenty.css';
import './styles/wyglad-r5.css';
import './styles/powloka.css';
import { installCollapsingTitle } from './lib/collapsingTitle';
import { installUpdateBar } from './lib/updateBar';
import { applyPalette, applyStyle, getPalette, getStyle, hasOwnPalette, systemPalette } from './theme';

applyPalette(getPalette());
applyStyle(getStyle());
installCollapsingTitle();
if (!isShowcase()) installUpdateBar();
// motyw domyślny podąża za trybem jasny / ciemny telefonu (dopóki ktoś nie wybierze motywu sam)
try {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!hasOwnPalette()) applyPalette(systemPalette());
  });
} catch {
  // starsze przeglądarki — motyw ustawiony przy starcie
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(() => {
      // bez trybu offline — aplikacja działa normalnie
    });
  });
}
