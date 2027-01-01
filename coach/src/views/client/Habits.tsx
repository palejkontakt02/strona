import { useCan } from '../../data/access';
import { SimpleFoodSettings } from './SimpleFoodSettings';
import { useState } from 'react';
import { Ring } from '../../components/ring';
import { Card, Empty, Icon, IconBtn, Tag } from '../../components/ui';
import type { Client, Habit, HabitSchedule } from '../../domain';
import { Chat } from '../../components/Chat';
import { CoachTargets } from '../../components/DayLog';
import { chatThread, trainerUnread } from '../../lib/comms';
import { useNav } from '../../nav';
import { put } from '../../data/db';
import { useStore } from '../../data/store';
import { fmtDay, plural, uid } from '../../format';
import { todayISO } from '../../lib/dates';
import { dayProgress, habitItemStreak, habitLibrary, habitRate, habitStreak, rangeProgress, scheduleLabel, WEEKDAYS } from '../../lib/habits';
import { NutritionTable } from './NutritionTable';

type Kind = HabitSchedule['kind'];

/** Formularz zadania: nazwa i kiedy (codziennie / dni tygodnia / dni miesiąca). */
function HabitForm({ initial, onSave, onCancel, protein, taken = [] }: { initial?: Habit; onSave: (h: Habit) => void; onCancel: () => void; protein?: number; taken?: string[] }) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [kind, setKind] = useState<Kind>(initial?.schedule.kind ?? 'daily');
  const [week, setWeek] = useState<number[]>(initial?.schedule.kind === 'week' ? initial.schedule.days : [1, 2, 3, 4, 5]);
  const [month, setMonth] = useState<number[]>(initial?.schedule.kind === 'month' ? initial.schedule.days : [1]);
  const toggle = (list: number[], d: number) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort((a, b) => a - b));
  const valid = title.trim() && (kind === 'daily' || (kind === 'week' ? week.length : month.length));
  const lib = habitLibrary(protein).filter((x) => !taken.includes(x.title.toLowerCase()));
  return (
    <div className="habit-form">
      {!initial && lib.length > 0 && (
        <div className="hb-lib" role="group" aria-label="Gotowe nawyki">
          {lib.map((x) => (
            <button key={x.key} type="button" className={`chip hb-chip ${title === x.title ? 'active' : ''}`} aria-pressed={title === x.title} onClick={() => setTitle(x.title)}>
              {x.title}
            </button>
          ))}
        </div>
      )}
      <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Wybierz gotowy albo wpisz własny, np. mobilność bioder 10 min" aria-label="Zadanie" autoFocus={!!initial} />
      <div className="seg" role="radiogroup" aria-label="Kiedy">
        {(
          [
            ['daily', 'Codziennie'],
            ['week', 'Dni tygodnia'],
            ['month', 'Dni miesiąca'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
            {l}
          </button>
        ))}
      </div>
      {kind === 'week' && (
        <div className="day-chips">
          {WEEKDAYS.map((w, i) => (
            <button key={w} type="button" aria-pressed={week.includes(i + 1)} className={week.includes(i + 1) ? 'active' : ''} onClick={() => setWeek(toggle(week, i + 1))}>
              {w}
            </button>
          ))}
          <button type="button" className="link small" onClick={() => setWeek(week.length === 7 ? [] : [1, 2, 3, 4, 5, 6, 7])}>
            {week.length === 7 ? 'wyczyść' : 'wszystkie'}
          </button>
        </div>
      )}
      {kind === 'month' && (
        <div className="day-chips month">
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <button key={d} type="button" aria-pressed={month.includes(d)} className={month.includes(d) ? 'active' : ''} onClick={() => setMonth(toggle(month, d))}>
              {d}
            </button>
          ))}
          <button type="button" className="link small" onClick={() => setMonth(month.length === 31 ? [] : Array.from({ length: 31 }, (_, i) => i + 1))}>
            {month.length === 31 ? 'wyczyść' : 'wszystkie'}
          </button>
        </div>
      )}
      <div className="actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Anuluj
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!valid}
          onClick={() =>
            onSave({
              id: initial?.id ?? uid(),
              title: title.trim(),
              since: initial?.since ?? todayISO(),
              schedule: kind === 'daily' ? { kind } : kind === 'week' ? { kind, days: week } : { kind, days: month },
            })
          }
        >
          Zapisz zadanie
        </button>
      </div>
    </div>
  );
}

/** Zadania dzienne podopiecznego: lista, ustawianie dni i koła postępu (dziś, 7 dni, 30 dni). */
export function ClientHabits({ client }: { client: Client }) {
  const { apply, ask } = useStore();
  const [editing, setEditing] = useState<Habit | 'new' | null>(null);
  const today = todayISO();
  const habits = (client.habits ?? []).filter((h) => !h.archived);
  // współpracownik: zadania i cele do czytania
  const readOnly = useCan().staff;
  const save = (list: Habit[], msg: string) => apply([put('clients', { ...client, habits: list })], msg);
  const day = dayProgress(client.habits, client.habitLog, today);
  const week = rangeProgress(client.habits, client.habitLog, today, 7);
  const month = rangeProgress(client.habits, client.habitLog, today, 30);
  const streak = habitStreak(client.habits, client.habitLog, today);
  const pct = (d: number, t: number) => (t ? d / t : 0);
  return (
    <Card
      title="Zadania dzienne"
      action={
        !editing && !readOnly && (
          <button className="btn btn-secondary btn-sm" onClick={() => setEditing('new')}>
            + Zadanie
          </button>
        )
      }
    >
      {habits.length > 0 && (
        <>
          <div className="habit-rings">
            <div>
              <Ring value={pct(day.done, day.total)} label={`Dziś ${day.done} z ${day.total}`}>
                <b>
                  {day.done}/{day.total}
                </b>
              </Ring>
              <span className="muted small">dziś</span>
            </div>
            <div>
              <Ring value={pct(week.done, week.total)} label={`7 dni: ${Math.round(pct(week.done, week.total) * 100)}%`}>
                <b>{Math.round(pct(week.done, week.total) * 100)}%</b>
              </Ring>
              <span className="muted small">ostatnie 7 dni</span>
            </div>
            <div>
              <Ring value={pct(month.done, month.total)} label={`30 dni: ${Math.round(pct(month.done, month.total) * 100)}%`}>
                <b>{Math.round(pct(month.done, month.total) * 100)}%</b>
              </Ring>
              <span className="muted small">ostatnie 30 dni</span>
            </div>
          </div>
          <p className="muted small center">
            % = odhaczone zadania. Dni ze wszystkim odhaczonym (ostatnie 7): {week.closed} z {week.active} · seria {streak} {plural(streak, 'dzień', 'dni', 'dni')} z rzędu
          </p>
          <div className="habit-days" role="group" aria-label="Ostatnie 14 dni">
            {rangeProgress(client.habits, client.habitLog, today, 14).perDay.map((d) => (
              <div key={d.date} title={`${fmtDay(d.date)}: ${d.done}/${d.total}`} className={d.total ? '' : 'off'}>
                <Ring value={d.total ? d.done / d.total : 0} size={26} stroke={4} label={`${fmtDay(d.date)}: ${d.done} z ${d.total}`} />
                <span aria-hidden="true">{new Date(`${d.date}T12:00:00`).getDate()}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {editing === 'new' && <HabitForm protein={client.targets?.protein} taken={habits.map((h) => h.title.toLowerCase())} onCancel={() => setEditing(null)} onSave={(h) => void save([...(client.habits ?? []), h], 'Dodano zadanie.').then((ok) => ok && setEditing(null))} />}
      {habits.length === 0 && !editing && <Empty>Zadania do odhaczania codziennie: kroki, woda, sen, mobilność.</Empty>}
      <ul className="rows">
        {habits.map((h) =>
          editing !== 'new' && editing?.id === h.id ? (
            <li key={h.id}>
              <HabitForm
                initial={h}
                onCancel={() => setEditing(null)}
                onSave={(n) => void save((client.habits ?? []).map((x) => (x.id === h.id ? n : x)), 'Zapisano zadanie.').then((ok) => ok && setEditing(null))}
              />
            </li>
          ) : (
            <li key={h.id} className="row">
              <div className="grow">
                <strong>{h.title}</strong>
                <div className="muted small">{scheduleLabel(h.schedule)}</div>
                <HabitStats habit={h} client={client} today={today} />
              </div>
              {(client.habitLog ?? []).some((d) => d.date === today && d.done.includes(h.id)) && <Tag tone="ok"><Icon name="check" size={12} /> dziś</Tag>}
              {!readOnly && <IconBtn icon="edit" label={`Edytuj „${h.title}”`} onClick={() => setEditing(h)} />}
              {!readOnly && <IconBtn
                icon="trash"
                label={`Usuń „${h.title}”`}
                danger
                onClick={async () => {
                  if (await ask(`Usunąć zadanie „${h.title}”? Historia odhaczeń zostanie w statystykach do dziś.`))
                    await save((client.habits ?? []).map((x) => (x.id === h.id ? { ...x, archived: true, archivedAt: today } : x)), 'Usunięto zadanie.');
                }}
              />}
            </li>
          ),
        )}
      </ul>
    </Card>
  );
}

const pctOf = (p: number | null) => (p == null ? '—' : `${Math.round(p * 100)}%`);
const tone = (p: number | null) => (p == null ? '' : p >= 0.8 ? 'ok-text' : p < 0.5 ? 'warn-text' : '');

/** Zgodność jednego nawyku (7 / 30 dni) i jego seria. */
function HabitStats({ habit, client, today }: { habit: Habit; client: Client; today: string }) {
  const w = habitRate(habit, client.habitLog, today, 7);
  const m = habitRate(habit, client.habitLog, today, 30);
  const s = habitItemStreak(habit, client.habitLog, today);
  return (
    <div className="hb-stats small">
      <span title={`Ostatnie 7 dni: ${w.done} z ${w.total}`}>
        7 dni <b className={tone(w.pct)}>{pctOf(w.pct)}</b>
      </span>
      <span title={`Ostatnie 30 dni: ${m.done} z ${m.total}`}>
        30 dni <b className={tone(m.pct)}>{pctOf(m.pct)}</b>
      </span>
      {s > 0 && (
        <span>
          seria <b>{s}</b> {plural(s, 'dzień', 'dni', 'dni')}
        </span>
      )}
    </div>
  );
}

/** Wątek z podopiecznym: jego wiadomości i odpowiedzi trenera (podopieczny widzi odpowiedzi u siebie). */
export function ClientInbox({ client }: { client: Client }) {
  const { openModal } = useNav();
  const unread = trainerUnread(client);
  // rozmowa zwinięta: na górze Przeglądu są liczby i sygnały, czat otwiera się na żądanie
  const [open, setOpen] = useState(false);
  const last = chatThread(client).at(-1);
  return (
    <section className={`card chat-panel chat-fold ${open ? 'is-open' : ''}`}>
      <button type="button" className="chat-fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <h4>
          Rozmowa{unread > 0 && <span className="chat-fold-new"> ({unread} {plural(unread, 'nowa', 'nowe', 'nowych')})</span>}
        </h4>
        {!open && last && (
          <span className="chat-fold-last small muted ellipsis">
            {last.from === 'coach' ? 'Ty: ' : ''}
            {last.text}
          </span>
        )}
        <span className="chat-fold-chev" aria-hidden>
          <Icon name={open ? 'chevU' : 'chevD'} size={16} />
        </span>
      </button>
      {open && <Chat client={client} side="coach" onOpenSession={(sessionId, exIndex) => openModal({ kind: 'review', sessionId, exIndex })} />}
    </section>
  );
}

/** Cele dzienne (makro, kroki, woda) i realizacja z ostatnich dni. */
export function ClientTargets({ client }: { client: Client }) {
  return (
    <>
    <Card title="Cele dzienne: jedzenie i ruch">
      <CoachTargets client={client} />
      <NutritionTable client={client} />
    </Card>
    <SimpleFoodSettings client={client} />
    </>
  );
}
