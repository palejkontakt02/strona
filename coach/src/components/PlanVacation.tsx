/**
 * 117. Urlop podopiecznego: przy dłuższej nieobecności trener decyduje, co z planem. Pauza przesuwa resztę planu
 * (nic nie przepada), „biegnie dalej” zostawia daty. Do tego opcjonalny lekki plan na wyjazd i wiadomość do
 * podopiecznego. Logika: lib/vacation.ts.
 */
import { useMemo, useState } from 'react';
import type { Client, CoachReply, Plan, TrainingSession } from '../domain';
import { put } from '../data/db';
import { addExtraWorkout, savePlan } from '../data/ops';
import { applyChanges } from '../data/db';
import { useStore } from '../data/store';
import { plural, uid } from '../format';
import { validAbsences } from '../lib/absence';
import { todayISO } from '../lib/dates';
import { recordVersion } from '../lib/planHistory';
import { TRAVEL_KINDS, absenceDays, applyVacation, cancelledIn, rangeText, travelWorkouts, vacationCardText, vacationDecision, vacationMessage, vacationOptions, vacationToDecide, type TravelKind, type VacationMode } from '../lib/vacation';
import { Icon, Tag } from './ui';
import '../styles/r10-plany.css';

const dm = (iso?: string) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }) : '');

/** Czy dla tej osoby i planu pokazujemy kartę urlopu (wtedy zwykłe „Przesunąć plan o N dni?” jest zbędne). */
export function vacationCardShown(client: Client, plan: Plan, today = todayISO()): boolean {
  const list = validAbsences(client.absences);
  return !!vacationToDecide(list, plan, today) || list.some((a) => a.to >= today && !!vacationDecision(plan, a));
}

export function VacationCard({ client, plan, sessions }: { client: Client; plan: Plan; sessions: TrainingSession[] }) {
  const { db, apply, toast } = useStore();
  const today = todayISO();
  const list = validAbsences(client.absences);
  const a = vacationToDecide(list, plan, today);
  const decided = list.filter((x) => x.to >= today).map((x) => ({ a: x, v: vacationDecision(plan, x) })).find((x) => x.v);
  const [mode, setMode] = useState<VacationMode>('pause');
  const [travelOn, setTravelOn] = useState(false);
  const [kind, setKind] = useState<TravelKind>('none');
  const [notify, setNotify] = useState(true);
  const opts = useMemo(() => (a ? vacationOptions(plan, a, sessions, today) : null), [plan, a, sessions, today]);
  const first = client.name.split(' ')[0];

  if (!a || !opts) {
    if (!decided?.v) return null;
    const t = vacationCardText(decided.v);
    return (
      <div className="r10-vac r10-vac-done" role="status">
        <Icon name="check" size={16} />
        <span>
          <b>Urlop {rangeText(decided.a)}: {decided.v.mode === 'pause' ? 'plan wstrzymany' : 'plan biegnie dalej'}.</b>{' '}
          <span className="muted small">
            {t?.text.replace('Nic Ci nie przepada. ', '').replace('zaczynasz', `${first} zaczyna`).replace('wracasz', `${first} wraca`)}
            {decided.v.travel ? ' Na wyjazd ma trzy lekkie treningi.' : ''}
          </span>
        </span>
      </div>
    );
  }

  const days = absenceDays(a);
  const cancelled = cancelledIn(db.appointments, client.id, a);
  const save = async () => {
    const next = applyVacation(plan, a, mode, sessions, today, travelOn ? kind : undefined);
    const v = vacationDecision(next, a)!;
    let changes = [...savePlan(db, next), ...recordVersion(db, plan, next, mode === 'pause' ? `Urlop ${rangeText(a)}: plan wstrzymany i przesunięty o ${opts.pause.days} dni` : `Urlop ${rangeText(a)}: plan biegnie dalej`)];
    if (travelOn) {
      // treningi na wyjazd trafiają na listę „poza planem”, każdy ze swoją datą w czasie urlopu
      let cur = applyChanges(db, changes);
      for (const w of travelWorkouts(kind, a, today)) {
        const ch = addExtraWorkout(cur, client.id, w);
        changes = [...changes, ...ch];
        cur = applyChanges(cur, ch);
      }
    }
    if (notify) {
      const r: CoachReply = { id: uid(), at: new Date().toISOString(), text: vacationMessage(v) };
      const c = applyChanges(db, changes).clients.find((x) => x.id === client.id) ?? client;
      changes = [...changes, put('clients', { ...c, replies: [...(c.replies ?? []), r].slice(-200) })];
    }
    const before = db;
    if (!(await apply(changes))) return;
    toast(`Zapisano${notify ? `, ${first} dostaje wiadomość` : ''}. ${mode === 'pause' ? (v.resume ? `Plan rusza znów ${dm(v.resume.date)}.` : `Plan stoi do ${dm(a.to)}.`) : 'Daty planu bez zmian.'}`, {
      label: 'Cofnij',
      run: () => {
        const extraNow = before.plans.find((p) => p.clientId === client.id && p.extra);
        const made = applyChanges(before, changes).plans.find((p) => p.clientId === client.id && p.extra);
        void apply([put('plans', plan), ...(extraNow ? [put('plans', extraNow)] : made ? [{ op: 'del' as const, col: 'plans' as const, id: made.id }] : []), put('clients', before.clients.find((x) => x.id === client.id) ?? client)], 'Cofnięto decyzję o urlopie.');
      },
    });
  };

  return (
    <section className="r10-vac" aria-label="Urlop podopiecznego">
      <div className="r10-ending-head">
        <Icon name="calendar" size={16} />
        <span>
          <b>
            {first}: {a.reason === 'urlop' ? 'urlop' : `nieobecność (${a.reason})`} {rangeText(a)}
          </b>
          <span className="muted small">
            {' '}· {days} {plural(days, 'dzień', 'dni', 'dni')}
            {cancelled ? ` · ${cancelled} ${plural(cancelled, 'wizyta odwołana', 'wizyty odwołane', 'wizyt odwołanych')}` : ''}
          </span>
        </span>
      </div>
      <p className="r10-ending-q">
        <strong>Co z planem?</strong>{' '}
        <span className="muted small">
          {opts.hit ? `Na urlop wypada ${opts.hit} ${plural(opts.hit, 'trening', 'treningi', 'treningów')} planu${opts.lostWeeks.length ? ` (${opts.lostWeeks.join(', ').toLowerCase()})` : ''}.` : 'Żaden trening planu nie wypada na te dni.'}
        </span>
      </p>
      <div className="r10-ways" role="radiogroup" aria-label="Co z planem na czas urlopu">
        <div className={`r10-way ${mode === 'pause' ? 'on' : ''}`}>
          <label className="r10-way-main">
            <input type="radio" name={`vac-${plan.id}`} checked={mode === 'pause'} onChange={() => setMode('pause')} />
            <span>
              <b>Plan stoi i wraca po urlopie</b>
              <span className="muted small">
                nic nie przepada{opts.pause.resume ? `, ${opts.pause.resume.week.toLowerCase()} zaczyna się ${dm(opts.pause.resume.date)}` : ''}
                {opts.pause.end ? `, koniec planu ${dm(opts.pause.end)}` : ''}
              </span>
            </span>
          </label>
          {mode === 'pause' && opts.timeline.length > 1 && (
            <ol className="r10-timeline" aria-label="Plan po przesunięciu">
              {opts.timeline.map((t, i) => (
                <li key={i} className={`${t.vacation ? 'is-vac' : ''} ${t.current ? 'is-cur' : ''}`}>
                  <span>{t.label}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className={`r10-way ${mode === 'run' ? 'on' : ''}`}>
          <label className="r10-way-main">
            <input type="radio" name={`vac-${plan.id}`} checked={mode === 'run'} onChange={() => setMode('run')} />
            <span>
              <b>Plan biegnie dalej</b>
              <span className="muted small">{opts.hit ? `${opts.hit} ${plural(opts.hit, 'trening przepada', 'treningi przepadają', 'treningów przepada')}, daty zostają` : 'daty zostają bez zmian'}</span>
            </span>
          </label>
        </div>
      </div>
      <label className="r10-check">
        <input type="checkbox" checked={travelOn} onChange={(e) => setTravelOn(e.target.checked)} />
        <span>
          Lekki plan na wyjazd <span className="muted small">trzy krótkie treningi, dla chętnych</span>
        </span>
      </label>
      {travelOn && (
        <div className="r10-chips" role="group" aria-label="Rodzaj treningów na wyjazd">
          {TRAVEL_KINDS.map(([k, t, hint]) => (
            <button key={k} type="button" className={`chip ${kind === k ? 'active' : ''}`} aria-pressed={kind === k} title={hint} onClick={() => setKind(k)}>
              {t}
            </button>
          ))}
        </div>
      )}
      <label className="r10-check">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
        <span>Wyślij wiadomość o decyzji</span>
      </label>
      {notify && (
        <p className="r10-quote small">
          <Tag tone="muted">{first} zobaczy</Tag> {vacationMessage(vacationDecision(applyVacation(plan, a, mode, sessions, today, travelOn ? kind : undefined), a)!)}
        </p>
      )}
      <div className="pt-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()}>
          {notify ? 'Zapisz i powiadom' : 'Zapisz'}
        </button>
      </div>
    </section>
  );
}
