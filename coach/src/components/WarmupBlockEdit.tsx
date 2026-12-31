import { useState } from 'react';
import { Icon, IconBtn } from './ui';
import { WarmupLibrarySheet } from './WarmupLibrary';
import { nEx } from '../format';
import { toBlock, type WarmupBlock } from '../lib/warmupLibrary';

/**
 * Rozgrzewka w edytorze planu: `button` — „+ Rozgrzewka” obok „+ Ćwiczenie” (tylko gdy jednostka jej nie ma),
 * `block` — wstawiony blok na początku jednostki (podgląd, zmiana, usunięcie).
 */
export function WarmupBlockEdit({ block, onChange, mode }: { block?: WarmupBlock; onChange: (b: WarmupBlock | undefined) => void; mode: 'block' | 'button' }) {
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState(false);
  const sheet = picking && (
    <WarmupLibrarySheet
      onClose={() => setPicking(false)}
      onPick={(w) => {
        onChange(toBlock(w));
        setPicking(false);
      }}
    />
  );
  if (mode === 'button')
    return block ? null : (
      <>
        <button type="button" className="btn pe-add" onClick={() => setPicking(true)}>
          + Dodaj rozgrzewkę
        </button>
        {sheet}
      </>
    );
  if (!block) return null;
  return (
    <div className="pe-warmup">
      <div className="pe-warmup-head">
        <span className="ex-label" aria-hidden="true">
          <Icon name="flame" size={14} />
        </span>
        <button type="button" className="pe-warmup-title" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="eyebrow">Rozgrzewka</span>
          <span>
            <b>{block.name}</b>
            <span className="muted small">
              {' · '}
              {block.min ? `ok. ${block.min} min · ` : ''}
              {nEx(block.items.length)}
            </span>
          </span>
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicking(true)}>
          Zmień
        </button>
        <IconBtn icon="trash" label="Usuń rozgrzewkę z treningu" danger onClick={() => onChange(undefined)} />
      </div>
      {open && (
        <ol className="wul-steps pe-warmup-steps">
          {block.items.map((x, i) => (
            <li key={i}>
              <span>{x.name}</span>
              <span className="muted">{x.dose}</span>
            </li>
          ))}
        </ol>
      )}
      {sheet}
    </div>
  );
}
