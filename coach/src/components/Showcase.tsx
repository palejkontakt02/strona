/** 219. Tryb pokazowy: przycisk „Pokaż komuś” i pasek na górze. Odcięcie danych: lib/showcaseBoot.ts. */
import { useEffect, useRef, useState } from 'react';
import { useCan } from '../data/access';
import { useStore } from '../data/store';
import { exitShowcase, isShowcase, showcaseFailed, startShowcase } from '../lib/showcaseBoot';
import { Icon } from './ui';
import '../styles/b7-f.css';

export function ShowcaseButton() {
  const { pending, toast } = useStore();
  const can = useCan();
  const [busy, setBusy] = useState(false);
  const left = useRef(pending);
  left.current = pending;
  if (can.staff || isShowcase()) return null;
  const go = async () => {
    if (busy) return;
    setBusy(true);
    // zapisy w drodze kończą się przed przeładowaniem; czekające na sieć zostają w kolejce i wyjdą po powrocie
    for (let i = 0; i < 15 && left.current > 0 && navigator.onLine !== false; i++) await new Promise((r) => setTimeout(r, 200));
    if (!startShowcase()) {
      setBusy(false);
      toast('Ta przeglądarka nie pozwala włączyć pokazu.');
    }
  };
  return (
    <div className="sc-entry">
      <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void go()}>
        <Icon name="eye" size={18} /> Pokaż komuś
      </button>
      <p className="muted small">{showcaseFailed() ? 'Poprzednia próba się nie udała: ta przeglądarka nie pozwala bezpiecznie ukryć danych. Spróbuj w innej.' : 'Ta sama aplikacja na przykładowych danych. Nikt nie zobaczy Twoich podopiecznych.'}</p>
    </div>
  );
}

export function ShowcaseBar() {
  useEffect(() => {
    document.body.classList.add('showcase');
    return () => document.body.classList.remove('showcase');
  }, []);
  if (!isShowcase()) return null;
  return (
    <div className="sc-bar" role="status">
      <span>
        <b>Tryb pokazowy</b>
        <small>Nic, co tu zrobisz, nie zapisze się naprawdę</small>
      </span>
      <button type="button" onClick={exitShowcase}>
        Wyjdź
      </button>
    </div>
  );
}
