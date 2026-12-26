import { useState } from 'react';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import type { Client } from '../domain';
import { useCycle } from '../data/cycle';
import { useStore } from '../data/store';
import { fmtDay } from '../format';
import { addDays, todayISO } from '../lib/dates';
import { addStart, DEFAULT_LENGTH, START_BACK_DAYS, validStart, cycleHint, cycleState, normalizeCycle, PHASE_LABEL, PHASE_TEXT, removeStart, setSymptoms, type CycleData, type CycleSymptoms } from '../lib/cycle';
import { hasConsent } from '../lib/rodo';

/*
 * Cykl miesiączkowy w aplikacji podopiecznej — dobrowolnie (Ustawienia → „Cykl miesiączkowy”).
 * Dane o zdrowiu: osobna tabela (data/cycle.ts), trener widzi fazę tylko po zgodzie „Pokaż trenerowi”.
 */

function Switch({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" className={`push-switch ${on ? 'on' : ''}`} aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}>
      <i />
    </button>
  );
}

/** Ustawienia: „Chcę śledzić cykl” i osobna zgoda „Pokaż trenerowi”. */
export function CycleSettings({ client, preview }: { client: Client; preview?: boolean }) {
  const { ask, toast } = useStore();
  const { data, save } = useCycle(client.id, preview);
  const health = hasConsent(client, 'health');
  if (preview)
    return <p className="muted small">Śledzenie cyklu włącza i ustawia tylko podopieczna. Fazę zobaczysz, jeśli sama ją udostępni.</p>;
  const run = async (d: CycleData | null, ok: string) => {
    const err = await save(d);
    toast(err ?? ok);
  };
  return (
    <div className="cycle-settings">
      <div className="push-row">
        <span className="push-text">
          <b>Chcę śledzić cykl</b>
          <span className="muted small"> Dzień cyklu i orientacyjna faza na ekranie Dziś. Widzisz je tylko Ty.</span>
        </span>
        <Switch
          on={!!data}
          label="Chcę śledzić cykl"
          disabled={!health && !data}
          onClick={async () => {
            if (!data) return void run(normalizeCycle({}), 'Śledzenie cyklu włączone. Wpisz początek ostatniej miesiączki na ekranie Dziś.');
            if (await ask('Wyłączyć śledzenie cyklu? Wszystkie wpisy o cyklu zostaną usunięte.', { confirm: 'Wyłącz i usuń' })) void run(null, 'Śledzenie wyłączone, wpisy usunięte.');
          }}
        />
      </div>
      {!health && !data && <p className="small push-why">To dane o zdrowiu. Najpierw włącz zgodę na dane o zdrowiu (niżej: Dane i konto, Zgody).</p>}
      {data && (
        <div className="push-row">
          <span className="push-text">
            <b>Pokaż trenerowi</b>
            <span className="muted small"> Trener zobaczy fazę i dzień cyklu (żeby lepiej dopasować trening). Objawy zostają tylko u Ciebie. Możesz to wyłączyć w każdej chwili.</span>
          </span>
          <Switch on={data.share} label="Pokaż trenerowi fazę cyklu" onClick={() => void run({ ...data, share: !data.share }, data.share ? 'Trener nie widzi już fazy cyklu.' : 'Trener widzi fazę i dzień cyklu.')} />
        </div>
      )}
    </div>
  );
}

function Scale({ label, ends, value, onChange }: { label: string; ends: [string, string]; value?: number; onChange: (v?: number) => void }) {
  return (
    <div className="checkin-row ci-row">
      <span className="ci-label">
        {label}
        <span className="muted small ci-ends">
          1 {ends[0]} · 5 {ends[1]}
        </span>
      </span>
      <div className="scale scale-5" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((v) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'active' : ''} onClick={() => onChange(value === v ? undefined : v)} aria-label={`${label} ${v}`}>
            {v}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Arkusz: początek miesiączki (data), objawy dziś, ostatnie wpisy. */
function CycleSheet({ data, onSave, onClose }: { data: CycleData; onSave: (d: CycleData, msg: string) => Promise<void>; onClose: () => void }) {
  const today = todayISO();
  const [date, setDate] = useState(today);
  const mine = data.symptoms.find((s) => s.date === today);
  const [sym, setSym] = useState<CycleSymptoms>(mine ?? { date: today });
  const st = cycleState(data, today);
  return (
    <Sheet label="Cykl" onClose={onClose}>
      <div className="between sheet-top">
        <h2>Cykl</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <h4 className="form-section">Początek miesiączki</h4>
      <div className="cycle-start">
        <label className="field grow">
          <span>Pierwszy dzień</span>
          <input className="input" type="date" value={date} min={addDays(today, -START_BACK_DAYS)} max={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button type="button" className="btn btn-primary" disabled={!validStart(date, today) || data.starts.includes(date)} onClick={() => void onSave(addStart(data, date), `Zapisano początek: ${fmtDay(date)}.`)}>
          Zapisz
        </button>
      </div>
      {data.starts.length > 0 && (
        <ul className="rows cycle-starts">
          {[...data.starts]
            .reverse()
            .slice(0, 4)
            .map((d) => (
              <li key={d} className="row">
                <span className="grow">{fmtDay(d)}</span>
                <button type="button" className="link small" onClick={() => void onSave(removeStart(data, d), 'Usunięto wpis.')}>
                  Usuń
                </button>
              </li>
            ))}
        </ul>
      )}
      {st && <p className="muted small">Średnia długość cyklu: {st.length} dni{st.length === DEFAULT_LENGTH && data.starts.length < 3 ? ' (na razie przyjęte 28, dokładniej po kilku wpisach)' : ''}.</p>}
      <h4 className="form-section">Objawy dziś (opcjonalnie)</h4>
      <div className="ci-compact cycle-scales">
        <Scale label="Dolegliwości" ends={['brak', 'bardzo silne']} value={sym.pain} onChange={(v) => setSym({ ...sym, pain: v })} />
        <Scale label="Energia" ends={['bardzo niska', 'bardzo dobra']} value={sym.energy} onChange={(v) => setSym({ ...sym, energy: v })} />
      </div>
      <button type="button" className="btn btn-secondary btn-block" onClick={() => void onSave(setSymptoms(data, sym), 'Zapisano objawy.').then(onClose)}>
        Zapisz objawy
      </button>
      <p className="muted small cycle-note">Faza jest liczona orientacyjnie z kalendarza, to szacunek, nie badanie. Przy niepokojących objawach skontaktuj się z lekarzem.</p>
    </Sheet>
  );
}

/** Karta na Dziś (tylko gdy podopieczna śledzi cykl). */
export function CycleToday({ client, preview }: { client: Client; preview?: boolean }) {
  const { toast } = useStore();
  const { data, save } = useCycle(client.id, preview);
  const [open, setOpen] = useState(false);
  // bez zgody na dane o zdrowiu (wycofanej) karta znika, także u trenera; wpisy zostają, dopóki podopieczna nie wyłączy śledzenia
  if (!data || !hasConsent(client, 'health')) return null;
  const today = todayISO();
  const st = cycleState(data, today);
  const onSave = async (d: CycleData, msg: string) => {
    const err = await save(d);
    toast(err ?? msg);
  };
  return (
    <section className="acard cycle-card" aria-label="Cykl">
      <div className="between">
        <span className="eyebrow">Cykl{preview ? ' · udostępnione przez podopieczną' : ''}</span>
        {st && <span className="muted small">orientacyjnie</span>}
      </div>
      {st ? (
        <>
          <h2>
            {st.day}. dzień · {st.phase ? PHASE_LABEL[st.phase] : 'cykl dłuższy niż zwykle'}
          </h2>
          <p className="muted small">
            {st.phase ? PHASE_TEXT[st.phase] : 'Jeśli miesiączka się zaczęła, wpisz jej początek.'} Następna miesiączka około {fmtDay(st.nextStart)}.
          </p>
        </>
      ) : (
        <>
          <h2>Wpisz początek ostatniej miesiączki</h2>
          <p className="muted small">Wtedy zobaczysz dzień cyklu i orientacyjną fazę.</p>
        </>
      )}
      {!preview && (
        <div className="cycle-actions">
          {st && st.day > 20 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onSave(addStart(data, today), 'Zapisano: miesiączka od dziś.')}>
              Miesiączka od dziś
            </button>
          )}
          <button type="button" className={`btn ${st ? 'btn-ghost' : 'btn-secondary'} btn-sm`} onClick={() => setOpen(true)}>
            {st ? 'Wpisy i objawy' : 'Wpisz datę'}
          </button>
        </div>
      )}
      {open && <CycleSheet data={data} onSave={onSave} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Podpowiedź w odtwarzaczu z reguły trenera (np. faza lutealna −10%). Plan bez zmian. */
export function CycleHint({ client, trainer }: { client: Client; trainer?: boolean }) {
  const { data } = useCycle(client.id, trainer);
  const text = client.cycleRule && hasConsent(client, 'health') ? cycleHint(client.cycleRule, cycleState(data, todayISO())) : null;
  if (!text) return null;
  return (
    <div className="comeback-bar cycle-hint" role="status">
      <Icon name="heart" size={18} />
      <span className="comeback-text">{text}</span>
    </div>
  );
}
