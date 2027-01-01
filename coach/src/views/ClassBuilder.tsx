import { useMemo, useRef, useState } from 'react';
import { Empty, Field, Icon, Modal, Tag } from '../components/ui';
import { Sheet } from '../components/Sheet';
import type { BlockKind, ClassBlock, EquipItem, EquipNeed, Group, Location } from '../domain';
import { put } from '../data/db';
import { useStore } from '../data/store';
import { plural, uid } from '../format';
import { todayISO } from '../lib/dates';
import { BLOCK_PRESETS, addStock, blocksOf, equipmentCheck, fits, moveBlock, needLabel, savedBlocks, setStock, shiftsToFit, withShifts, withSwap, type EquipRow } from '../lib/classBlocks';
import { findClass, roster } from '../lib/groups';
import { GroupTop, classWhen } from './groupBits';

/*
 * Kreator zajęć z gotowych bloków (97) i sprzęt na zajęcia (106).
 * Bez `classId`: domyślny układ grupy (group.blocks). Z `classId`: układ tylko tych zajęć (class.blocks).
 */

const KIND_LABEL: Record<BlockKind, string> = { warmup: 'Rozgrzewka', strength: 'Siła', circuit: 'Obwód', emom: 'EMOM / AMRAP / tabata', cooldown: 'Wyciszenie', custom: 'Własny blok' };
const osob = (n: number) => `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`;

export function ClassBuilder({ group, classId, onBack }: { /** Brak: zajęcia jednorazowe (wtedy z `classId`). */ group?: Group; classId?: string; onBack: () => void }) {
  const { db, apply, ask } = useStore();
  const today = todayISO();
  const classes = db.group_classes ?? [];
  const cls = classId ? findClass(group, classes, classId, today) : undefined;
  const [blocks, setBlocks] = useState<ClassBlock[]>(() => blocksOf(cls, group));
  const [dirty, setDirty] = useState(false);
  const [edit, setEdit] = useState<ClassBlock | null>(null);
  const [adding, setAdding] = useState(false);
  const [stockOpen, setStockOpen] = useState(false);
  const duration = cls?.duration ?? (cls ? 60 : Math.min(...(group?.slots.length ? group.slots.map((s) => s.duration ?? 60) : [60])));
  const people = cls ? roster(cls, group).in.length : group?.memberIds.length ?? 0;
  const location = db.locations.find((l) => l.id === (cls?.locationId ?? group?.locationId));
  const fit = fits(blocks, duration);
  const eq = useMemo(() => equipmentCheck(blocks, people, location?.equipment), [blocks, people, location?.equipment]);
  const saved = useMemo(() => savedBlocks(db.groups ?? [], classes), [db.groups, classes]);
  const change = (b: ClassBlock[]) => {
    setBlocks(b);
    setDirty(true);
  };
  const save = async () => {
    const ok = cls ? await apply([put('group_classes', { ...cls, blocks })], 'Układ tych zajęć zapisany.') : !!group && await apply([put('groups', { ...group, blocks })], 'Układ zajęć grupy zapisany.');
    if (ok) setDirty(false);
  };
  const back = async () => {
    if (dirty && !(await ask('Masz niezapisane zmiany w układzie zajęć. Wyjść bez zapisu?', { confirm: 'Wyjdź bez zapisu' }))) return;
    onBack();
  };
  const useDefault = async () => {
    if (!cls?.blocks) return;
    if (!(await ask('Wrócić do domyślnego układu grupy? Własny układ tych zajęć zniknie.', { confirm: 'Wróć do domyślnego', danger: false }))) return;
    if (await apply([put('group_classes', { ...cls, blocks: undefined })], 'Te zajęcia mają znów domyślny układ grupy.')) {
      setBlocks(group?.blocks ?? []);
      setDirty(false);
    }
  };

  /* przesuwanie bloku palcem (uchwyt po lewej) albo strzałkami na klawiaturze */
  const listRef = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const onDrag = (e: React.PointerEvent, id: string) => {
    if (drag !== id) return;
    const items = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const from = blocks.findIndex((b) => b.id === id);
    const to = items.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY >= r.top && e.clientY <= r.bottom;
    });
    if (to >= 0 && to !== from) change(moveBlock(blocks, from, to));
  };
  const nudge = (id: string, d: number) => {
    const i = blocks.findIndex((b) => b.id === id);
    change(moveBlock(blocks, i, i + d));
  };
  const addBlock = (b: Omit<ClassBlock, 'id'>) => {
    change([...blocks, { ...b, id: uid() }]);
    setAdding(false);
  };

  return (
    <>
      <GroupTop back={cls || !group ? 'Zajęcia' : group.name} onBack={() => void back()} title="Układ zajęć" sub={cls ? `Zajęcia · ${classWhen(cls)}${!group ? '' : cls.blocks ? ' · własny układ' : ' · na razie domyślny układ grupy'}` : `Domyślny układ grupy „${group?.name ?? ''}”`} />
      <div className="card grp-total">
        <div className="between">
          <span className="grp-big">
            {fit.total}
            <small> min</small>
          </span>
          <Tag tone={fit.ok ? 'ok' : 'danger'}>{fit.text}</Tag>
        </div>
        {blocks.length > 0 && (
          <div className="grp-bar" aria-hidden="true">
            {blocks.map((b, i) => (
              <span key={b.id} className={i % 2 ? 'alt' : ''} style={{ flexGrow: Math.max(1, b.minutes) }} />
            ))}
          </div>
        )}
        <p className="small muted">
          {blocks.length} {plural(blocks.length, 'blok', 'bloki', 'bloków')}
          {fit.ok && blocks.length > 0 ? ` · ${fit.left} min zapasu na zmianę stanowisk` : ''}
        </p>
      </div>

      {blocks.length === 0 && <Empty>Zajęcia składasz z klocków: rozgrzewka, siła, obwód, EMOM, wyciszenie. Dodaj pierwszy blok.</Empty>}
      <ul className="grp-blocks" ref={listRef}>
        {blocks.map((b, i) => (
          <li key={b.id} className={`card grp-block${drag === b.id ? ' dragging' : ''}`}>
            <button
              type="button"
              className="grp-grip"
              aria-label={`Przesuń blok ${b.title}. Strzałki w górę i w dół zmieniają kolejność.`}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag(b.id);
              }}
              onPointerMove={(e) => onDrag(e, b.id)}
              onPointerUp={() => setDrag(null)}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  nudge(b.id, e.key === 'ArrowUp' ? -1 : 1);
                }
              }}
            >
              <span />
            </button>
            <button type="button" className="grp-block-main" onClick={() => setEdit(b)} title="Zmień blok">
              <span className="grow">
                <b>{b.title}</b>
                {b.desc && <span className="small muted">{b.desc}</span>}
                {!!b.needs?.length && <span className="small muted">Sprzęt: {b.needs.map((n) => needLabel(n, people)).join('; ')}</span>}
              </span>
              <b className="grp-min">{b.minutes} min</b>
            </button>
            <span className="grp-order">
              <button type="button" className="icon-btn" aria-label="Wyżej" disabled={i === 0} onClick={() => nudge(b.id, -1)}>
                <Icon name="chevU" size={14} />
              </button>
              <button type="button" className="icon-btn" aria-label="Niżej" disabled={i === blocks.length - 1} onClick={() => nudge(b.id, 1)}>
                <Icon name="chevD" size={14} />
              </button>
            </span>
          </li>
        ))}
      </ul>

      <EquipmentCard rows={eq.rows} shortages={eq.shortages} people={people} location={location} title={cls ? `${classWhen(cls).split(' · ')[0]} · ${osob(people)}` : `Skład grupy · ${osob(people)}`} blocks={blocks} onBlocks={change} onStock={() => setStockOpen(true)} />

      <div className="grp-actions">
        <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>
          + Dodaj blok
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={!dirty}>
          {dirty ? 'Zapisz zajęcia' : 'Zapisane'}
        </button>
      </div>
      {group && cls?.blocks && !dirty && (
        <button type="button" className="link small" onClick={() => void useDefault()}>
          Wróć do domyślnego układu grupy
        </button>
      )}

      {adding && (
        <Sheet label="Dodaj blok" onClose={() => setAdding(false)}>
          <div className="between sheet-top">
            <div>
              <h2>Dodaj blok</h2>
              <p className="small muted">{fit.ok ? `${fit.left === 1 ? 'została' : 'zostało'} ${fit.left} min z ${duration}` : `już ${-fit.left} min ponad ${duration} min`}</p>
            </div>
            <button className="icon-btn" aria-label="Zamknij" onClick={() => setAdding(false)}>
              <Icon name="x" />
            </button>
          </div>
          <AddBlockList saved={saved} onAdd={addBlock} />
        </Sheet>
      )}
      {edit && (
        <BlockModal
          block={edit}
          stock={location?.equipment ?? []}
          onClose={() => setEdit(null)}
          onSave={(b) => (change(blocks.map((x) => (x.id === b.id ? b : x))), setEdit(null))}
          onDelete={() => (change(blocks.filter((x) => x.id !== edit.id)), setEdit(null))}
        />
      )}
      {stockOpen && location && <StockSheet location={location} onClose={() => setStockOpen(false)} />}
    </>
  );
}

function AddBlockList({ saved, onAdd }: { saved: ClassBlock[]; onAdd: (b: Omit<ClassBlock, 'id'>) => void }) {
  const [mine, setMine] = useState(false);
  return (
    <>
      <ul className="rows grp-presets">
        {(mine ? saved : []).map((b) => (
          <li key={b.id} className="row">
            <button type="button" className="grp-navrow" onClick={() => onAdd({ kind: b.kind, title: b.title, desc: b.desc, minutes: b.minutes, needs: b.needs })}>
              <span className="grow">
                <b>{b.title}</b>
                {b.desc && <span className="small muted">{b.desc}</span>}
              </span>
              <span className="small muted">{b.minutes} min</span>
            </button>
          </li>
        ))}
        {!mine &&
          BLOCK_PRESETS.map((p) => (
            <li key={p.kind} className="row">
              <button type="button" className="grp-navrow" onClick={() => onAdd({ kind: p.kind, title: p.kind === 'emom' ? 'EMOM' : p.title, desc: '', minutes: p.minutes })}>
                <span className="grow">
                  <b>{p.title}</b>
                  <span className="small muted">{p.desc}</span>
                </span>
                <span className="small muted">{p.range}</span>
              </button>
            </li>
          ))}
        {mine && saved.length === 0 && <li className="small muted">Nie masz jeszcze zapisanych bloków. Każdy blok użyty w zajęciach pojawi się tutaj.</li>}
      </ul>
      <div className="chips">
        <button type="button" className={`chip${mine ? ' active' : ''}`} onClick={() => setMine(!mine)} aria-pressed={mine}>
          moje zapisane bloki {saved.length}
        </button>
        <button type="button" className="chip" onClick={() => onAdd({ kind: 'custom', title: 'Nowy blok', minutes: 10 })}>
          pusty blok
        </button>
      </div>
    </>
  );
}

function BlockModal({ block, stock, onClose, onSave, onDelete }: { block: ClassBlock; stock: EquipItem[]; onClose: () => void; onSave: (b: ClassBlock) => void; onDelete: () => void }) {
  const [title, setTitle] = useState(block.title);
  const [desc, setDesc] = useState(block.desc ?? '');
  const [minutes, setMinutes] = useState(String(block.minutes));
  const [needs, setNeeds] = useState<EquipNeed[]>(block.needs ?? []);
  const setNeed = (i: number, patch: Partial<EquipNeed>) => setNeeds((n) => n.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Modal
      title={`Blok: ${KIND_LABEL[block.kind]}`}
      onClose={onClose}
      submitLabel="Gotowe"
      onSubmit={() => {
        const clean = needs.filter((n) => n.name.trim()).map((n) => ({ ...n, name: n.name.trim().slice(0, 60), qty: Math.max(1, Math.round(Number(n.qty)) || 1) }));
        onSave({ ...block, title: title.trim().slice(0, 40) || KIND_LABEL[block.kind], desc: desc.trim().slice(0, 200) || undefined, minutes: Math.max(1, Math.min(180, Math.round(Number(minutes)) || 5)), needs: clean.length ? clean : undefined });
      }}
      extraActions={
        <button type="button" className="btn btn-ghost btn-sm grp-danger" onClick={onDelete}>
          Usuń blok
        </button>
      }
    >
      <Field label="Nazwa bloku" wide>
        <input className="input" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Co robimy" wide>
        <textarea className="input" rows={2} maxLength={200} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="np. 4 stacje · 3 rundy · 40 s pracy, 20 s zmiany" />
      </Field>
      <Field label="Czas (min)">
        <input className="input" type="number" inputMode="numeric" min={1} max={180} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
      </Field>
      <div className="grp-slots">
        <span className="eyebrow">Sprzęt potrzebny w tym bloku</span>
        {needs.map((n, i) => (
          <div key={i} className="grp-need">
            <input className="input" value={n.name} maxLength={60} onChange={(e) => setNeed(i, { name: e.target.value })} placeholder="np. Kettlebell 16 kg" list="grp-stock" aria-label="Sprzęt" />
            <input className="input" type="number" inputMode="numeric" min={1} max={99} value={n.qty} onChange={(e) => setNeed(i, { qty: Number(e.target.value) })} aria-label="Ile sztuk" />
            <select className="input" value={n.per} onChange={(e) => setNeed(i, { per: e.target.value as EquipNeed['per'], ...(e.target.value === 'all' ? { shifts: undefined, swap: undefined } : {}) })} aria-label="Na kogo">
              <option value="person">na osobę</option>
              <option value="all">na całą grupę</option>
            </select>
            <button type="button" className="icon-btn" aria-label="Usuń sprzęt" onClick={() => setNeeds((x) => x.filter((_, j) => j !== i))}>
              <Icon name="x" size={16} />
            </button>
            {(n.shifts || n.swap) && (
              <span className="small muted grp-need-note">
                {[n.shifts && n.shifts > 1 ? `na ${n.shifts} ${plural(n.shifts, 'zmianę', 'zmiany', 'zmian')}` : '', n.swap ? `${n.swap} os. z zamiennikiem` : ''].filter(Boolean).join(', ')} ·{' '}
                <button type="button" className="link" onClick={() => setNeed(i, { shifts: undefined, swap: undefined })}>
                  cofnij
                </button>
              </span>
            )}
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNeeds((x) => [...x, { name: '', qty: 1, per: 'person' }])}>
          + Dodaj sprzęt
        </button>
        <datalist id="grp-stock">
          {stock.map((s) => (
            <option key={s.id} value={s.name} />
          ))}
        </datalist>
      </div>
    </Modal>
  );
}

/* ---------- sprzęt na zajęcia (106) ---------- */

function EquipmentCard({ rows, shortages, people, location, title, blocks, onBlocks, onStock }: { rows: EquipRow[]; shortages: EquipRow[]; people: number; location?: Location; title: string; blocks: ClassBlock[]; onBlocks: (b: ClassBlock[]) => void; onStock: () => void }) {
  if (!rows.length && !blocks.length) return null;
  return (
    <section className="grp-equip" aria-label="Sprzęt na zajęcia">
      <div className="between">
        <h3>Sprzęt · {title}</h3>
      </div>
      <p className="small muted">{location ? location.name : 'Grupa nie ma wybranego miejsca'} · liczone z bloków i liczby osób</p>
      {shortages.map((s) => {
        const shifts = shiftsToFit(s);
        return (
          <div key={s.name} className="grp-short" role="alert">
            <b>
              Brakuje: {s.name}, {s.short} szt.
            </b>
            <p className="small">
              W bloku „{s.blockTitle}” {s.perPerson ? 'wszyscy używają tego naraz' : 'potrzeba tego naraz'}: potrzeba {s.need}, w miejscu {s.have === 1 ? 'jest' : 'są'} {s.have}.
            </p>
            {s.perPerson && (
              <div className="grp-insight-actions">
                {shifts && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => onBlocks(withShifts(blocks, s.blockId, s.name, shifts))}>
                    Na {shifts} {plural(shifts, 'zmianę', 'zmiany', 'zmian')}
                  </button>
                )}
                {s.short < people && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onBlocks(withSwap(blocks, s.blockId, s.name, s.short))}>
                    Zamień u {s.short} {plural(s.short, 'osoby', 'osób', 'osób')}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {rows.length > 0 ? (
        <div className="card grp-equip-table">
          <div className="between small muted">
            <span>Sprzęt</span>
            <span>potrzeba / jest</span>
          </div>
          <ul className="rows">
            {rows.map((r) => (
              <li key={r.name} className="row between">
                <span className="ellipsis">{r.name}</span>
                {r.have == null ? <Tag tone="neutral">{r.need} / brak w spisie</Tag> : <Tag tone={r.short ? 'warn' : 'ok'}>{r.need} / {r.have}</Tag>}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="small muted">Żaden blok nie ma wpisanego sprzętu. Dopiszesz go po dotknięciu bloku.</p>
      )}
      {location ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onStock}>
          Stan sprzętu: {location.name}
        </button>
      ) : null}
      <p className="small muted">Stan sprzętu wpisujesz raz przy miejscu treningów.</p>
    </section>
  );
}

function StockSheet({ location, onClose }: { location: Location; onClose: () => void }) {
  const { apply } = useStore();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const stock = location.equipment ?? [];
  const save = (equipment: EquipItem[]) => void apply([put('locations', { ...location, equipment })]);
  return (
    <Sheet label={`Stan sprzętu: ${location.name}`} onClose={onClose}>
      <div className="between sheet-top">
        <div>
          <h2>{location.name}</h2>
          <p className="small muted">Stan sprzętu przy miejscu</p>
        </div>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {stock.length === 0 && <p className="small muted">Spis jest pusty. Dodaj sprzęt, a aplikacja ostrzeże, gdy na zajęcia będzie go za mało.</p>}
      <ul className="rows grp-stock">
        {stock.map((s) => (
          <li key={s.id} className="row between">
            <span className="ellipsis grow">{s.name}</span>
            <span className="grp-stepper">
              <button type="button" className="btn btn-secondary btn-sm" aria-label={`Mniej: ${s.name}`} onClick={() => save(s.count <= 0 ? stock.filter((x) => x.id !== s.id) : setStock(stock, s.id, s.count - 1))} title={s.count <= 0 ? 'Usuń ze spisu' : undefined}>
                {s.count <= 0 ? <Icon name="trash" size={14} /> : '−'}
              </button>
              <b aria-live="polite">{s.count}</b>
              <button type="button" className="btn btn-secondary btn-sm" aria-label={`Więcej: ${s.name}`} onClick={() => save(setStock(stock, s.id, s.count + 1))}>
                +
              </button>
            </span>
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          className="grp-stock-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            save(addStock(stock, name, 1, uid()));
            setName('');
            setAdding(false);
          }}
        >
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="np. Kettlebell 16 kg" aria-label="Nazwa sprzętu" autoFocus />
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
            Dodaj
          </button>
        </form>
      ) : (
        <button type="button" className="btn btn-secondary btn-block" onClick={() => setAdding(true)}>
          + Dodaj sprzęt
        </button>
      )}
    </Sheet>
  );
}
