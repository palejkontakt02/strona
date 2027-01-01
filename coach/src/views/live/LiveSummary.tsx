import { useMemo, useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Icon, Tag } from '../../components/ui';
import { put } from '../../data/db';
import { createTrial } from '../../data/staff';
import { useStore } from '../../data/store';
import type { CoachReply, Group, GroupClass } from '../../domain';
import { uid } from '../../format';
import { addDays } from '../../lib/dates';
import { firstName, nextOccurrence } from '../../lib/groups';
import { summaryMessage, type ClassSummary, type LiveState, type MessageOpts, type SummaryPerson } from '../../lib/groupLive';
import { newLead, newLeadId } from '../../lib/leads';
import { encodeQr, qrSvgPath } from '../../lib/qr';
import { defaultTrialWorkout, formatTrialCode, trialLink, type TrialWorkout } from '../../lib/trial';
import { classWhen } from '../groupBits';
import { RepeatClassCard } from './RepeatClass';
import { SheetTop, Who } from './bits';

const APP_ORIGIN = 'https://sebastianpalej.pl';
const linkFor = (code: string) => trialLink(location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? location.origin : APP_ORIGIN, code);
const pl = (n: number, a: string, b: string, c: string) => (n === 1 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);

/**
 * Podsumowanie zajęć (93): liczby, rekordy, kto ile zrobił, tabele wyników, jedna wiadomość do uczestników
 * oraz zaproszenie gościa na tydzień próbny (94).
 */
export function LiveSummary({ group, cls, live, wide, onBack, onReopen, onOpenClass }: { /** Powtórzone zajęcia: otwiera nowy termin. */ onOpenClass?: (id: string) => void; group?: Group; cls: GroupClass; live?: LiveState; wide: boolean; onBack: () => void; onReopen?: () => void }) {
  const { db, apply } = useStore();
  const sum = cls.summary as ClassSummary | undefined;
  const [opts, setOpts] = useState<MessageOpts>({ records: true, next: true, table: false });
  const [own, setOwn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<SummaryPerson | null>(null);
  const next = useMemo(() => group && nextOccurrence(group, db.group_classes ?? [], addDays(cls.date, 1), new Date(`${cls.date}T23:59:00`))?.cls, [group, db.group_classes, cls.date]);
  if (!sum)
    return (
      <>
        <header className="gl-top">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
            ‹ {group?.name ?? 'Zajęcia'}
          </button>
        </header>
        <p className="muted">Podsumowanie jeszcze się nie zapisało.</p>
      </>
    );
  const msg = summaryMessage(sum, opts, next ? { date: next.date, time: next.time } : undefined);
  const text = own ?? msg.present;
  const present = sum.people.filter((p) => p.present);
  const toPresent = present.filter((p) => !p.guest && db.clients.some((c) => c.id === p.id));
  const toAbsent = msg.absent ? sum.people.filter((p) => !p.present && !p.guest && db.clients.some((c) => c.id === p.id)) : [];
  const sets = sum.people.reduce((a, p) => a + p.sets, 0);
  const guests = present.filter((p) => p.guest);

  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const at = new Date().toISOString();
    const mk = (t: string): CoachReply => ({ id: uid(), at, text: t });
    const ops = [
      ...toPresent.map((p) => {
        const c = db.clients.find((x) => x.id === p.id)!;
        return put('clients', { ...c, replies: [...(c.replies ?? []), mk(text.trim())].slice(-200) });
      }),
      ...toAbsent.map((p) => {
        const c = db.clients.find((x) => x.id === p.id)!;
        return put('clients', { ...c, replies: [...(c.replies ?? []), mk(msg.absent)].slice(-200) });
      }),
      put('group_classes', { ...cls, summary: { ...sum, messageAt: at, messageTo: toPresent.length + toAbsent.length } }),
    ];
    await apply(ops, `Wiadomość wysłana: ${toPresent.length + toAbsent.length} ${pl(toPresent.length + toAbsent.length, 'osoba', 'osoby', 'osób')}.`);
    setBusy(false);
  };

  const kpis: [string, string][] = [
    [`${present.length} z ${sum.people.length}`, 'obecnych'],
    [`${sum.minutes} min`, 'czas zajęć'],
    [String(sets), pl(sets, 'seria', 'serie', 'serii')],
    [String(sum.records.length), pl(sum.records.length, 'rekord', 'rekordy', 'rekordów')],
  ];
  const people = (
    <div className="card gl-rank">
      <span className="gl-cap">Kto ile zrobił</span>
      <ul className="rows">
        {sum.people.map((p, i) => (
          <li key={p.id} className={`row ${p.present ? '' : 'gl-absent'}`}>
            <Who name={p.name} i={i} size={24} />
            <span className="grow">
              <b>{firstName(p.name)}</b>
              {p.note && <span className="small muted"> · {p.note}</span>}
            </span>
            <span className="small num">{p.present ? `${p.sets} ${pl(p.sets, 'seria', 'serie', 'serii')}` : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  const message = (
    <div className="card gl-msg">
      <div className="between">
        <span className="gl-cap">Wiadomość do uczestników</span>
        {sum.messageAt && <Tag tone="ok">wysłana do {sum.messageTo}</Tag>}
      </div>
      <div className="chips gl-chips">
        {([['records', 'rekordy'], ['next', 'następny termin'], ['table', 'tabela wyników']] as const).map(([k, label]) => (
          <button key={k} type="button" className={`chip ${opts[k] ? 'active' : ''}`} aria-pressed={opts[k]} disabled={(k === 'table' && !sum.results.length) || (k === 'next' && !next)} onClick={() => (setOpts({ ...opts, [k]: !opts[k] }), setOwn(null))}>
            {label}
          </button>
        ))}
      </div>
      <textarea className="input gl-msg-text" rows={wide ? 5 : 6} value={text} onChange={(e) => setOwn(e.target.value)} aria-label="Treść wiadomości" maxLength={1500} />
      <p className="small muted">
        Każdy dostaje ją prywatnie w rozmowie z Tobą.{' '}
        {toAbsent.length > 0 ? `Nieobecni (${toAbsent.map((p) => firstName(p.name)).join(', ')}) dostaną tylko termin następnych zajęć.` : ''}
        {guests.length > 0 ? ' Goście nie mają konta: zaprosisz ich niżej.' : ''}
      </p>
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy || !text.trim() || toPresent.length + toAbsent.length === 0} onClick={() => void send()}>
        {sum.messageAt ? 'Wyślij jeszcze raz' : 'Wyślij'} · {toPresent.length + toAbsent.length} {pl(toPresent.length + toAbsent.length, 'osoba', 'osoby', 'osób')}
      </button>
    </div>
  );
  return (
    <>
      <header className="gl-top">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          ‹ {group?.name ?? 'Zajęcia'}
        </button>
        <span className="small muted">{classWhen(cls)}</span>
        {onReopen && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onReopen}>
            Wróć do zajęć
          </button>
        )}
      </header>
      <div>
        <h2 className="gl-title">Podsumowanie zajęć</h2>
        <p className="small muted">{[cls.name ?? group?.name, sum.workoutName].filter(Boolean).join(' · ')} · zapisane w historii każdej osoby</p>
      </div>
      <div className="gl-kpis">
        {kpis.map(([v, l]) => (
          <div key={l} className="card gl-kpi">
            <b className="num">{v}</b>
            <span className="small muted">{l}</span>
          </div>
        ))}
      </div>
      <div className={wide ? 'gl-split' : 'gl-col'}>
        <div className="gl-col">
          {sum.records.length > 0 && (
            <div className="card gl-rank">
              <span className="gl-cap">Rekordy</span>
              <ul className="rows">
                {sum.records.map((r, i) => (
                  <li key={i} className="row">
                    <span className="grow">
                      <b>{r.name}</b> <span className="small muted">{r.what}</span>
                    </span>
                    <b className="num">{r.text}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {sum.results.map((r, i) => (
            <div key={i} className="card gl-rank">
              <span className="gl-cap">{r.title}</span>
              <ul className="rows">
                {r.rows.map((x) => (
                  <li key={x.id} className="row">
                    <span className="gl-place num">{x.place}</span>
                    <span className="grow">
                      <b>{x.name}</b> {x.record && <Tag tone="ok">rekord</Tag>}
                    </span>
                    <b className="num">{x.text}</b>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {people}
        </div>
        <div className="gl-col">
          {message}
          {guests.map((g) => (
            <div key={g.id} className="card gl-guest">
              <div className="between">
                <b>{firstName(g.name)} · gość</b>
                {g.guest?.invitedAt && <Tag tone="ok">zaproszony</Tag>}
              </div>
              {g.guest?.lines.length ? <p className="small muted">Dziś: {g.guest.lines.join(' · ')}</p> : <p className="small muted">Bez zapisanych serii.</p>}
              <button type="button" className="btn btn-secondary btn-block" onClick={() => setInvite(g)}>
                {g.guest?.invitedAt ? 'Zaproś jeszcze raz' : 'Zaproś na tydzień próbny'}
              </button>
            </div>
          ))}
          {sum.todo.length > 0 && (
            <div className="card gl-rank">
              <span className="gl-cap">Do zrobienia po zajęciach</span>
              <ul className="gl-todo">
                {sum.todo.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
      {onOpenClass && <RepeatClassCard cls={cls} group={group} onOpenClass={onOpenClass} />}
      <button type="button" className="btn btn-secondary btn-lg btn-block" onClick={onBack}>
        Gotowe
      </button>
      {invite && <InviteSheet cls={cls} sum={sum} person={invite} live={live} group={group} onClose={() => setInvite(null)} />}
    </>
  );
}

/** Gość po zajęciach: tydzień próbny z dzisiejszym treningiem, link, kod QR i zgłoszenie w „Zainteresowanych”. */
function InviteSheet({ cls, sum, person, live, group, onClose }: { cls: GroupClass; sum: ClassSummary; person: SummaryPerson; live?: LiveState; group?: Group; onClose: () => void }) {
  const { db, apply, saveLead, toast } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [code, setCode] = useState('');
  const first = firstName(person.name);
  const workout = useMemo((): TrialWorkout => {
    const fromLive = live?.ex.map((e) => ({ name: e.name, dose: `${e.sets} × ${e.timed && /^\d+$/.test(e.reps) ? `${e.reps} s` : e.reps}` })) ?? [];
    const w = group?.plan?.workouts.find((x) => x.id === cls.workoutId) ?? group?.plan?.workouts[0];
    const fromPlan = w?.exercises.map((e) => ({ name: e.name, dose: `${e.sets} × ${e.reps}` })) ?? [];
    const exercises = (fromLive.length ? fromLive : fromPlan).slice(0, 12);
    return exercises.length ? { name: `Po zajęciach: ${cls.name ?? group?.name}`, note: 'To samo, co robiliśmy razem na zajęciach.', exercises } : defaultTrialWorkout(db.library);
  }, [live, group, cls, db.library]);
  const link = code ? linkFor(code) : '';
  const text = `Cześć ${first}! Dzięki za dzisiejsze zajęcia. Tu masz tydzień próbny: trening i czat ze mną. Link działa 7 dni: ${link}`;
  const make = async () => {
    setBusy(true);
    setErr('');
    try {
      const leadId = newLeadId();
      const lead = newLead({ name: person.name, phone: person.guest?.phone, goal: `Gość na zajęciach: ${cls.name ?? group?.name}`, note: [person.guest?.health && person.guest.health !== 'brak' ? `Zdrowie: ${person.guest.health}` : '', ...(person.guest?.lines ?? [])].filter(Boolean).join(' · ') || undefined, source: 'reczne' }, leadId);
      const saved = await saveLead(lead);
      const p = await createTrial({ name: person.name, ...(saved ? { leadId } : {}), workout });
      if (!p.code) throw new Error('Tydzień próbny utworzony, ale kod nie wrócił. Znajdziesz go w „Zainteresowanych”.');
      setCode(p.code);
      await apply([put('group_classes', { ...cls, summary: { ...sum, people: sum.people.map((x) => (x.id === person.id && x.guest ? { ...x, guest: { ...x.guest, invitedAt: new Date().toISOString() } } : x)), todo: sum.todo.filter((t) => !t.startsWith(`${first} (gość)`)) } })]);
    } catch (e) {
      setErr((e as Error).message || 'Nie udało się utworzyć zaproszenia.');
    } finally {
      setBusy(false);
    }
  };
  const qr = useMemo(() => (link ? encodeQr(link, { ecc: 'M' }) : null), [link]);
  return (
    <Sheet label={`Zaproszenie: ${first}`} onClose={onClose}>
      <SheetTop title={`Zaproś: ${first}`} sub="Tydzień próbny: dzisiejszy trening w telefonie i rozmowa z Tobą przez 7 dni, bez zakładania konta." onClose={onClose} />
      {err && <p className="auth-error small">{err}</p>}
      {!code ? (
        <>
          <div className="gl-hint">
            <span className="small muted">Co dostanie</span>
            <p>
              <b>{workout.name}</b>
            </p>
            <p className="small muted">{workout.exercises.map((e) => `${e.name} ${e.dose}`).join(' · ')}</p>
          </div>
          <p className="small muted">{first} trafi też na listę „Zainteresowani”, żeby nie zginąć po zajęciach.</p>
          <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => void make()}>
            {busy ? 'Tworzę zaproszenie…' : 'Utwórz zaproszenie'}
          </button>
        </>
      ) : (
        <>
          <div className="gl-qr">
            {qr && (
              <svg viewBox={`0 0 ${qr.size + 8} ${qr.size + 8}`} role="img" aria-label="Kod QR z linkiem do tygodnia próbnego">
                <rect width="100%" height="100%" fill="#fff" />
                <path d={qrSvgPath(qr, 4)} fill="#000" />
              </svg>
            )}
            <div className="gl-col">
              <span className="small muted">Niech zeskanuje aparatem albo wyślij link</span>
              <b className="num">{formatTrialCode(code)}</b>
              <span className="small gl-break">{link}</span>
            </div>
          </div>
          <div className="gl-actions wrap">
            <button
              type="button"
              className="btn btn-secondary btn-lg grow"
              onClick={() => {
                void navigator.clipboard?.writeText(text).then(
                  () => toast('Skopiowano wiadomość z linkiem.'),
                  () => toast('Nie udało się skopiować. Zaznacz link ręcznie.'),
                );
              }}
            >
              <Icon name="copy" size={16} /> Kopiuj wiadomość
            </button>
            {person.guest?.phone && (
              <a className="btn btn-primary btn-lg grow" href={`sms:${person.guest.phone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(text)}`}>
                Wyślij SMS
              </a>
            )}
          </div>
          <p className="small muted">Link i kod widać tylko teraz. Później nowy link wyślesz z listy „Zainteresowani”.</p>
        </>
      )}
    </Sheet>
  );
}
