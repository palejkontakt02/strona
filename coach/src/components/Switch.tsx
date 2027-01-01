/** Przełącznik „tak / nie” (wygląd: .push-switch w styles/shell.css). */
export function Switch({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" className={`push-switch ${on ? 'on' : ''}`} aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}>
      <i />
    </button>
  );
}
