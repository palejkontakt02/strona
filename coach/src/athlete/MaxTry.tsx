import { useEffect, useRef, useState } from 'react';
import { useDialog } from '../components/useDialog';
import { Icon } from '../components/ui';
import { saveSession } from '../data/ops';
import { useStore } from '../data/store';
import type { Client } from '../domain';
import { fmtDay, uid } from '../format';
import { todayISO } from '../lib/dates';
import { bestOf, FEELS, firstStep, kgText, maxTrySession, nextStep, type Attempt, type Feel, type MaxTryGrant, type Step } from '../lib/maxTry';
import { useWakeLock } from './playerDevice';
import '../styles/budowa7-a.css';

/** Próba w toku na tym urządzeniu: przeżywa odświeżenie; `sid` to id zapisu, więc ponowiony zapis nie zrobi drugiego. */
export interface MaxDraft {
  grant: MaxTryGrant;
  sid: string;
  date: string;
  spotter: string;
  safeties: boolean;
  noPain: boolean;
  startedAt?: number;
  att: Attempt[];
  /** Podejście, do którego teraz się szykuje (brak = ocena ostatniego). */
  now?: Step | null;
  /** Koniec ostatniego podejścia (do przerwy). */
  at?: number;
}

const KEY = (id: string) => `fitowa-maxtry:${id}`;
export function loadMaxDraft(clientId: string): MaxDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY(clientId)) || 'null') as MaxDraft | null;
    return d?.grant && Array.isArray(d.att) ? d : null;
  } catch {
    return null;
  }
}
function storeMaxDraft(clientId: string, d: MaxDraft | null) {
  try {
    if (d) localStorage.setItem(KEY(clientId), JSON.stringify(d));
    else localStorage.removeItem(KEY(clientId));
  } catch {
    // bez zapamiętania: próba trzymana tylko w pamięci
  }
}

/** Szkic do wznowienia: z tej samej zgody trenera; z innego dnia tylko, gdy są już podejścia (da się je zapisać). */
const resume = (clientId: string, grant: MaxTryGrant | undefined): MaxDraft | null => {
  const d = loadMaxDraft(clientId);
  if (!d || (grant && d.grant.id !== grant.id)) return null;
  return d.date === todayISO() || d.att.some((a) => a.ok) ? d : null;
};

/** Czy próba jest rozpoczęta (wtedy po odświeżeniu otwiera się sama). */
export const maxTryRunning = (client: Client | undefined): boolean => !!client && !!resume(client.id, client.maxTry)?.startedAt;

/** Karta na „Dziś”: widoczna tylko po włączeniu przez trenera. */
export function MaxTryCard({ grant, onOpen }: { grant: MaxTryGrant; onOpen: () => void }) {
  return (
    <section className="acard">
      <span className="eyebrow">Próba maksa, włączył trener</span>
      <div className="a7-mt-card">
        <div>
          <h3>{grant.exercise}</h3>
          <p className="muted small">Dotychczas {kgText(grant.max)} kg. Tylko z asekuracją.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onOpen}>
          Otwórz
        </button>
      </div>
    </section>
  );
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/**
 * Próba maksa krok po kroku (171): trzy potwierdzenia, potem podejścia. Po każdym pytanie, jak poszło, i propozycja
 * następnego ciężaru albo końca (lib/maxTry.ts). Nieudane podejście kończy próbę i nie trafia do zapisu.
 */
export function MaxTryScreen({ client, onClose }: { client: Client; onClose: () => void }) {
  const { db, apply, ask } = useStore();
  const [d, setD] = useState<MaxDraft | null>(() => resume(client.id, client.maxTry) ?? (client.maxTry ? { grant: client.maxTry, sid: uid(), date: todayISO(), spotter: '', safeties: false, noPain: false, att: [] } : null));
  const [done, setDone] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, onClose);
  useWakeLock(!!d?.startedAt && done == null);
  const up = (p: Partial<MaxDraft>) => {
    if (!d) return;
    const next = { ...d, ...p };
    storeMaxDraft(client.id, next);
    setD(next);
  };
  const [, tick] = useState(0);
  useEffect(() => {
    if (!d?.at) return;
    const t = window.setInterval(() => tick((x) => x + 1), 500);
    return () => window.clearInterval(t);
  }, [d?.at]);
  // trener wyłączył próbę, zanim się zaczęła
  useEffect(() => {
    if (!d) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
  if (!d) return null;
  const { grant, att } = d;
  const first = firstStep(grant.max);
  const last = att[att.length - 1];
  const best = bestOf(att);

  const save = async () => {
    if (busyRef.current) return;
    const min = d.startedAt && d.at ? Math.round((d.at - d.startedAt) / 60000) : undefined;
    const session = maxTrySession({ id: d.sid, clientId: client.id, date: d.date, grant, att, spotter: d.spotter, minutes: min && min >= 1 && min <= 240 ? min : undefined, now: new Date().toISOString() });
    if (!session) {
      storeMaxDraft(client.id, null);
      return onClose();
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const { changes } = saveSession(db, { session, isNew: true });
      if (!(await apply(changes))) return; // ekran zostaje: można ponowić zapis
      storeMaxDraft(client.id, null);
      setDone(best);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const drop = async () => {
    if (att.length && !(await ask('Zamknąć próbę bez zapisu? Podejścia znikną.', { confirm: 'Zamknij bez zapisu', danger: true }))) return;
    storeMaxDraft(client.id, null);
    onClose();
  };
  const wrap = (label: string, children: React.ReactNode) => (
    <div ref={ref} className="a7-full" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
      <div className="a7-full-in">{children}</div>
    </div>
  );

  if (done != null)
    return wrap(
      'Próba zapisana',
      <>
        <div className="a7-bar">
          <span>{grant.exercise}</span>
          <span>{fmtDay(d.date)}</span>
        </div>
        <div className="a7-grow" />
        <h1 className="a7-disp a7-big">{kgText(done)} kg</h1>
        <p className="muted">{done > grant.max ? `O ${kgText(done - grant.max)} kg więcej niż dotychczas (${kgText(grant.max)} kg).` : `Dotychczas ${kgText(grant.max)} kg.`} Próba jest w historii, trener ją zobaczy.</p>
        <div className="a7-grow" />
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onClose}>
          Gotowe
        </button>
      </>,
    );

  if (!d.startedAt) {
    const left = [d.spotter.trim(), d.safeties, d.noPain].filter((x) => !x).length;
    return wrap(
      'Próba maksa: zanim zaczniesz',
      <>
        <div className="a7-bar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <Icon name="chevL" size={16} /> Dziś
          </button>
          <span>włączył trener</span>
        </div>
        <h1 className="a7-disp">Zanim zaczniesz</h1>
        <svg className="a7-rack" viewBox="0 0 250 128" role="img" aria-label="Sztanga w stojaku z blokadami ustawionymi na dole ruchu">
          <path d="M40 22v100M210 22v100M30 122h20M200 122h20" />
          <path d="M40 86h22M188 86h22" className="sf" />
          <path d="M14 44h222" />
          <rect x="18" y="16" width="9" height="56" rx="4" />
          <rect x="223" y="16" width="9" height="56" rx="4" />
        </svg>
        <div className="a7-sure">
          <div>
            <span className={`a7-tick ${d.spotter.trim() ? 'on' : ''}`} aria-hidden="true">
              {d.spotter.trim() && <Icon name="check" size={18} />}
            </span>
            <label className="grow">
              Kto asekuruje?
              <input className="input" value={d.spotter} maxLength={60} placeholder="imię i nazwisko" autoComplete="off" onChange={(e) => up({ spotter: e.target.value })} />
            </label>
          </div>
          <button type="button" role="checkbox" aria-checked={d.safeties} onClick={() => up({ safeties: !d.safeties })}>
            <span className={`a7-tick ${d.safeties ? 'on' : ''}`} aria-hidden="true">
              {d.safeties && <Icon name="check" size={18} />}
            </span>
            <span>
              Blokady w stojaku
              <b>{d.safeties ? 'ustawione na dole ruchu' : 'ustaw na dole ruchu i dotknij'}</b>
            </span>
          </button>
          <button type="button" role="checkbox" aria-checked={d.noPain} onClick={() => up({ noPain: !d.noPain })}>
            <span className={`a7-tick ${d.noPain ? 'on' : ''}`} aria-hidden="true">
              {d.noPain && <Icon name="check" size={18} />}
            </span>
            <span>
              Dziś nic mnie nie boli
              <b>{d.noPain ? 'potwierdzone' : 'dotknij, żeby potwierdzić'}</b>
            </span>
          </button>
        </div>
        <div className="a7-grow" />
        <button type="button" className="btn btn-primary btn-lg btn-block" disabled={left > 0} onClick={() => up({ startedAt: Date.now(), now: first })}>
          Zaczynam od {kgText(first.kg)} kg
        </button>
        {left > 0 && <p className="muted small a7-center">{left === 1 ? 'Zostało jedno potwierdzenie.' : `Zostały ${left} potwierdzenia.`}</p>}
      </>,
    );
  }

  // `now`: szykuje się do podejścia; bez niego: ocena ostatniego i propozycja następnego
  const late = d.date !== todayISO();
  const step = late ? null : d.now;
  const next = step ?? (late ? null : nextStep(att, grant.max));
  const top = Math.max(grant.max, next?.kg ?? 0, ...att.map((a) => a.kg));
  const h = (kg: number) => `${Math.round((kg / top) * 205)}px`;
  const restLeft = next && d.at ? Math.ceil((d.at + next.rest * 1000 - Date.now()) / 1000) : 0;
  const finish = async (ok: boolean) => {
    if (!step) return;
    up({ att: [...att, { kg: step.kg, reps: step.reps, ok }], now: null, at: Date.now() });
  };
  const rest = next && next.rest > 0 ? (d.at && restLeft > 0 && restLeft < next.rest ? `przerwa ${mmss(restLeft)}` : d.at && restLeft <= 0 ? 'przerwa minęła' : `przerwa ${next.rest / 60} min`) : '';
  return wrap(
    `Próba maksa: ${grant.exercise}`,
    <>
      <div className="a7-bar">
        <span>{grant.exercise}</span>
        <span>{next ? `podejście ${att.length + 1}` : fmtDay(d.date)}</span>
      </div>
      <div className="a7-bars" role="img" aria-label={`Podejścia: ${att.map((a) => `${kgText(a.kg)} kg × ${a.reps}${a.ok ? '' : ', nieudane'}`).join('; ') || 'jeszcze żadnego'}`}>
        <div className="a7-rec" style={{ bottom: h(grant.max) }}>
          <span>
            <Icon name="trophy" size={16} /> maks. {kgText(grant.max)} kg
          </span>
        </div>
        {att.map((a, i) => (
          <div key={i} className={`b ${i === att.length - 1 && !step ? 'cur' : ''} ${a.ok ? '' : 'bad'}`} style={{ height: h(a.kg) }}>
            <b>{kgText(a.kg)}</b>× {a.reps}
          </div>
        ))}
        {next && (
          <div key={`n${att.length}`} className="b nx" style={{ height: h(next.kg) }}>
            <b>{kgText(next.kg)}</b>× {next.reps}
          </div>
        )}
        {Array.from({ length: Math.max(0, 5 - att.length - (next ? 1 : 0)) }, (_, i) => (
          <div key={`e${i}`} style={{ flex: 1 }} />
        ))}
      </div>
      {step ? (
        <>
          <div className="a7-next">
            <div className="a7-disp">
              {kgText(step.kg)}
              <small>kg</small>
            </div>
            <p>
              {step.reps} {step.reps === 1 ? 'powtórzenie' : step.reps < 5 ? 'powtórzenia' : 'powtórzeń'}
              {rest && (
                <>
                  <br />
                  {rest}
                </>
              )}
            </p>
          </div>
          <div className="a7-grow" />
          <div className="a7-two">
            <button type="button" className="btn btn-secondary" onClick={() => void finish(false)}>
              Nie udało się
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void finish(true)}>
              Zrobione
            </button>
          </div>
          <button type="button" className="link small a7-center" disabled={busy} onClick={() => void (best ? up({ now: null }) : drop())}>
            Kończę próbę
          </button>
        </>
      ) : (
        <>
          {last?.ok && !late && (
            <>
              <span className="muted small">Jak poszło {kgText(last.kg)} kg?</span>
              <div className="a7-feel" role="radiogroup" aria-label={`Jak poszło ${kgText(last.kg)} kg?`}>
                {FEELS.map(([v, t]) => (
                  <button key={v} type="button" role="radio" aria-checked={last.feel === v} className={last.feel === v ? 'on' : ''} onClick={() => up({ att: att.map((a, i) => (i === att.length - 1 ? { ...a, feel: v as Feel } : a)) })}>
                    {t}
                  </button>
                ))}
              </div>
            </>
          )}
          {next ? (
            <div key={next.kg} className="a7-next">
              <div className="a7-disp">
                {kgText(next.kg)}
                <small>kg</small>
              </div>
              <p>
                skok o {kgText(next.kg - last!.kg)} kg
                <br />
                {rest}
              </p>
            </div>
          ) : last?.ok && !last.feel && !late ? null : (
            <p>
              {last && !last.ok ? `${kgText(last.kg)} kg nie poszło. ` : ''}
              {best ? `Na dziś koniec. Najlepszy ciężar: ${kgText(best)} kg.` : 'Na dziś koniec. Nie ma czego zapisać.'}
            </p>
          )}
          <div className="a7-grow" />
          {next ? (
            <div className="a7-two">
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void save()}>
                Kończę na {kgText(best)}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => up({ now: next })}>
                Próbuję
              </button>
            </div>
          ) : (
            <button type="button" className={`btn btn-lg btn-block ${last?.ok && !last.feel && !late ? 'btn-secondary' : 'btn-primary'}`} disabled={busy} onClick={() => void save()}>
              {best ? `Kończę na ${kgText(best)}` : 'Zamknij'}
            </button>
          )}
          {best > 0 && (
            <button type="button" className="link small a7-center" disabled={busy} onClick={() => void drop()}>
              Zamknij bez zapisu
            </button>
          )}
        </>
      )}
    </>,
  );
}
