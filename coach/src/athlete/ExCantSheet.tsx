import { Sheet } from '../components/Sheet';
import '../styles/player-focus.css';

/**
 * „Nie dam rady” przy ćwiczeniu: lżej, zamiennik, pominięcie albo zgłoszenie bólu.
 * Każda opcja od razu działa i wraca do treningu.
 */
export function ExCantSheet({ name, lighter, alts, onLighter, onSwap, onSkip, onPain, onClose }: { name: string; /** Opis zmiany, np. „24 → 22 kg”; brak = ćwiczenie bez ciężaru. */ lighter?: string; alts: string[]; onLighter: () => void; onSwap: (alt: string) => void; onSkip: () => void; onPain: () => void; onClose: () => void }) {
  return (
    <Sheet label={`Nie dam rady: ${name}`} onClose={onClose}>
      <div className="pf-cant">
        <h2>Nie dam rady</h2>
        <p className="muted small">{name}. Wybierz, co zrobić. Trener zobaczy zmianę w zapisie treningu.</p>
        {lighter && (
          <button type="button" className="btn btn-secondary btn-block pf-cant-opt" onClick={onLighter}>
            <b>Zmniejsz ciężar</b>
            <small>{lighter} w pozostałych seriach</small>
          </button>
        )}
        {alts.map((a) => (
          <button key={a} type="button" className="btn btn-secondary btn-block pf-cant-opt" onClick={() => onSwap(a)}>
            <b>Zamiennik: {a}</b>
            <small>tylko na ten trening</small>
          </button>
        ))}
        <button type="button" className="btn btn-secondary btn-block pf-cant-opt" onClick={onSkip}>
          <b>Pomiń to ćwiczenie</b>
          <small>przechodzisz do następnego</small>
        </button>
        <button type="button" className="btn btn-secondary btn-block pf-cant-opt is-warn" onClick={onPain}>
          <b>Coś boli</b>
          <small>daj znać trenerowi</small>
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
          Wracam do serii
        </button>
      </div>
    </Sheet>
  );
}
