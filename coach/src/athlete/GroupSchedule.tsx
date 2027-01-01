import { useMemo, useState } from 'react';
import { Icon, Tag } from '../components/ui';
import { Sheet } from '../components/Sheet';
import type { Client, Group } from '../domain';
import { useStore } from '../data/store';
import { fmtDay, fmtLong, fmtWeekday, plural } from '../format';
import { addDays, todayISO, weekStart } from '../lib/dates';
import { isFemale } from '../lib/gender';
import { exLine, memberCell, planWeek } from '../lib/groupPlan';
import { DAY_SHORT, canChange, classEnd, counts, hm, memberData, myGroups, myStatus, occurrences, slotsLabel, type Occurrence } from '../lib/groups';
import { askLevelText, levelsOf, otherLevel } from '../lib/oneOffClass';
import '../styles/grupy.css';

/*
 * Zajęcia grupowe u podopiecznego: karta w zakładce „Trener”, grafik tygodnia z zapisem jednym dotknięciem (104),
 * zapis / wypisanie / lista rezerwowa (36) i „Moje grupy” (skład po imieniu, terminy, mój ciężar w planie grupy).
 * Ekran korzysta wyłącznie z danych w wersji dla podopiecznego (lib/groups.ts: memberData).
 */

const wolne = (n: number) => `${n} ${plural(n, 'wolne', 'wolne', 'wolnych')}`;
const zajec = (n: number) => `${n} ${plural(n, 'zajęcia', 'zajęcia', 'zajęć')}`;

function useMemberData(client: Client) {
  const { db } = useStore();
  return useMemo(() => memberData(db, client.id), [db, client.id]);
}

export function GroupClassesCard({ client }: { client: Client }) {
  const { db } = useStore();
  const { groups, classes } = useMemberData(client);
  const today = todayISO();
  const [week, setWeek] = useState(false);
  const [mine, setMine] = useState(false);
  const own = myGroups(groups, client.id);
  const next = useMemo(
    () => occurrences(groups, classes, today, addDays(today, 13)).filter((o) => !o.cls.cancelled && classEnd(o.cls).getTime() > Date.now() && ['in', 'wait'].includes(myStatus(o.cls, o.group, client.id))).slice(0, 3),
    [groups, classes, today, client.id],
  );
  if (!groups.length && !classes.length) return null;
  const loc = (id?: string) => db.locations.find((l) => l.id === id)?.name;
  return (
    <section className="card grp-acard" aria-label="Zajęcia grupowe">
      <div className="between">
        <h3>Zajęcia grupowe</h3>
        {own.length > 0 && (
          <button type="button" className="link small" onClick={() => setMine(true)}>
            Moje grupy ({own.length})
          </button>
        )}
      </div>
      {next.length === 0 ? (
        <p className="small muted">Nie masz zapisów na najbliższe dwa tygodnie. Zajrzyj do grafiku.</p>
      ) : (
        <ul className="rows">
          {next.map((o) => (
            <li key={o.cls.id} className="row grp-arow">
              <b className="grp-time">{o.cls.date === today ? 'dziś' : `${fmtWeekday(o.cls.date)} ${fmtDay(o.cls.date)}`}</b>
              <span className="grow">
                <b>{o.cls.name}</b>
                <span className="small muted">{[hm(o.cls.time), `${o.cls.duration ?? 60} min`, loc(o.cls.locationId ?? o.group?.locationId)].filter(Boolean).join(' · ')}</span>
              </span>
              {myStatus(o.cls, o.group, client.id) === 'wait' ? <Tag tone="neutral">rezerwa</Tag> : <Tag tone="ok">jesteś</Tag>}
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn-secondary btn-block" onClick={() => setWeek(true)}>
        Grafik tygodnia i zapisy
      </button>
      {week && <WeekSheet client={client} onClose={() => setWeek(false)} />}
      {mine && <MyGroupsSheet client={client} groups={own} onClose={() => setMine(false)} />}
    </section>
  );
}

function WeekSheet({ client, onClose }: { client: Client; onClose: () => void }) {
  const { db, classSignup, sendClientNote, ask, toast } = useStore();
  const { groups, classes } = useMemberData(client);
  const today = todayISO();
  const [start, setStart] = useState(() => weekStart(today));
  const [busy, setBusy] = useState<string | null>(null);
  const end = addDays(start, 6);
  const occ = useMemo(() => occurrences(groups, classes, start, end), [groups, classes, start, end]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const byDay = days.map((d) => ({ d, list: occ.filter((o) => o.cls.date === d) })).filter((x) => x.list.length);
  const mineCount = occ.filter((o) => !o.cls.cancelled && myStatus(o.cls, o.group, client.id) === 'in').length;
  const fem = isFemale(client);
  const range = `${Number(start.slice(8))}${start.slice(5, 7) !== end.slice(5, 7) ? ` ${new Date(`${start}T12:00:00`).toLocaleDateString('pl-PL', { month: 'short' })}` : ''}–${new Date(`${end}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })}`;

  const change = async (o: Occurrence, on: boolean) => {
    if (busy) return;
    const { cls } = o;
    if (!on) {
      const wait = myStatus(cls, o.group, client.id) === 'wait';
      if (!(await ask(wait ? `Zrezygnować z listy rezerwowej: ${cls.name}, ${fmtLong(cls.date)}, ${hm(cls.time)}?` : `Wypisać Cię z zajęć: ${cls.name}, ${fmtLong(cls.date)}, ${hm(cls.time)}? Twoje miejsce może zająć ktoś z listy rezerwowej.`, { confirm: wait ? 'Zrezygnuj' : 'Wypisz mnie', danger: false }))) return;
    }
    setBusy(cls.id);
    const saved = await classSignup(client.id, { id: cls.id, groupId: cls.groupId, date: cls.date, time: cls.time }, on);
    setBusy(null);
    if (!saved) return;
    const st = saved.signups.find((s) => s.clientId === client.id)?.status;
    toast(!on ? 'Wypisano. Trener widzi zmianę na liście.' : st === 'wait' ? 'Jesteś na liście rezerwowej. Wejdziesz, gdy zwolni się miejsce.' : `${fem ? 'Zapisana' : 'Zapisany'}: ${cls.name}, ${fmtWeekday(cls.date)} ${hm(cls.time)}.`);
  };

  // zajęcia na innym poziomie niż grupa podopiecznego: bez zapisu, najpierw pytanie do trenera (104)
  const levels = useMemo(() => levelsOf(groups, client.id), [groups, client.id]);
  const askTrainer = async (o: Occurrence, level: string) => {
    if (busy) return;
    const text = askLevelText(o.cls, level, levels);
    if (!(await ask(`Wysłać pytanie do trenera?\n\n„${text}”\n\nJeśli się zgodzi, dopisze Cię do listy.`, { confirm: 'Wyślij pytanie', danger: false }))) return;
    setBusy(o.cls.id);
    await sendClientNote(client.id, text);
    setBusy(null);
  };

  return (
    <Sheet label="Grafik zajęć grupowych" onClose={onClose}>
      <div className="between sheet-top">
        <h2>Zajęcia grupowe</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="between grp-weeknav">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStart(addDays(start, -7))} disabled={start <= addDays(weekStart(today), -56)} aria-label="Poprzedni tydzień">
          <Icon name="chevL" size={14} /> {fmtDay(addDays(start, -7))}
        </button>
        <b aria-live="polite">{range}</b>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStart(addDays(start, 7))} disabled={start >= addDays(weekStart(today), 56)} aria-label="Następny tydzień">
          {fmtDay(addDays(start, 7))} <Icon name="chevR" size={14} />
        </button>
      </div>
      <div className="grp-days" role="list" aria-label="Dni tygodnia">
        {days.map((d, i) => {
          const has = occ.some((o) => o.cls.date === d);
          const my = occ.some((o) => o.cls.date === d && !o.cls.cancelled && myStatus(o.cls, o.group, client.id) === 'in');
          return (
            <button key={d} type="button" role="listitem" className={`grp-day${d === today ? ' today' : ''}${my ? ' mine' : ''}`} disabled={!has} onClick={() => document.getElementById(`grp-d-${d}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} aria-label={`${fmtLong(d)}${has ? '' : ', brak zajęć'}${my ? ', jesteś zapisany' : ''}`}>
              <span>{DAY_SHORT[i]}</span>
              <b>{Number(d.slice(8))}</b>
              <i className={has ? 'on' : ''} />
            </button>
          );
        })}
      </div>
      {byDay.length === 0 && <p className="small muted grp-empty">W tym tygodniu nie ma zajęć grupowych.</p>}
      {byDay.map(({ d, list }) => (
        <section key={d} id={`grp-d-${d}`} className="grp-dsec">
          <h3 className="eyebrow">{fmtLong(d)}</h3>
          <ul className="card rows">
            {list.map((o) => {
              const { cls, group } = o;
              const st = myStatus(cls, group, client.id);
              const n = counts(cls, group);
              const member = !!group?.view?.member;
              const can = canChange(cls);
              const other = can ? otherLevel(cls, group, levels, client.id) : null;
              const asked = !!other && (client.inbox ?? []).some((x) => x.text === askLevelText(cls, other, levels));
              const place = db.locations.find((l) => l.id === (cls.locationId ?? group?.locationId))?.name;
              const sub = [`${cls.duration ?? 60} min`, member ? 'Twoja grupa' : n.free > 0 ? wolne(n.free) : 'komplet', !member && !other && (cls.level ?? group?.level)].filter(Boolean).join(' · ');
              return (
                <li key={cls.id} className={`row grp-arow${cls.cancelled ? ' off' : ''}`}>
                  <b className="grp-time">{hm(cls.time)}</b>
                  <span className="grow" title={place}>
                    <b>{cls.name}</b>
                    <span className="small muted">{sub}</span>
                    {other && <span className="small grp-other">inny poziom: {other}</span>}
                    {cls.note && <span className="small muted">{cls.note}</span>}
                    {st === 'wait' && n.waiting > 0 && <span className="small muted">w rezerwie: {n.waiting} {plural(n.waiting, 'osoba', 'osoby', 'osób')}</span>}
                  </span>
                  {cls.cancelled ? (
                    <Tag tone="muted">odwołane</Tag>
                  ) : !can ? (
                    st === 'in' ? <Tag tone="ok">{cls.attendance?.[client.id] ? 'obecność' : fem ? 'zapisana' : 'zapisany'}</Tag> : null
                  ) : st === 'in' ? (
                    <button type="button" className="grp-pill ok" disabled={busy === cls.id} onClick={() => void change(o, false)} aria-label={`Jesteś na liście: ${cls.name}. Dotknij, żeby się wypisać.`}>
                      jesteś
                    </button>
                  ) : st === 'wait' ? (
                    <button type="button" className="grp-pill" disabled={busy === cls.id} onClick={() => void change(o, false)} aria-label={`Jesteś w rezerwie: ${cls.name}. Dotknij, żeby zrezygnować.`}>
                      w rezerwie
                    </button>
                  ) : st === 'out' ? (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy === cls.id} onClick={() => void change(o, true)}>
                      Wróć
                    </button>
                  ) : other ? (
                    asked ? (
                      <Tag tone="muted">zapytano</Tag>
                    ) : (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={busy === cls.id} onClick={() => void askTrainer(o, other)} aria-label={`Inny poziom: ${cls.name}. Zapytaj trenera, czy możesz przyjść.`}>
                        Zapytaj trenera
                      </button>
                    )
                  ) : n.free > 0 ? (
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy === cls.id} onClick={() => void change(o, true)}>
                      Zapisz
                    </button>
                  ) : (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy === cls.id} onClick={() => void change(o, true)} title="Dopisz mnie do listy rezerwowej">
                      Rezerwa
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="grp-weeksum">
        Ten tydzień: <b>{zajec(mineCount)}</b>
      </p>
      <p className="small muted">„Jesteś” oznacza miejsce na liście. Dotknij, żeby się wypisać. Przy komplecie możesz dopisać się do listy rezerwowej: wejdziesz, gdy ktoś zwolni miejsce.</p>
    </Sheet>
  );
}

function MyGroupsSheet({ client, groups, onClose }: { client: Client; groups: Group[]; onClose: () => void }) {
  const { db } = useStore();
  const today = todayISO();
  return (
    <Sheet label="Moje grupy" onClose={onClose}>
      <div className="between sheet-top">
        <h2>Moje grupy</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {groups.map((g) => {
        const week = g.plan ? planWeek(g.plan, today) : null;
        const names = g.view?.names ?? [];
        return (
          <section key={g.id} className="card grp-mine">
            <div className="between">
              <h3>{g.name}</h3>
              {g.level && <Tag tone="neutral">{g.level}</Tag>}
            </div>
            <p className="small muted">{[slotsLabel(g.slots, true), db.locations.find((l) => l.id === g.locationId)?.name].filter(Boolean).join(' · ')}</p>
            {names.length > 0 && <p className="small">W grupie: {names.join(', ')}</p>}
            {g.plan && (
              <>
                <span className="eyebrow">
                  {g.plan.name}
                  {week ? ` · tydzień ${week.week} z ${week.of}` : ''} · Twoje ciężary
                </span>
                {g.plan.workouts.map((w) => (
                  <div key={w.id} className="grp-mine-w">
                    <b>{w.name}</b>
                    <ul>
                      {w.exercises.map((e) => {
                        const cell = memberCell(g.plan!, e, client.id);
                        return (
                          <li key={e.id} className="between small">
                            <span>
                              {cell.skip ? <s>{e.name}</s> : cell.exception?.swapName ?? e.name}
                              <span className="muted"> · {exLine(e)}</span>
                            </span>
                            <b>{e.noLoad ? '' : cell.skip ? 'pomijasz' : cell.load ? `${cell.load.replace('.', ',')} kg` : ''}</b>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
                {(g.plan.exceptions ?? []).some((x) => x.note) && <p className="small muted">Uwagi trenera dla Ciebie: {(g.plan.exceptions ?? []).filter((x) => x.note).map((x) => x.note).join('; ')}</p>}
              </>
            )}
          </section>
        );
      })}
    </Sheet>
  );
}
