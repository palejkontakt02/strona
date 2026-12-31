import { useState } from 'react';
import { Card } from '../../components/ui';
import type { Client } from '../../domain';
import { put } from '../../data/db';
import { useCycle } from '../../data/cycle';
import { useStore } from '../../data/store';
import { numIn } from '../../lib/parse';
import { hasConsent } from '../../lib/rodo';
import { todayISO } from '../../lib/dates';
import { normalizeRule, PHASE_LABEL, ruleText, sharedSummary, type CyclePhase } from '../../lib/cycle';

const PHASES = Object.keys(PHASE_LABEL) as CyclePhase[];

/**
 * Trener (karta klienta → Profil): podpowiedź do planu dla fazy cyklu, np. „w fazie lutealnej −10% ciężaru”.
 * To tylko sugestia w odtwarzaczu podopiecznej (gdy sama śledzi cykl), bez zmiany planu. Faza widoczna tu
 * wyłącznie po zgodzie podopiecznej „Pokaż trenerowi” (data/cycle.ts, sekcja 50). Zapis reguły: client.cycleRule.
 */
export function CycleRuleSettings({ client }: { client: Client }) {
  const { apply, toast } = useStore();
  const { data } = useCycle(client.id, true);
  const cur = normalizeRule(client.cycleRule);
  const [on, setOn] = useState(!!cur && !cur.off);
  const [phase, setPhase] = useState<CyclePhase>(cur?.phase ?? 'lutealna');
  const [pct, setPct] = useState(String(cur?.pct ?? 10));
  const [note, setNote] = useState(cur?.note ?? '');
  // po wycofaniu zgody na dane o zdrowiu trener nie widzi fazy, nawet jeśli „Pokaż trenerowi” zostało włączone
  const shared = hasConsent(client, 'health') ? sharedSummary(data, todayISO()) : null;
  const dirty = on !== (!!cur && !cur.off) || phase !== (cur?.phase ?? 'lutealna') || pct !== String(cur?.pct ?? 10) || note !== (cur?.note ?? '');
  const save = async () => {
    const p = numIn(pct, 1, 30);
    if (p == null) return toast('Obniżka ciężaru: od 1 do 30%.');
    const rule = normalizeRule({ phase, pct: Math.round(p), note, off: !on });
    await apply([put('clients', { ...client, cycleRule: rule })], on ? `Zapisano: ${ruleText(rule!).toLowerCase()}.` : 'Podpowiedź dla fazy cyklu wyłączona.');
  };
  return (
    <Card title="Cykl: podpowiedź do planu" className="comeback-settings cycle-rule">
      <p className="muted small">
        Jeśli podopieczna sama śledzi cykl w aplikacji, w wybranej fazie zobaczy w treningu sugestię lżejszego ciężaru. Plan się nie zmienia, decyzja należy do niej.
      </p>
      <p className="small cycle-shared">{shared ? <>Udostępnione przez podopieczną: <b>{shared}</b></> : 'Fazę cyklu zobaczysz tylko wtedy, gdy podopieczna sama ją udostępni.'}</p>
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Pokazuj podpowiedź
      </label>
      <div className="comeback-grid">
        <label className="field">
          <span>W fazie</span>
          <select className="input" value={phase} disabled={!on} onChange={(e) => setPhase(e.target.value as CyclePhase)}>
            {PHASES.map((p) => (
              <option key={p} value={p}>
                {PHASE_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Lżej o (%)</span>
          <input className="input" inputMode="numeric" value={pct} disabled={!on} onChange={(e) => setPct(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>Dopisek (opcjonalnie)</span>
        <input className="input" maxLength={200} value={note} disabled={!on} onChange={(e) => setNote(e.target.value)} placeholder="np. Przy słabszym dniu skróć też ostatnią serię." />
      </label>
      <button className="btn btn-primary btn-sm" disabled={!dirty} onClick={() => void save()}>
        Zapisz
      </button>
    </Card>
  );
}
