/** 200. Powrót po chorobie na „Dziś”: schody lekki, średni, zwykły i trzy pytania. Logika: lib/illnessReturn.ts. */
import { useMemo, useState } from 'react';
import '../styles/zdrowie-postep.css';
import type { Client, ISODate } from '../domain';
import { Icon } from '../components/ui';
import { useStore } from '../data/store';
import { fmtLong, plural } from '../format';
import { todayISO } from '../lib/dates';
import { illnessPref, QUESTIONS, stepAfter, stepDates, STEPS, WARNING, type IllnessReturn } from '../lib/illnessReturn';
import { useOwnApp } from './ownApp';

const short = (d: ISODate, today: ISODate) => (d === today ? 'dziś' : `${new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'short' })} ${d.slice(8)}.${d.slice(5, 7)}`);

export function IllnessCard({ client, state, planned, workout, onStart, onMore, more }: { client: Client; state: IllnessReturn; planned: ISODate[]; workout: string; onStart: () => void; /** Rozwija zwykłą kartę treningu pod spodem. */ onMore: () => void; more: boolean }) {
  const { saveClientEntry } = useStore();
  const own = useOwnApp();
  const today = todayISO();
  const [ans, setAns] = useState<(boolean | null)[]>([null, null, null]);
  const [busy, setBusy] = useState(false);
  const full = ans.every((x) => x != null);
  const step = state.ask ? stepAfter(state.step, ans.map((x) => x === true)) : state.step;
  const now = STEPS[step - 1];
  const dates = useMemo(() => stepDates(today, step, planned), [today, step, planned]);
  const go = async () => {
    setBusy(true);
    const ok = !own || (await saveClientEntry(client.id, 'prefs', illnessPref(state, step, today)));
    setBusy(false);
    if (ok) onStart();
  };
  const label = `Zacznij ${now.name.toLowerCase()}`;
  return (
    <section className="acard zd zd-ill" aria-label="Powrót po chorobie">
      <div className="between">
        <span className="muted small first-cap">{fmtLong(today)}</span>
        <span className="muted small">{state.step === 1 && !state.ask ? `${state.days} ${plural(state.days, 'dzień', 'dni', 'dni')} przerwy` : `krok ${state.step} z 3`}</span>
      </div>
      {state.ask ? (
        <>
          <h2 className="zd-ask">Jak jest dzisiaj?</h2>
          <div className="zd-qs">
            {QUESTIONS.map((q, i) => (
              <div key={q} className="zd-qrow">
                <span>{q}</span>
                <div className="seg seg-sm" role="radiogroup" aria-label={q}>
                  {([true, false] as const).map((v) => (
                    <button key={String(v)} type="button" role="radio" aria-checked={ans[i] === v} className={ans[i] === v ? 'active' : ''} onClick={() => setAns(ans.map((x, j) => (j === i ? v : x)))}>
                      {v ? 'Tak' : 'Nie'}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="zd-mini" aria-hidden="true">
            <i className="zd-ball" style={{ '--s': step - 1 } as React.CSSProperties} />
            {STEPS.map((s) => (
              <span key={s.step}>{s.name.toLowerCase()}</span>
            ))}
          </div>
          <p className="zd-verdict" role="status">
            {!full && !ans.includes(true) ? 'Odpowiedz na trzy pytania' : step < state.step ? `Dziś jeszcze raz ${now.name.toLowerCase()}` : `Dziś ${now.name.toLowerCase()}, ${now.text}`}
          </p>
          <p className="zd-warn small">
            <Icon name="alert" size={18} /> <span>{WARNING}</span>
          </p>
        </>
      ) : (
        <>
          <h2 className="zd-head">Wracamy spokojnie</h2>
          <p className="muted">Trzy treningi i wracasz do planu.</p>
          <ol className="zd-stairs">
            {STEPS.map((s, i) => (
              <li key={s.step} className={`${s.step === step ? 'is-now' : ''} ${s.step < step ? 'is-done' : ''}`}>
                <b>{s.name}</b>
                <span>{s.text}</span>
                <em>{s.step < step ? 'zrobiony' : dates[i] ? short(dates[i]!, today) : ''}</em>
              </li>
            ))}
          </ol>
        </>
      )}
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy || (state.ask && !full)} onClick={() => void go()}>
        {label}
      </button>
      <button type="button" className="link small zd-center" aria-expanded={more} onClick={onMore}>
        {more ? 'Zwiń szczegóły treningu' : `${workout}: zobacz ćwiczenia i inne opcje`}
      </button>
    </section>
  );
}
