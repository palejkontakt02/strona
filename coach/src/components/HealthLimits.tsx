/** 199. Ograniczenia z datą sprawdzenia: karta w Profilu podopiecznego i pytanie na Pulpicie. Logika: lib/healthLimits.ts. */
import { useState } from 'react';
import '../styles/zdrowie-postep.css';
import type { Client, TrainerNotes } from '../domain';
import { put } from '../data/db';
import { plansOf } from '../data/ops';
import { useStore } from '../data/store';
import { uid } from '../format';
import { addDays, todayISO } from '../lib/dates';
import { activeLimits, dayMonth, dueLimits, editLimit, historyText, limitHits, limitQuestion, prolong, prolongTo, spanNow, takeOff, withLimit, type HealthLimit } from '../lib/healthLimits';
import { currentPlan } from '../lib/plan';
import { Sheet } from './Sheet';
import { Card, Icon, Tag } from './ui';

const notesOf = (list: TrainerNotes[], clientId: string): TrainerNotes => list.find((n) => n.clientId === clientId) ?? { id: clientId, clientId };
const first = (c: Client) => c.name.trim().split(/\s+/)[0];

/** Zapis jednego ograniczenia na najświeższych notatkach (autozapis wywiadu mógł je w międzyczasie zmienić). */
function useSaveLimit(client: Client) {
  const { apply, latestDb } = useStore();
  return (l: HealthLimit, msg: string) => apply([put('trainer_notes', withLimit(notesOf(latestDb().trainer_notes, client.id), l))], msg);
}

function LimitSheet({ client, limit, focusDate, onClose }: { client: Client; limit: HealthLimit | null; focusDate?: boolean; onClose: () => void }) {
  const { db } = useStore();
  const save = useSaveLimit(client);
  const today = todayISO();
  const [text, setText] = useState(limit?.text ?? '');
  const [why, setWhy] = useState(limit?.why ?? '');
  const [check, setCheck] = useState(limit?.check ?? (limit ? '' : addDays(today, 42)));
  const [avoid, setAvoid] = useState<string[]>(limit?.avoid ?? []);
  const [ex, setEx] = useState('');
  const [busy, setBusy] = useState(false);
  const add = () => {
    const v = ex.trim();
    if (v && !avoid.some((a) => a.toLowerCase() === v.toLowerCase())) setAvoid([...avoid, v]);
    setEx('');
  };
  const submit = async () => {
    setBusy(true);
    const list = ex.trim() ? [...avoid, ex] : avoid;
    const ok = await save(editLimit(limit, { id: uid(), text, why, check, avoid: list }, today), check ? `Zapisano. Pytanie wróci na pulpit ${dayMonth(check)}.` : 'Zapisano. Bez daty nic o tym nie przypomni.');
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet label={limit ? 'Zmień ograniczenie' : 'Nowe ograniczenie'} onClose={onClose}>
      <div className="between sheet-top">
        <h2>{limit ? 'Zmień ograniczenie' : 'Nowe ograniczenie'}</h2>
        <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <form
        className="zd zd-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="field">
          <span>Ograniczenie</span>
          <input className="input" value={text} maxLength={80} placeholder="np. Bez skoków" onChange={(e) => setText(e.target.value)} />
        </label>
        <label className="field">
          <span>Skąd się wzięło (opcjonalnie)</span>
          <input className="input" value={why} maxLength={200} placeholder="np. kolano po zabiegu, zalecenie fizjoterapeuty" onChange={(e) => setWhy(e.target.value)} />
        </label>
        <label className="field">
          <span>Kiedy sprawdzić</span>
          <input className="input" type="date" autoFocus={focusDate} value={check} min={today} onChange={(e) => setCheck(e.target.value)} />
        </label>
        {check && (
          <button type="button" className="link small zd-left" onClick={() => setCheck('')}>
            Bez daty
          </button>
        )}
        <div className="field">
          <span>Ćwiczenia, których plan ma unikać</span>
          <div className="zd-add">
            <input
              className="input"
              list="zd-lib"
              aria-label="Ćwiczenie do unikania"
              value={ex}
              maxLength={80}
              placeholder="np. skok na skrzynię"
              onChange={(e) => setEx(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  add();
                }
              }}
            />
            <button type="button" className="btn btn-secondary" disabled={!ex.trim()} onClick={add}>
              Dodaj
            </button>
          </div>
          <datalist id="zd-lib">
            {db.library.map((l) => (
              <option key={l.id} value={l.name} />
            ))}
          </datalist>
          {avoid.length > 0 && (
            <div className="zd-chips">
              {avoid.map((a) => (
                <button key={a} type="button" className="zd-chip" aria-label={`Usuń: ${a}`} onClick={() => setAvoid(avoid.filter((x) => x !== a))}>
                  {a} <Icon name="x" size={14} />
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy || !text.trim()}>
          {busy ? 'Zapisuję…' : 'Zapisz'}
        </button>
      </form>
    </Sheet>
  );
}

/** Karta w Profilu: najbliższe ograniczenie duże, pozostałe w wierszach, historia zwinięta. */
export function LimitsCard({ client }: { client: Client }) {
  const { db, ask } = useStore();
  const save = useSaveLimit(client);
  const notes = notesOf(db.trainer_notes, client.id);
  const today = todayISO();
  const list = activeLimits(notes);
  const old = (notes.limits ?? []).filter((l) => l.off);
  const [edit, setEdit] = useState<{ l: HealthLimit | null; date?: boolean } | null>(null);
  const main = list[0];
  const hits = limitHits(currentPlan(plansOf(db, client.id)), notes);
  const off = async (l: HealthLimit) => {
    if (await ask(`Zdjąć ograniczenie „${l.text}”? Zostanie w historii.`, { confirm: 'Zdejmij', danger: false })) void save(takeOff(l, today), `Zdjęte: ${l.text}.`);
  };
  const acts = (l: HealthLimit) => (
    <span className="zd-acts">
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit({ l })}>
        Zmień
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void off(l)}>
        Zdejmij
      </button>
    </span>
  );
  return (
    <Card
      title={
        <>
          Ograniczenia <Tag tone="muted">tylko trener</Tag>
        </>
      }
      action={
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit({ l: null })}>
          <Icon name="plus" size={16} /> Dodaj
        </button>
      }
    >
      {edit && <LimitSheet client={client} limit={edit.l} focusDate={edit.date} onClose={() => setEdit(null)} />}
      {!main ? (
        <p className="muted small">Np. „Bez skoków” z dniem sprawdzenia. Tego dnia pytanie wróci na pulpit. Samo nic nie zniknie.</p>
      ) : (
        <div className="zd zd-limits">
          <h3 className="zd-head">{main.text}</h3>
          {main.why && <p className="muted small">{main.why}</p>}
          {main.check ? (
            <>
              <div className="zd-span" role="img" aria-label={`Od ${dayMonth(main.from)}, sprawdź ${dayMonth(main.check)}`}>
                <i className="zd-span-a" />
                <i className="zd-span-done" style={{ width: `${spanNow(main, today)! * 100}%` }} />
                {main.check > today && main.from < today && <i className="zd-span-now" style={{ left: `${spanNow(main, today)! * 100}%` }} />}
                <i className="zd-span-b" />
              </div>
              <div className="between small">
                <span className="muted">{dayMonth(main.from)}</span>
                <b className={main.check <= today ? 'warn-text' : ''}>
                  {main.check <= today ? 'do sprawdzenia, ' : 'sprawdź '}
                  {dayMonth(main.check)}
                </b>
              </div>
            </>
          ) : (
            <div className="between">
              <span className="muted small">od {dayMonth(main.from)}, bez daty</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdit({ l: main, date: true })}>
                Dodaj datę
              </button>
            </div>
          )}
          {main.avoid.length > 0 && (
            <>
              <p className="muted small">{`${main.check ? 'Do tego dnia plan' : 'Plan'} ${hits.some((h) => h.limit.id === main.id) ? 'ma omijać' : 'omija'}`}</p>
              <div className="zd-chips">
                {main.avoid.map((a) => (
                  <span key={a} className="zd-chip">
                    {a}
                  </span>
                ))}
              </div>
            </>
          )}
          {acts(main)}
          {hits.length > 0 && (
            <p className="zd-warn small">
              <Icon name="alert" size={18} /> <span>W bieżącym planie jest jeszcze: {hits.map((h) => `${h.name} (${h.weeks.slice(0, 2).join(', ')}${h.weeks.length > 2 ? '…' : ''})`).join('; ')}.</span>
            </p>
          )}
          {list.slice(1).map((l) => (
            <div key={l.id} className="zd-limrow">
              <span>
                <b>{l.text}</b>
                <span className="muted small">
                  od {dayMonth(l.from)}, {l.check ? `sprawdź ${dayMonth(l.check)}` : 'bez daty'}
                </span>
              </span>
              {l.check ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit({ l })}>
                  Zmień
                </button>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdit({ l, date: true })}>
                  Dodaj datę
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {(old.length > 0 || main) && (
        <details className="zd-hist small">
          <summary>Historia</summary>
          {[...list, ...old].map((l) => (
            <p key={l.id}>
              <b>{l.text}</b> <span className="muted">{historyText(l)}</span>
            </p>
          ))}
        </details>
      )}
    </Card>
  );
}

/** Pulpit: w dniu sprawdzenia wraca pytanie. Zostaje, dopóki trener nie zdecyduje. */
export function LimitQuestions() {
  const { db } = useStore();
  const today = todayISO();
  const due = db.clients.filter((c) => c.status !== 'zakończony').flatMap((c) => dueLimits(notesOf(db.trainer_notes, c.id), today).map((l) => ({ c, l })));
  if (!due.length) return null;
  const { c, l } = due[0];
  return <LimitQuestion key={`${c.id}:${l.id}`} client={c} limit={l} rest={due.length - 1} />;
}

function LimitQuestion({ client, limit: l, rest }: { client: Client; limit: HealthLimit; rest: number }) {
  const save = useSaveLimit(client);
  const today = todayISO();
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const q = limitQuestion(l, first(client));
  const at = new Date(`${l.check}T12:00:00`);
  const run = async (next: HealthLimit, msg: string) => {
    setBusy(true);
    await save(next, msg);
    setBusy(false);
  };
  const opts: [string, string, () => void][] = [
    ['Zdejmij', q.off, () => void run(takeOff(l, today), `Zdjęte: ${l.text}.`)],
    ['Przedłuż', `o 4 tygodnie, do ${dayMonth(prolongTo(l, today))}`, () => void run(prolong(l, today), `Przedłużone do ${dayMonth(prolongTo(l, today))}.`)],
    ['Zmień', 'np. tylko część ćwiczeń', () => setEdit(true)],
  ];
  return (
    <section className="card span-2 zd zd-question" aria-label={q.title}>
      <div className="zd-leafrow">
        <span className="zd-leaf" aria-hidden="true">
          <i>{at.toLocaleDateString('pl-PL', { month: 'long' })}</i>
          <b>{at.getDate()}</b>
        </span>
        <span>
          <h2 className="zd-ask">{q.title}</h2>
          <span className="muted small">
            {l.check === today ? 'Tak miało być do dziś' : `Tak miało być do ${dayMonth(l.check!)}`}. {l.text}
            {l.why ? `, ${l.why}` : ''}
          </span>
        </span>
      </div>
      <div className="zd-opts">
        {opts.map(([t, sub, go]) => (
          <button key={t} type="button" disabled={busy} onClick={go}>
            <span>
              <b>{t}</b>
              <span className="muted small">{sub}</span>
            </span>
            <Icon name="chevR" size={18} />
          </button>
        ))}
      </div>
      <p className="small">
        <b>Historia w karcie</b>
        <br />
        <span className="muted">{historyText(l)}</span>
      </p>
      {rest > 0 && <p className="muted small">Jeszcze {rest} do sprawdzenia po tym.</p>}
      {edit && <LimitSheet client={client} limit={l} onClose={() => setEdit(false)} />}
    </section>
  );
}
