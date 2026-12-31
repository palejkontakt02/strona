import { useState } from 'react';
import { Icon } from '../../components/ui';
import '../../styles/b5-podopieczny.css';

const KEY = (id: string) => `fitowa-first-run:${id}`;
export const tourSeen = (clientId: string) => {
  try {
    return !!localStorage.getItem(KEY(clientId));
  } catch {
    return true;
  }
};

const STEPS: { icon: 'play' | 'chat' | 'up'; title: string; text: string; points: string[] }[] = [
  { icon: 'play', title: 'Tu zaczynasz trening', text: 'Na ekranie „Dziś” zawsze czeka Twój najbliższy trening i jeden duży przycisk.', points: ['Zacznij trening jednym dotknięciem', 'Ciężary z poprzedniego razu wpisane', 'Przerwy liczą się same'] },
  { icon: 'chat', title: 'Tu piszesz do trenera', text: 'W zakładce „Trener” jest rozmowa, płatności i terminy wizyt.', points: ['Pytanie, zdjęcie albo film z ćwiczenia', 'Trener dostaje powiadomienie', 'Ważne informacje są przypięte u góry'] },
  { icon: 'up', title: 'Tu widzisz postępy', text: 'W zakładce „Postępy” są Twoje rekordy, pomiary i wykresy.', points: ['Każdy zapisany trening się liczy', 'Rekordy wyłapujemy sami', 'W niedzielę dostajesz podsumowanie tygodnia'] },
];

/** Pierwsze uruchomienie w trzech ekranach (raz na telefon; można wrócić z Ustawień). */
export function FirstRunTour({ clientId, name, onDone }: { clientId: string; name: string; onDone: () => void }) {
  const [i, setI] = useState(0);
  const s = STEPS[i];
  const done = () => {
    try {
      localStorage.setItem(KEY(clientId), '1');
    } catch {
      /* pokaże się jeszcze raz */
    }
    onDone();
  };
  return (
    <div className="b5-tour" role="dialog" aria-modal="true" aria-label={`Krótki przewodnik, krok ${i + 1} z 3`}>
      <div className="b5-tour-card">
        <div className="between">
          <span className="eyebrow">
            {i === 0 ? `Cześć, ${name.split(' ')[0]}` : `Krok ${i + 1} z 3`}
          </span>
          <button type="button" className="link small" onClick={done}>
            Pomiń
          </button>
        </div>
        <span className="b5-tour-ic" aria-hidden>
          <Icon name={s.icon} size={30} />
        </span>
        <h2>{s.title}</h2>
        <p className="muted">{s.text}</p>
        <ul>
          {s.points.map((p) => (
            <li key={p}>
              <Icon name="check" size={14} /> {p}
            </li>
          ))}
        </ul>
        <div className="b5-tour-dots" aria-hidden>
          {STEPS.map((_, n) => (
            <i key={n} className={n === i ? 'on' : ''} />
          ))}
        </div>
        <div className="b5-tour-acts">
          {i > 0 && (
            <button type="button" className="btn btn-secondary" onClick={() => setI(i - 1)}>
              Wstecz
            </button>
          )}
          <button type="button" className="btn btn-primary" autoFocus onClick={() => (i < 2 ? setI(i + 1) : done())}>
            {i < 2 ? 'Dalej' : 'Zaczynamy'}
          </button>
        </div>
      </div>
    </div>
  );
}
