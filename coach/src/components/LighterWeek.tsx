import { useState } from 'react';
import type { Plan } from '../domain';
import { clientById, plansOf, savePlan, sessionsOf } from '../data/ops';
import { put, type Change } from '../data/db';
import { useStore } from '../data/store';
import { fmtDay, plural } from '../format';
import { addDays, todayISO, weekStart } from '../lib/dates';
import { currentPlan, nextWorkout } from '../lib/plan';
import { recordVersion } from '../lib/planHistory';
import { LIGHTER_LABEL, LIGHTER_MODES, lighterBlocked, lighterPreview, lighterWeekPlan, pickWeek, type LighterMode, type WeekPick } from '../lib/lighterWeek';
import { Modal, Seg, Tag } from './ui';

const PICKS: [WeekPick, string][] = [
  ['current', 'Bieżący'],
  ['next', 'Następny'],
  ['date', 'Wybierz datę'],
];
const pickLabels = PICKS.map(([, l]) => l);
const modeLabels = LIGHTER_MODES.map(([, l]) => l);

/** Daty tygodnia `wi` planu (pn–nd), gdy plan ma start. */
function weekDates(plan: Plan, wi: number): string {
  if (!plan.startDate) return '';
  const mon = addDays(weekStart(plan.startDate), wi * 7);
  // plan po terminie: daty z kalendarza planu już minęły, nie mylimy nimi
  if (addDays(mon, 6) < todayISO()) return '';
  return `${fmtDay(mon)} – ${fmtDay(addDays(mon, 6))}`;
}

/**
 * „Lżejszy tydzień”: wybrany tydzień aktywnego planu jednej albo kilku osób z mniejszą liczbą serii (−40%),
 * ciężarem (−15%) albo oboma. Podgląd zmian, potem zapis tylko tego tygodnia (z etykietą widoczną u podopiecznego).
 * `plan` — konkretny plan (z karty planu); bez niego — aktywny plan każdej osoby.
 */
export function LighterWeekModal({ clientIds, plan: fixed, onClose, initial }: { clientIds: string[]; plan?: Plan; onClose: () => void; /** Ustawienia na start (np. z karty przeciążenia na pulpicie). */ initial?: { pick?: WeekPick; date?: string; mode?: LighterMode } }) {
  const { db, apply, toast } = useStore();
  const today = todayISO();
  const [pick, setPick] = useState<WeekPick>(initial?.pick ?? 'current');
  const [date, setDate] = useState(initial?.date ?? addDays(weekStart(today), 7));
  const [mode, setMode] = useState<LighterMode>(initial?.mode ?? 'sets');
  const single = clientIds.length === 1;

  const targets = clientIds.map((id) => {
    const client = clientById(db, id);
    const plan = fixed && fixed.clientId === id ? fixed : currentPlan(plansOf(db, id));
    const nx = plan ? nextWorkout(plan, sessionsOf(db, id)) : null;
    const wi = plan ? pickWeek(plan, pick, today, nx ? plan.weeks.indexOf(nx.week) : null, date) : null;
    const blocked = lighterBlocked(plan, wi);
    return { id, client, plan, wi, blocked };
  });
  const ok = targets.filter((t) => !t.blocked && t.plan && t.wi != null);

  const save = async () => {
    if (!ok.length) return toast(single ? `Nie da się: ${targets[0]?.blocked ?? 'brak planu'}.` : 'Żadna z zaznaczonych osób nie ma pasującego tygodnia.');
    const at = new Date().toISOString();
    const changes: Change[] = ok.flatMap((t) => {
      const next = lighterWeekPlan(t.plan!, t.wi!, mode, at);
      return [...savePlan(db, next), ...recordVersion(db, t.plan!, next, `${LIGHTER_LABEL}: ${next.weeks[t.wi!].name}`)];
    });
    const before = ok.map((t) => t.plan!);
    const msg = single
      ? `${ok[0].plan!.weeks[ok[0].wi!].name}: ${LIGHTER_LABEL.toLowerCase()} (${{ sets: 'mniej serii', load: 'lżejszy ciężar', both: 'mniej serii i ciężaru' }[mode]}).`
      : `${LIGHTER_LABEL} dla ${ok.length} ${plural(ok.length, 'osoby', 'osób', 'osób')}.`;
    if (!(await apply(changes))) return;
    toast(msg, { label: 'Cofnij', run: () => void apply(before.map((p) => put('plans', p)), 'Cofnięto lżejszy tydzień.') });
    onClose();
  };

  const one = single ? targets[0] : null;
  const rows = one?.plan && one.wi != null && !one.blocked ? lighterPreview(one.plan, one.wi, mode) : [];
  const byWorkout = rows.reduce<Map<string, typeof rows>>((m, r) => m.set(r.workout, [...(m.get(r.workout) ?? []), r]), new Map());

  return (
    <Modal title={single ? LIGHTER_LABEL : `${LIGHTER_LABEL} dla zaznaczonych (${clientIds.length})`} onClose={onClose} onSubmit={save} submitLabel={single ? 'Zapisz lżejszy tydzień' : `Zapisz (${ok.length})`}>
      <p className="muted small">Zmienia tylko wybrany tydzień planu. Podopieczny zobaczy etykietę „{LIGHTER_LABEL}”, a podpowiedzi ciężaru nie będą w nim dokładać.</p>
      <div className="field">
        <span>Tydzień</span>
        <Seg options={pickLabels} value={PICKS.find(([k]) => k === pick)![1]} onChange={(l) => setPick(PICKS.find(([, x]) => x === l)![0])} label="Tydzień" />
        {pick === 'date' && <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Dzień w tygodniu" />}
      </div>
      <div className="field">
        <span>Jak lżej</span>
        <Seg options={modeLabels} value={modeLabels[LIGHTER_MODES.findIndex(([m]) => m === mode)]} onChange={(l) => setMode(LIGHTER_MODES.find(([, x]) => x === l)![0])} label="Jak lżej" />
        <span className="muted small">{mode === 'sets' ? 'Z 4 serii zostają 2, z 3 zostają 2, z 5 zostają 3. Ciężar bez zmian.' : mode === 'load' ? 'Kilogramy i % maksa o 15% niżej. Liczba serii bez zmian.' : 'Mniej serii i niższy ciężar.'} Rozgrzewka bez zmian.</span>
      </div>
      {one ? (
        one.blocked ? (
          <p className="small lw-blocked">Nie da się: {one.blocked}.</p>
        ) : (
          <div className="lw-preview">
            <span className="eyebrow">
              Podgląd · {one.plan!.weeks[one.wi!].name}
              {weekDates(one.plan!, one.wi!) ? ` · ${weekDates(one.plan!, one.wi!)}` : ''}
            </span>
            {[...byWorkout].map(([name, list]) => (
              <div key={name} className="lw-workout">
                <b className="small">{name}</b>
                <ul className="lw-list">
                  {list.map((r, i) => (
                    <li key={i} className={`lw-row ${r.changed ? '' : 'is-same'}`}>
                      <span className="lw-name">{r.name}</span>
                      <span className="lw-change small">
                        <span className="muted">{r.before}</span> <span aria-hidden="true">→</span> <b>{r.after}</b>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="field">
          <span>Osoby</span>
          <ul className="lw-people">
            {targets.map((t) => (
              <li key={t.id} className={`lw-person ${t.blocked ? 'is-off' : ''}`}>
                <span className="grow">{t.client?.name ?? '—'}</span>
                {t.blocked ? (
                  <span className="muted small">{t.blocked}</span>
                ) : (
                  <Tag tone="accent">
                    {t.plan!.weeks[t.wi!].name}
                    {weekDates(t.plan!, t.wi!) ? ` · ${weekDates(t.plan!, t.wi!)}` : ''}
                  </Tag>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
