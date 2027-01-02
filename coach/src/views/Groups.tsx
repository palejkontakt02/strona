import { useMemo, useState, type ReactNode } from 'react';
import { Avatar, Empty, Field, Icon, Modal, Seg, Tag } from '../components/ui';
import { Sheet } from '../components/Sheet';
import type { Client, CoachReply, Group, GroupClass, GroupSlot } from '../domain';
import { del, put, type Change } from '../data/db';
import { useStore } from '../data/store';
import { fmtDay, fmtWeekday, plural, uid } from '../format';
import { useNav } from '../nav';
import { GroupLive, liveInProgress } from './live/GroupLive';
import { RepeatClassCard } from './live/RepeatClass';
import { addDays, todayISO, localDay } from '../lib/dates';
import { pastForm } from '../lib/gender';
import { planWeek } from '../lib/groupPlan';
import {
  DAY_SHORT, DEFAULT_CAPACITY, GROUP_LEVELS, announce, annStatus, attendance, attendanceInsights, attendanceOf, capacityOf, classEnd, counts, findClass, firstName, hm, nextOccurrence,
  occurrences, remindUnseen, roster, setMembers, setSignup, slotsLabel, sortSlots, staleClasses, withAttendance, type Attendance, type Occurrence,
} from '../lib/groups';
import { splitOneOff } from '../lib/oneOffClass';
import { ClassBuilder } from './ClassBuilder';
import { GroupTop, classWhen } from './groupBits';
import { GroupPlanView } from './GroupPlanView';
import { ClassMessageSheet, OneOffModal } from './OneOffClass';
import '../styles/grupy.css';

/* Podopieczni → „Grupy”: lista stałych grup, karta grupy i jej ekrany (plan, układ zajęć i sprzęt, frekwencja, ogłoszenia, lista zajęć). */

const osob = (n: number) => `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`;
const dateTime = (iso: string) => new Date(iso).toLocaleString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

type Screen = { k: 'card' } | { k: 'plan' } | { k: 'att' } | { k: 'ann' } | { k: 'blocks'; classId?: string } | { k: 'class'; classId: string } | { k: 'live'; classId: string };

export function GroupsView({ onPeople }: { onPeople: () => void }) {
  const { db } = useStore();
  const today = todayISO();
  const groups = useMemo(() => (db.groups ?? []).filter((g) => !g.archived).sort((a, b) => a.name.localeCompare(b.name, 'pl')), [db.groups]);
  const archived = (db.groups ?? []).filter((g) => g.archived);
  const classes = db.group_classes ?? [];
  const [sel, setSel] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ k: 'card' });
  const [edit, setEdit] = useState<Group | 'new' | null>(null);
  const [showArch, setShowArch] = useState(false);
  const group = (db.groups ?? []).find((g) => g.id === sel);
  // zajęcia jednorazowe (bez stałej grupy): wybrane zajęcia mają te same ekrany co termin grupy
  const [solo, setSolo] = useState<string | null>(null);
  const [soloEdit, setSoloEdit] = useState<GroupClass | 'new' | null>(null);
  const [showPast, setShowPast] = useState(false);
  const oneOff = useMemo(() => splitOneOff(classes), [classes]);
  const soloCls = classes.find((c) => c.id === solo && !c.groupId);
  const openSolo = (id: string) => {
    setSel(null);
    setSolo(id);
    window.scrollTo(0, 0); // lista zajęć jest nisko, a ekran zajęć zaczyna się od góry
    setScreen({ k: 'class', classId: id });
  };
  const open = (id: string) => {
    setSolo(null);
    setSel(id);
    setScreen({ k: 'card' });
  };
  const toCard = () => setScreen({ k: 'card' });
  const loc = (id?: string) => db.locations.find((l) => l.id === id)?.name;

  return (
    <div className={`master-detail grp-md ${group || soloCls ? 'show-detail' : ''}`}>
      <aside className="sidebar">
        <h2 className="cl-title">Podopieczni</h2>
        <div className="cl-mode grp-who">
          <Seg options={['Osoby', 'Grupy'] as const} value="Grupy" onChange={(v) => v === 'Osoby' && onPeople()} label="Podopieczni: osoby albo grupy" />
        </div>
        <div className="sidebar-row">
          <h2 className="grp-h">Moje grupy</h2>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit('new')}>
            + Nowa
          </button>
        </div>
        {groups.length === 0 ? (
          <Empty>Nie masz jeszcze żadnej stałej grupy. Stała grupa ma nazwę, skład, terminy, miejsce i poziom, a zajęcia tworzą się same ze stałych terminów.</Empty>
        ) : (
          <ul className="grp-list">
            {groups.map((g) => {
              const next = nextOccurrence(g, classes, today);
              const cap = capacityOf(undefined, g);
              const full = g.memberIds.length >= cap;
              const people = g.memberIds.map((id) => db.clients.find((c) => c.id === id)).filter((c): c is Client => !!c);
              return (
                <li key={g.id}>
                  <button type="button" className={`card grp-card${g.id === sel ? ' selected' : ''}`} onClick={() => open(g.id)} aria-current={g.id === sel}>
                    <span className="between">
                      <b className="grp-name ellipsis">{g.name}</b>
                      {full ? <Tag tone="warn">komplet</Tag> : next ? next.cls.date === today ? <Tag tone="accent">dziś {hm(next.cls.time)}</Tag> : <span className="small muted">{fmtWeekday(next.cls.date)} {hm(next.cls.time)}</span> : null}
                    </span>
                    <span className="small muted grp-line">{[slotsLabel(g.slots), loc(g.locationId)].filter(Boolean).join(' · ')}</span>
                    <span className="between">
                      <span className="grp-avatars">
                        {people.slice(0, 4).map((c) => (
                          <Avatar key={c.id} name={c.name} size={28} />
                        ))}
                        {people.length > 4 && <span className="grp-more">+{people.length - 4}</span>}
                      </span>
                      <span className="small muted">
                        {g.memberIds.length} z {cap} miejsc
                      </span>
                    </span>
                    {g.level && (
                      <span>
                        <Tag tone="neutral">{g.level}</Tag>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="sidebar-row">
          <h2 className="grp-h">Zajęcia jednorazowe</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSoloEdit('new')}>
            + Nowe zajęcia
          </button>
        </div>
        {oneOff.upcoming.length === 0 && <p className="small muted">Jeden termin bez stałej grupy: nazwa, data, limit miejsc i zapisy. Nie masz teraz takich zajęć.</p>}
        {[...oneOff.upcoming, ...(showPast ? oneOff.past : [])].length > 0 && (
          <ul className="grp-list">
            {[...oneOff.upcoming, ...(showPast ? oneOff.past : [])].map((c) => {
              const n = counts(c);
              const att = c.attendance ? Object.values(c.attendance) : null;
              return (
                <li key={c.id}>
                  <button type="button" className={`card grp-card${c.id === solo ? ' selected' : ''}`} onClick={() => openSolo(c.id)} aria-current={c.id === solo}>
                    <span className="between">
                      <b className="grp-name ellipsis">{c.name}</b>
                      {c.cancelled ? <Tag tone="muted">odwołane</Tag> : c.date === today ? <Tag tone="accent">dziś {hm(c.time)}</Tag> : null}
                    </span>
                    <span className="small muted grp-line">{[classWhen(c), `${c.duration ?? 60} min`, loc(c.locationId)].filter(Boolean).join(' · ')}</span>
                    <span className="small muted grp-line">{[att ? `obecność ${att.filter(Boolean).length} z ${att.length}` : `${n.taken} z ${n.capacity} miejsc`, c.open ? 'zapisy otwarte' : 'tylko dopisani'].join(' · ')}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {oneOff.past.length > 0 && (
          <div className="grp-arch">
            <button type="button" className="link small" onClick={() => setShowPast(!showPast)} aria-expanded={showPast}>
              {showPast ? 'Ukryj zakończone' : `Zakończone (${oneOff.past.length})`}
            </button>
          </div>
        )}
        {archived.length > 0 && (
          <div className="grp-arch">
            <button type="button" className="link small" onClick={() => setShowArch(!showArch)} aria-expanded={showArch}>
              {showArch ? 'Ukryj archiwum' : `Archiwum (${archived.length})`}
            </button>
            {showArch &&
              archived.map((g) => (
                <button key={g.id} type="button" className="btn btn-ghost btn-sm btn-block" onClick={() => setEdit(g)}>
                  {g.name}
                </button>
              ))}
          </div>
        )}
      </aside>

      <section className="detail-pane">
        {soloCls && !group ? (
          <div className="detail grp-detail">
            {screen.k === 'blocks' ? (
              <ClassBuilder classId={soloCls.id} onBack={() => setScreen({ k: 'class', classId: soloCls.id })} />
            ) : screen.k === 'live' ? (
              <LiveHost classId={soloCls.id} onOpenClass={openSolo} onExit={() => setScreen({ k: 'class', classId: soloCls.id })} />
            ) : (
              <ClassView key={soloCls.id} classId={soloCls.id} onOpenClass={openSolo} onBack={() => setSolo(null)} onBlocks={() => setScreen({ k: 'blocks', classId: soloCls.id })} onLive={() => setScreen({ k: 'live', classId: soloCls.id })} onEdit={() => setSoloEdit(soloCls)} />
            )}
          </div>
        ) : !group ? (
          <Empty>Wybierz grupę albo zajęcia z listy, albo dodaj nowe.</Empty>
        ) : (
          <div className="detail grp-detail">
            {screen.k === 'card' && <GroupCardView group={group} onBack={() => setSel(null)} onEdit={() => setEdit(group)} go={setScreen} />}
            {screen.k === 'plan' && <GroupPlanView group={group} onBack={toCard} />}
            {screen.k === 'att' && <AttendanceView group={group} onBack={toCard} />}
            {screen.k === 'ann' && <AnnouncementsView group={group} onBack={toCard} />}
            {screen.k === 'blocks' && <ClassBuilder group={group} classId={screen.classId} onBack={() => (screen.classId ? setScreen({ k: 'class', classId: screen.classId }) : toCard())} />}
            {screen.k === 'class' && <ClassView group={group} classId={screen.classId} onOpenClass={openSolo} onBack={toCard} onBlocks={() => setScreen({ k: 'blocks', classId: screen.classId })} onLive={() => setScreen({ k: 'live', classId: screen.classId })} />}
            {screen.k === 'live' && <LiveHost group={group} classId={screen.classId} onOpenClass={openSolo} onExit={toCard} />}
          </div>
        )}
      </section>
      {soloEdit && (
        <OneOffModal
          cls={soloEdit === 'new' ? undefined : soloEdit}
          onClose={() => setSoloEdit(null)}
          onSaved={(id) => {
            setSoloEdit(null);
            if (id) openSolo(id);
            else setSolo(null);
          }}
        />
      )}
      {edit && (
        <GroupEditModal
          group={edit === 'new' ? undefined : edit}
          onClose={() => setEdit(null)}
          onSaved={(id) => {
            setEdit(null);
            if (id) open(id);
            else setSel(null);
          }}
        />
      )}
    </div>
  );
}

/* ---------- karta grupy (95) ---------- */

/** Zajęcia na żywo (views/live/GroupLive.tsx): termin wyliczony tak samo jak na ekranie zajęć. */
function LiveHost({ group, classId, onExit, onOpenClass }: { onOpenClass: (id: string) => void; group?: Group; classId: string; onExit: () => void }) {
  const { db } = useStore();
  const today = todayISO();
  const cls = findClass(group, db.group_classes ?? [], classId, today);
  if (!cls) return <GroupTop back={group?.name ?? 'Grupy'} onBack={onExit} title="Zajęcia" sub="Tych zajęć już nie ma (zmienił się stały termin grupy)." />;
  return <GroupLive group={group} cls={cls} onExit={onExit} onOpenClass={onOpenClass} />;
}

function GroupCardView({ group, onBack, onEdit, go }: { group: Group; onBack: () => void; onEdit: () => void; go: (s: Screen) => void }) {
  const { db } = useStore();
  const { openClient } = useNav();
  const today = todayISO();
  const classes = db.group_classes ?? [];
  const cap = capacityOf(undefined, group);
  const att = useMemo(() => attendance(group, classes, today, 8, db.groups), [group, classes, today, db.groups]);
  const [all, setAll] = useState(false);
  const people = group.memberIds.map((id) => db.clients.find((c) => c.id === id)).filter((c): c is Client => !!c);
  const shown = all ? people : people.slice(0, 4);
  const rest = people.slice(4);
  const week = group.plan ? planWeek(group.plan, today) : null;
  const upcoming = occurrences([group], classes.filter((c) => c.groupId === group.id), today, addDays(today, 13)).filter((o) => classEnd(o.cls).getTime() > Date.now()).slice(0, 4);
  // lista obecności: dzisiejsze zajęcia, a gdy ich nie ma, ostatnie bez zapisanej listy albo najbliższe
  const pending = occurrences([group], classes.filter((c) => c.groupId === group.id), addDays(today, -14), today).filter((o) => !o.cls.cancelled && !o.cls.attendance);
  const listFor: Occurrence | undefined = pending.find((o) => o.cls.date === today) ?? pending[pending.length - 1] ?? upcoming[0];
  // dwa zajęcia jednego dnia: po podsumowaniu pierwszych przycisk prowadzi do następnych
  const todayAll = occurrences([group], classes.filter((c) => c.groupId === group.id), today, today).filter((o) => !o.cls.cancelled);
  const todayCls = (todayAll.find((o) => !o.cls.summary) ?? todayAll[todayAll.length - 1])?.cls;
  const past = occurrences([group], classes.filter((c) => c.groupId === group.id), addDays(today, -21), today).filter((o) => !o.cls.cancelled && !upcoming.some((u) => u.cls.id === o.cls.id)).slice(-3).reverse();
  const anns = group.announcements ?? [];
  const rows: [string, ReactNode][] = [
    ['Terminy', slotsLabel(group.slots, true)],
    ['Miejsce', db.locations.find((l) => l.id === group.locationId)?.name ?? 'nie wybrano'],
    ['Poziom', group.level ?? 'nie ustawiono'],
    ['Plan', group.plan ? `${group.plan.name}${week ? ` · tydzień ${week.week} z ${week.of}` : ''}` : 'brak planu'],
    ['Miejsca', `${people.length} z ${cap} zajętych${group.open ? ' · zapisy otwarte' : ''}`],
  ];
  return (
    <>
      <GroupTop
        back="Grupy"
        onBack={onBack}
        title={group.name}
        action={
          <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
            Edytuj
          </button>
        }
      />
      {group.archived && <p className="small muted">Grupa jest w archiwum: nie ma nowych terminów.</p>}
      <div className="card grp-info">
        <dl>
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="card grp-roster">
        <div className="between">
          <h3>Skład</h3>
          <span className="small muted">obecność 8 tyg.</span>
        </div>
        {people.length === 0 ? (
          <p className="small muted">Grupa nie ma jeszcze osób. Dodaj je w „Edytuj”.</p>
        ) : (
          <ul className="rows">
            {shown.map((c) => {
              const a = attendanceOf(att, c.id);
              const low = !!a && a.of >= 4 && a.was / a.of < 0.7;
              return (
                <li key={c.id} className="row grp-person">
                  <button type="button" className="grp-person-btn" onClick={() => openClient(c.id)} title={`Otwórz kartę: ${c.name}`}>
                    <Avatar name={c.name} size={28} />
                    <b className="ellipsis">{c.name}</b>
                  </button>
                  {a && a.of > 0 ? low ? <Tag tone="warn">{a.was} z {a.of}</Tag> : <span className="small muted">{a.was} z {a.of}</span> : <span className="small muted">brak list</span>}
                </li>
              );
            })}
          </ul>
        )}
        {!all && rest.length > 0 && (
          <button type="button" className="grp-rest small" onClick={() => setAll(true)}>
            <span className="ellipsis">oraz {rest.map((c) => c.name).join(', ')}</span>
            <Icon name="chevR" size={14} />
          </button>
        )}
      </div>

      <div className="card grp-nav">
        <NavRow label="Plan grupy" hint={group.plan ? `${group.plan.workouts.length} ${plural(group.plan.workouts.length, 'jednostka', 'jednostki', 'jednostek')} · własne ciężary i wyjątki` : 'jeden plan, własne ciężary'} onClick={() => go({ k: 'plan' })} />
        <NavRow label="Układ zajęć i sprzęt" hint={group.blocks?.length ? `${group.blocks.length} ${plural(group.blocks.length, 'blok', 'bloki', 'bloków')}` : 'z gotowych bloków'} onClick={() => go({ k: 'blocks' })} />
        <NavRow label="Frekwencja" hint={att.avg != null ? `średnio ${att.avg}%` : 'brak list obecności'} onClick={() => go({ k: 'att' })} />
        <NavRow label="Ogłoszenia" hint={anns.length ? `ostatnie: ${fmtDay(localDay(anns[anns.length - 1].at))}` : 'do całej grupy'} onClick={() => go({ k: 'ann' })} />
      </div>

      {upcoming.length > 0 && (
        <div className="card grp-next">
          <h3>Najbliższe zajęcia</h3>
          <ul className="rows">
            {upcoming.map((o) => {
              const n = counts(o.cls, group);
              return (
                <li key={o.cls.id} className="row">
                  <button type="button" className="grp-next-btn" onClick={() => go({ k: 'class', classId: o.cls.id })}>
                    <span className="grow">
                      <b>{o.cls.date === today ? `dziś · ${hm(o.cls.time)}` : classWhen(o.cls)}</b>
                      {o.cls.cancelled && <span className="small muted"> · odwołane</span>}
                    </span>
                    <span className="small muted">
                      {n.taken} z {n.capacity}
                      {n.waiting > 0 ? ` · rezerwa ${n.waiting}` : ''}
                    </span>
                    <Icon name="chevR" size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {past.length > 0 && (
        <div className="card grp-next">
          <h3>Ostatnie zajęcia</h3>
          <ul className="rows">
            {past.map((o) => {
              const list = o.cls.attendance ? Object.values(o.cls.attendance) : null;
              return (
                <li key={o.cls.id} className="row">
                  <button type="button" className="grp-next-btn" onClick={() => go({ k: 'class', classId: o.cls.id })}>
                    <b className="grow">{o.cls.date === today ? `dziś · ${hm(o.cls.time)}` : classWhen(o.cls)}</b>
                    <span className="small muted">{list ? `obecność ${list.filter(Boolean).length} z ${list.length}` : 'lista do odhaczenia'}</span>
                    <Icon name="chevR" size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {todayCls && (
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => go({ k: 'live', classId: todayCls.id })}>
          {todayCls.summary ? 'Podsumowanie dzisiejszych zajęć' : liveInProgress(todayCls.id) ? 'Wróć do zajęć' : `Zacznij zajęcia · ${todayCls.time}`}
        </button>
      )}
      <div className="grp-actions static">
        <button type="button" className="btn btn-secondary" onClick={() => go({ k: 'ann' })} disabled={!people.length}>
          Napisz do grupy
        </button>
        <button type="button" className="btn btn-primary" onClick={() => listFor && go({ k: 'class', classId: listFor.cls.id })} disabled={!listFor}>
          Lista obecności
        </button>
      </div>
    </>
  );
}

function NavRow({ label, hint, onClick }: { label: string; hint?: string; onClick: () => void }) {
  return (
    <button type="button" className="grp-navrow" onClick={onClick}>
      <span className="grow">
        <b>{label}</b>
        {hint && <span className="small muted"> · {hint}</span>}
      </span>
      <Icon name="chevR" size={14} />
    </button>
  );
}

/* ---------- nowa grupa / edycja ---------- */

function GroupEditModal({ group, onClose, onSaved }: { group?: Group; onClose: () => void; onSaved: (id: string | null) => void }) {
  const { db, apply, ask, toast } = useStore();
  const today = todayISO();
  const [name, setName] = useState(group?.name ?? '');
  const [slots, setSlots] = useState<GroupSlot[]>(group?.slots.length ? sortSlots(group.slots) : [{ day: 1, time: '18:00', duration: 60 }]);
  const [locationId, setLocationId] = useState(group?.locationId ?? db.locations[0]?.id ?? '');
  const [level, setLevel] = useState(group?.level ?? '');
  const [capacity, setCapacity] = useState(String(group?.capacity ?? DEFAULT_CAPACITY));
  const [open, setOpen] = useState(!!group?.open);
  const [ids, setIds] = useState<string[]>((group?.memberIds ?? []).filter((id) => db.clients.some((c) => c.id === id)));
  const cap = Math.max(1, Math.min(200, Math.round(Number(capacity)) || DEFAULT_CAPACITY));
  const pick = db.clients.filter((c) => c.status !== 'zakończony' || ids.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const setSlot = (i: number, patch: Partial<GroupSlot>) => setSlots((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const save = async () => {
    const n = name.trim().slice(0, 60);
    if (!n) return toast('Wpisz nazwę grupy.');
    const clean = sortSlots(slots.filter((s) => /^\d{2}:\d{2}$/.test(s.time))).filter((s, i, a) => a.findIndex((x) => x.day === s.day && x.time === s.time) === i);
    if (ids.length > cap) return toast(`W składzie jest ${osob(ids.length)}, a limit miejsc to ${cap}. Zwiększ limit albo zmniejsz skład.`);
    const base: Group = group ?? { id: uid(), name: n, memberIds: [], slots: [], since: today, createdAt: new Date().toISOString() };
    const next: Group = {
      ...setMembers(base, ids, today),
      name: n,
      slots: clean.map((s) => ({ day: s.day, time: s.time, ...(s.duration && s.duration !== 60 ? { duration: s.duration } : {}) })),
      locationId: locationId || undefined,
      level: level || undefined,
      capacity: cap,
      open: open || undefined,
    };
    const old = group ? staleClasses(next, next.slots, db.group_classes ?? []) : { drop: [], keep: [] };
    if (!(await apply([put('groups', next), ...old.drop.map((c) => del('group_classes', c.id))], group ? 'Grupa zapisana.' : 'Grupa dodana.'))) return;
    warnKept(old.keep);
    onSaved(next.id);
  };
  /** Zajęcia w starym terminie z zapisami: zostają, ale trener musi o nich wiedzieć. */
  const warnKept = (keep: GroupClass[]) => {
    if (keep.length) toast(`W starym terminie zostają zajęcia z zapisami albo własnym układem: ${keep.map((c) => classWhen(c)).join('; ')}. Jeśli się nie odbędą, odwołaj je w karcie grupy.`);
  };
  const archive = async () => {
    if (!group) return;
    const old = group.archived ? { drop: [], keep: [] } : staleClasses(group, [], db.group_classes ?? []);
    if (!(await apply([put('groups', { ...group, archived: group.archived ? undefined : true }), ...old.drop.map((c) => del('group_classes', c.id))], group.archived ? 'Grupa przywrócona.' : 'Grupa przeniesiona do archiwum.'))) return;
    warnKept(old.keep);
    onSaved(group.archived ? group.id : null);
  };
  const remove = async () => {
    if (!group) return;
    if (!(await ask(`Usunąć grupę „${group.name}” razem z jej zajęciami i listami obecności? Tego nie da się cofnąć. Jeśli chcesz zachować historię, przenieś grupę do archiwum.`, { confirm: 'Usuń grupę' }))) return;
    const changes: Change[] = [...(db.group_classes ?? []).filter((c) => c.groupId === group.id).map((c) => del('group_classes', c.id)), del('groups', group.id)];
    if (await apply(changes, 'Grupa usunięta.')) onSaved(null);
  };

  return (
    <Modal
      title={group ? 'Edytuj grupę' : 'Nowa grupa'}
      onClose={onClose}
      onSubmit={save}
      extraActions={
        group && (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void archive()}>
              {group.archived ? 'Przywróć' : 'Do archiwum'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm grp-danger" onClick={() => void remove()}>
              Usuń
            </button>
          </>
        )
      }
    >
      <Field label="Nazwa grupy" wide>
        <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="np. Poranna siła" autoFocus={!group} />
      </Field>
      <div className="grp-slots">
        <span className="eyebrow">Stałe terminy</span>
        {slots.map((s, i) => (
          <div key={i} className="grp-slot">
            <select className="input" value={s.day} onChange={(e) => setSlot(i, { day: Number(e.target.value) })} aria-label="Dzień tygodnia">
              {DAY_SHORT.map((d, j) => (
                <option key={d} value={j + 1}>
                  {d}
                </option>
              ))}
            </select>
            <input className="input" type="time" value={s.time} onChange={(e) => setSlot(i, { time: e.target.value })} aria-label="Godzina" />
            <select className="input" value={s.duration ?? 60} onChange={(e) => setSlot(i, { duration: Number(e.target.value) })} aria-label="Czas trwania">
              {[30, 45, 60, 75, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
            <button type="button" className="icon-btn" aria-label="Usuń termin" onClick={() => setSlots((x) => x.filter((_, j) => j !== i))}>
              <Icon name="x" size={16} />
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSlots((x) => [...x, { day: Math.min(7, (x[x.length - 1]?.day ?? 0) + 2), time: x[x.length - 1]?.time ?? '18:00', duration: x[x.length - 1]?.duration ?? 60 }])}>
          + Dodaj termin
        </button>
      </div>
      <Field label="Miejsce">
        <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">nie wybrano</option>
          {db.locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Poziom">
        <select className="input" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">nie ustawiono</option>
          {[...new Set([...GROUP_LEVELS, ...(level ? [level] : [])])].map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Limit miejsc">
        <input className="input" type="number" inputMode="numeric" min={1} max={200} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
      </Field>
      <label className="tp-check grp-open">
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
        <span>
          Zapisy otwarte
          <span className="small muted"> · osoby spoza grupy widzą terminy w swoim grafiku i mogą zająć wolne miejsce na pojedynczych zajęciach (albo dopisać się do listy rezerwowej)</span>
        </span>
      </label>
      <div className="grp-pick">
        <span className="eyebrow">
          Skład · {ids.length} z {cap}
        </span>
        <ul className="bc-pick rows" aria-label="Skład grupy">
          {pick.map((c) => (
            <li key={c.id} className="row">
              <label className="tp-check grow">
                <input type="checkbox" checked={ids.includes(c.id)} onChange={(e) => setIds((s) => (e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id)))} />
                <span className="ellipsis">{c.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

/* ---------- zajęcia: lista zapisanych i lista obecności (36) ---------- */

/** Bez `group`: zajęcia jednorazowe (wtedy `onEdit` otwiera edycję terminu). */
function ClassView({ group, classId, onBack, onBlocks, onLive, onEdit, onOpenClass }: { onOpenClass: (id: string) => void; group?: Group; classId: string; onBack: () => void; onBlocks: () => void; onLive: () => void; onEdit?: () => void }) {
  const { db, apply, ask, toast } = useStore();
  const today = todayISO();
  const cls = findClass(group, db.group_classes ?? [], classId, today);
  const r = cls ? roster(cls, group) : { in: [], wait: [], out: [] };
  const [present, setPresent] = useState<string[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [writing, setWriting] = useState(false);
  if (!cls) return <GroupTop back={group?.name ?? 'Grupy'} onBack={onBack} title="Zajęcia" sub="Tych zajęć już nie ma (zmienił się stały termin grupy)." />;
  const n = counts(cls, group);
  const marked = present ?? r.in.filter((id) => cls.attendance?.[id]);
  const canMark = cls.date <= today && !cls.cancelled;
  const who = (id: string) => db.clients.find((c) => c.id === id);
  const save = (next: GroupClass, msg?: string) => apply([put('group_classes', next)], msg);
  const toggle = (id: string) => setPresent(marked.includes(id) ? marked.filter((x) => x !== id) : [...marked, id]);
  const saveAttendance = async () => {
    if (await save(withAttendance(cls, group, marked), `Obecność zapisana: ${marked.length} z ${r.in.length}.`)) setPresent(null);
  };
  const signOut = async (id: string) => {
    const c = who(id);
    if (!(await ask(`Wypisać z tych zajęć: ${c?.name ?? 'osoba'}?${r.wait.length ? ' Miejsce dostanie pierwsza osoba z listy rezerwowej.' : ''}`, { confirm: 'Wypisz', danger: false }))) return;
    void save(setSignup(cls, group, id, false, new Date(), 'trainer'), 'Wypisano z zajęć.');
  };
  const add = (id: string) => {
    // trener dopisuje od razu na listę (także ponad limit: sam decyduje)
    const at = new Date().toISOString();
    void save({ ...cls, signups: [...cls.signups.filter((s) => s.clientId !== id), { clientId: id, status: 'in', at, by: 'trainer' }] }, 'Dopisano do zajęć.');
    setAdding(false);
  };
  const cancel = async () => {
    if (!cls.cancelled && !(await ask(`Odwołać zajęcia ${classWhen(cls)}? Zapisani zobaczą w grafiku, że są odwołane. Napisz też do ${group ? 'grupy' : 'zapisanych'}, żeby nikt nie przyszedł.`, { confirm: 'Odwołaj zajęcia' }))) return;
    void save({ ...cls, cancelled: cls.cancelled ? undefined : true }, cls.cancelled ? 'Zajęcia przywrócone.' : 'Zajęcia odwołane.');
  };
  const others = db.clients.filter((c) => c.status === 'aktywny' && !r.in.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const outText = (s: GroupClass['signups'][number]) => {
    const c = who(s.clientId);
    const d = localDay(s.at);
    const when = d === today ? 'dziś' : d === addDays(today, -1) ? 'wczoraj' : fmtDay(d);
    return `${c ? pastForm(c, 'odwołała', 'odwołał') : 'odwołanie'} ${when}`;
  };
  return (
    <>
      <GroupTop
        back={group?.name ?? 'Grupy'}
        onBack={onBack}
        title={cls.name}
        sub={[classWhen(cls), `${cls.duration ?? 60} min`, db.locations.find((l) => l.id === (cls.locationId ?? group?.locationId))?.name, !group && cls.level, !group && (cls.open ? 'zapisy otwarte' : 'tylko dopisani')].filter(Boolean).join(' · ')}
        action={
          onEdit && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
              Edytuj
            </button>
          )
        }
      />
      {!group && cls.note && <p className="small muted">Dopisek: {cls.note}</p>}
      {cls.cancelled && <p className="grp-warn small">Zajęcia odwołane.</p>}
      <div className="card grp-class">
        <div className="between">
          <b>
            Zapisani: {n.taken} z {n.capacity}
          </b>
          {n.free > 0 ? <Tag tone="ok">{n.free} {plural(n.free, 'wolne miejsce', 'wolne miejsca', 'wolnych miejsc')}</Tag> : <Tag tone="warn">komplet</Tag>}
        </div>
        {r.in.length === 0 && <p className="small muted">Nikt nie jest zapisany.</p>}
        <ul className="rows">
          {r.in.map((id) => {
            const c = who(id);
            const on = marked.includes(id);
            return (
              <li key={id} className="row grp-att">
                <span className="grow ellipsis">
                  <b>{c?.name ?? 'Usunięta osoba'}</b>
                  {group && !group.memberIds.includes(id) && <span className="small muted"> · spoza grupy</span>}
                </span>
                {canMark ? (
                  <button type="button" className={`grp-check${on ? ' on' : ''}`} role="checkbox" aria-checked={on} aria-label={`Obecność: ${c?.name ?? ''}`} onClick={() => toggle(id)}>
                    {on && <Icon name="check" size={16} />}
                  </button>
                ) : (
                  <button type="button" className="link small" onClick={() => void signOut(id)}>
                    wypisz
                  </button>
                )}
              </li>
            );
          })}
          {r.out.map((s) => (
            <li key={s.clientId} className="row grp-att out">
              <span className="grow ellipsis">{who(s.clientId)?.name ?? 'Usunięta osoba'}</span>
              <span className="small muted">{outText(s)}</span>
            </li>
          ))}
        </ul>
        {r.wait.length > 0 && (
          <>
            <span className="eyebrow">Lista rezerwowa</span>
            <ul className="rows">
              {r.wait.map((id, i) => (
                <li key={id} className="row grp-att">
                  <span className="grow ellipsis">
                    {i + 1}. {who(id)?.name ?? 'Usunięta osoba'}
                  </span>
                  <button type="button" className="link small" onClick={() => add(id)}>
                    wpisz na listę
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="grp-class-tools">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)} disabled={!!cls.cancelled}>
            + Dopisz osobę
          </button>
          {canMark && r.in.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPresent(marked.length === r.in.length ? [] : [...r.in])}>
              {marked.length === r.in.length ? 'Odznacz wszystkich' : 'Zaznacz wszystkich'}
            </button>
          )}
        </div>
      </div>
      {!canMark && !cls.cancelled && <p className="small muted">Listę obecności odhaczysz w dniu zajęć.</p>}
      {!cls.cancelled && (cls.summary || cls.date === today) && (
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onLive}>
          {cls.summary ? 'Podsumowanie zajęć' : liveInProgress(cls.id) ? 'Wróć do zajęć' : 'Zacznij zajęcia'}
        </button>
      )}
      {!cls.cancelled && (!!cls.summary || classEnd(cls).getTime() <= Date.now()) && <RepeatClassCard cls={cls} group={group} onOpenClass={onOpenClass} />}
      {cls.repeatOf && !cls.summary && <p className="small muted">Powtórka zajęć z {fmtDay(cls.repeatOf.date)}{cls.format ? `: ${cls.format.rounds} ${plural(cls.format.rounds, 'runda', 'rundy', 'rund')}, ${cls.format.stations.length} ${plural(cls.format.stations.length, 'stacja', 'stacje', 'stacji')}` : ''}.</p>}
      <div className="card grp-nav">
        <NavRow label="Układ i sprzęt na te zajęcia" hint={cls.blocks ? 'własny układ' : group?.blocks?.length ? 'domyślny grupy' : 'brak układu'} onClick={onBlocks} />
        {!group && r.in.length + r.wait.length > 0 && <NavRow label="Napisz do zapisanych" hint={osob(r.in.length + r.wait.length)} onClick={() => setWriting(true)} />}
        <button type="button" className="grp-navrow" onClick={() => void cancel()}>
          <span className="grow">{cls.cancelled ? 'Przywróć zajęcia' : 'Odwołaj te zajęcia'}</span>
        </button>
      </div>
      {canMark && (
        <div className="grp-actions one">
          <button type="button" className="btn btn-primary" onClick={() => void saveAttendance()} disabled={!r.in.length}>
            Zapisz obecność: {marked.length} z {r.in.length}
          </button>
        </div>
      )}
      {cls.attendanceAt && !present && <p className="small muted">Lista zapisana {dateTime(cls.attendanceAt)}. Możesz ją poprawić i zapisać ponownie.</p>}
      {writing && <ClassMessageSheet cls={cls} onClose={() => setWriting(false)} />}
      {adding && (
        <Sheet label="Dopisz osobę do zajęć" onClose={() => setAdding(false)}>
          <div className="between sheet-top">
            <h2>Dopisz osobę</h2>
            <button className="icon-btn" aria-label="Zamknij" onClick={() => setAdding(false)}>
              <Icon name="x" />
            </button>
          </div>
          {n.free === 0 && <p className="small muted">Limit miejsc jest już pełny. Dopisana osoba wejdzie ponad limit.</p>}
          <ul className="rows grp-add">
            {others.map((c) => (
              <li key={c.id} className="row">
                <button type="button" className="grp-navrow" onClick={() => add(c.id)}>
                  <span className="grow ellipsis">{c.name}</span>
                  {r.wait.includes(c.id) && <span className="small muted">w rezerwie</span>}
                </button>
              </li>
            ))}
            {others.length === 0 && <li className="small muted">Wszyscy aktywni podopieczni są już na liście.</li>}
          </ul>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => (setAdding(false), toast('Nową osobę dodasz w Podopieczni → Osoby → „+ Nowy”.'))}>
            Nie ma tej osoby na liście
          </button>
        </Sheet>
      )}
    </>
  );
}

/* ---------- frekwencja w czasie (99) ---------- */

/** Krótka wiadomość trenera do jednej osoby (rozmowa prywatna). */
function MessageSheet({ client, initial, onClose }: { client: Client; initial: string; onClose: () => void }) {
  const { apply } = useStore();
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const body = text.trim().slice(0, 2000);
    if (!body || busy) return;
    setBusy(true);
    const r: CoachReply = { id: uid(), at: new Date().toISOString(), text: body };
    const ok = await apply([put('clients', { ...client, replies: [...(client.replies ?? []), r].slice(-200) })], `Wysłano: ${firstName(client.name)}.`);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet label={`Wiadomość: ${client.name}`} onClose={onClose}>
      <div className="between sheet-top">
        <h2>Napisz: {firstName(client.name)}</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <textarea className="input" rows={5} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Treść wiadomości" autoFocus />
      <p className="small muted">Wiadomość trafi do prywatnej rozmowy z tą osobą.</p>
      <button type="button" className="btn btn-primary btn-block" onClick={() => void send()} disabled={busy || !text.trim()}>
        {busy ? 'Wysyłam…' : 'Wyślij'}
      </button>
    </Sheet>
  );
}

function AttendanceView({ group, onBack }: { group: Group; onBack: () => void }) {
  const { db } = useStore();
  const today = todayISO();
  const att: Attendance = useMemo(() => attendance(group, db.group_classes ?? [], today, 8, db.groups), [group, db.group_classes, db.groups, today]);
  const insights = useMemo(() => attendanceInsights(att, db.clients), [att, db.clients]);
  const [msg, setMsg] = useState<{ client: Client; text: string } | null>(null);
  const who = (id: string) => db.clients.find((c) => c.id === id);
  const first = att.classes[0]?.date;
  const last = att.classes[att.classes.length - 1]?.date;
  const others = (db.groups ?? []).filter((g) => g.id !== group.id && !g.archived && g.slots.length);
  const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${iso.slice(5, 7)}`;
  return (
    <>
      <GroupTop back={group.name} onBack={onBack} title="Frekwencja" sub={first ? `${fmtDay(first)} – ${fmtDay(last)} · ${att.classes.length} ${plural(att.classes.length, 'zajęcia', 'zajęcia', 'zajęć')} z listą obecności` : 'ostatnie 8 tygodni'} action={att.avg != null ? <Tag tone="neutral">średnio {att.avg}%</Tag> : undefined} />
      {att.classes.length === 0 ? (
        <Empty>Nie ma jeszcze żadnej zapisanej listy obecności z ostatnich 8 tygodni. Odhacz obecność na zajęciach, a tutaj zobaczysz, kto wypada z rytmu.</Empty>
      ) : (
        <div className="card grp-matrix-card">
          <div className="grp-matrix" role="table" aria-label="Frekwencja: osoby w wierszach, zajęcia w kolumnach" style={{ ['--cols' as string]: att.classes.length }}>
            <div className="grp-mrow head" role="row">
              <span role="columnheader" />
              <span className="grp-cells">
                {att.classes.map((c, i) => (
                  <span key={c.id} role="columnheader" className="grp-date" title={classWhen(c)}>
                    {i % 4 === 0 ? dm(c.date) : ''}
                  </span>
                ))}
              </span>
              <span role="columnheader" />
            </div>
            {att.rows.map((r) => (
              <div key={r.clientId} className="grp-mrow" role="row">
                <span role="rowheader" className="ellipsis">
                  {firstName(who(r.clientId)?.name ?? '?')}
                </span>
                <span className="grp-cells">
                  {r.cells.map((x, i) => (
                    <span key={i} role="cell" className={`grp-cell ${x}`} title={`${classWhen(att.classes[i])}: ${x === 'yes' ? 'obecność' : x === 'no' ? 'nieobecność' : x === 'makeup' ? 'odrobione w innej grupie' : 'jeszcze nie w grupie'}`} />
                  ))}
                </span>
                <span role="cell" className="small grp-sum">
                  {r.was}/{r.of}
                </span>
              </div>
            ))}
          </div>
          <p className="grp-legend small muted">
            <span><span className="grp-cell yes" /> obecność</span>
            <span><span className="grp-cell no" /> nieobecność</span>
            <span><span className="grp-cell makeup" /> odrobione w innej grupie</span>
          </p>
        </div>
      )}
      {insights.map((x) => {
        const c = who(x.clientId);
        if (!c) return null;
        const f = firstName(c.name);
        return (
          <div key={`${x.clientId}-${x.kind}`} className="card grp-insight">
            <div className="between">
              <span className="grp-person-btn">
                <Avatar name={c.name} size={28} />
                <b>{c.name}</b>
              </span>
              <Tag tone="warn">{x.title}</Tag>
            </div>
            <p className="small">{x.text}</p>
            <div className="grp-insight-actions">
              {x.kind === 'streak' ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setMsg({ client: c, text: `Cześć ${f}! Dawno Cię nie było na zajęciach „${group.name}”. Wszystko w porządku? Daj znać, czy wracasz w tym tygodniu.` })}>
                    Napisz: {f}
                  </button>
                  {c.phone && (
                    <a className="btn btn-secondary btn-sm" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>
                      Zadzwoń
                    </a>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setMsg({
                      client: c,
                      text: others.length
                        ? `Cześć ${f}! Widzę, że jeden z terminów grupy „${group.name}” Ci nie pasuje. Mam też: ${others.map((g) => `${g.name} (${slotsLabel(g.slots)})`).join(', ')}. Chcesz spróbować innej grupy?`
                        : `Cześć ${f}! Widzę, że jeden z terminów grupy „${group.name}” Ci nie pasuje. Napisz, jaki dzień byłby lepszy, poszukamy rozwiązania.`,
                    })
                  }
                >
                  Zaproponuj inną grupę
                </button>
              )}
            </div>
          </div>
        );
      })}
      {msg && <MessageSheet client={msg.client} initial={msg.text} onClose={() => setMsg(null)} />}
    </>
  );
}

/* ---------- ogłoszenia do całej grupy (98) ---------- */

function AnnouncementsView({ group, onBack }: { group: Group; onBack: () => void }) {
  const { db, apply, ask, toast } = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const to = db.clients.filter((c) => group.memberIds.includes(c.id) && c.status !== 'zakończony');
  const anns = [...(group.announcements ?? [])].reverse();
  const send = async () => {
    if (busy) return;
    const r = announce(group, db.clients, text);
    if (!r) return toast(text.trim() ? 'Grupa nie ma osób, do których można wysłać.' : 'Wpisz treść ogłoszenia.');
    if (!(await ask(`Wyślesz ogłoszenie do grupy „${group.name}”: ${osob(r.clients.length)}. Każdy dostanie je w swojej rozmowie, a odpowiedzi wrócą tylko do Ciebie.`, { confirm: `Wyślij do ${osob(r.clients.length)}`, danger: false }))) return;
    setBusy(true);
    const ok = await apply([put('groups', r.group), ...r.clients.map((c) => put('clients', c))], 'Ogłoszenie wysłane.');
    setBusy(false);
    if (ok) setText('');
  };
  const remind = async (annId: string) => {
    const r = remindUnseen(group, annId, db.clients);
    if (!r) return;
    void apply([put('groups', r.group), ...r.clients.map((c) => put('clients', c))], `Przypomniano: ${osob(r.clients.length)}.`);
  };
  return (
    <>
      <GroupTop back={group.name} onBack={onBack} title="Ogłoszenia" sub="Odbiorcą jest cała grupa. Widać, kto przeczytał, a odpowiedzi wracają do Ciebie prywatnie, bez czatu grupowego." />
      <div className="card grp-compose">
        <span className="eyebrow">Nowe ogłoszenie · do grupy · {osob(to.length)}</span>
        <textarea className="input" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="np. W czwartek nie ma zajęć. Wracamy w poniedziałek o 7:00." aria-label="Treść ogłoszenia" />
        <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={busy || !to.length}>
          {busy ? 'Wysyłam…' : `Wyślij do grupy · ${osob(to.length)}`}
        </button>
      </div>
      {anns.length === 0 && <p className="small muted">Nie było jeszcze ogłoszeń do tej grupy.</p>}
      {anns.map((a) => {
        const st = annStatus(a, db.clients);
        const unseen = st.total - st.seen;
        return (
          <div key={a.id} className="card grp-ann">
            <div className="between">
              <span className="eyebrow">do grupy · {osob(st.total)}</span>
              <span className="small muted">{dateTime(a.at)}</span>
            </div>
            <p className="pre grp-ann-text">{a.text}</p>
            <div className="between">
              <b>
                {pluralRead(st.seen)} {st.seen} z {st.total}
              </b>
              <span className="small muted">
                {st.replies} {plural(st.replies, 'odpowiedź', 'odpowiedzi', 'odpowiedzi')}
              </span>
            </div>
            <ul className="rows">
              {st.rows.map((r) => (
                <li key={r.clientId} className={`row grp-ann-row ${r.state}`}>
                  <span className="grow">
                    <b>{r.name}</b>
                    {r.reply && <span className="grp-reply">„{r.reply}”</span>}
                  </span>
                  <span className="small muted">{r.state === 'replied' ? (r.fem ? 'odpisała' : 'odpisał') : r.state === 'seen' ? (r.fem ? 'przeczytała' : 'przeczytał') : r.fem ? 'nie otworzyła' : 'nie otworzył'}</span>
                </li>
              ))}
            </ul>
            {unseen > 0 && (
              <button type="button" className="btn btn-secondary btn-block" onClick={() => void remind(a.id)}>
                Przypomnij {unseen} {plural(unseen, 'osobie', 'osobom', 'osobom')} bez odczytu
              </button>
            )}
            {a.remindedAt && <p className="small muted">Przypomnienie wysłane {dateTime(a.remindedAt)}.</p>}
          </div>
        );
      })}
    </>
  );
}

const pluralRead = (n: number) => plural(n, 'Przeczytała', 'Przeczytały', 'Przeczytało');
