import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, IconBtn, Seg, Tag } from './ui';
import { Sheet } from './Sheet';
import { useStore } from '../data/store';
import { useTrainerProfile } from '../data/trainerProfile';
import { nEx, uid } from '../format';
import { removeWarmup, upsertWarmup, warmupList, warmupMinutes, warmupProblem, type WarmupFilter, type WarmupItem, type WarmupPreset } from '../lib/warmupLibrary';
import '../styles/rozgrzewki-powrot.css';

const FILTERS = ['Wszystkie', 'Moje', 'Bieg'] as const;
type F = (typeof FILTERS)[number];
const FMAP: Record<F, WarmupFilter> = { Wszystkie: 'all', Moje: 'own', Bieg: 'run' };

/**
 * Biblioteka rozgrzewek (trener): gotowe zestawy i „Moje rozgrzewki” (dodaj, edytuj, usuń; zapis w profilu trenera).
 * Z `onPick` — wybór rozgrzewki do jednostki planu („Dodaj rozgrzewkę” w edytorze planu).
 */
export function WarmupLibrarySheet({ onClose, onPick }: { onClose: () => void; onPick?: (w: WarmupPreset) => void }) {
  const { profile, save } = useTrainerProfile();
  const { ask, toast } = useStore();
  const [filter, setFilter] = useState<F>('Wszystkie');
  const [openId, setOpenId] = useState<string | null>(null);
  const [edit, setEdit] = useState<WarmupPreset | null>(null);
  const list = warmupList(profile.warmups, FMAP[filter]);

  const store = async (next: WarmupPreset[], msg: string): Promise<boolean> => {
    const ok = await save({ ...profile, warmups: next });
    toast(ok ? msg : 'Nie udało się zapisać. Sprawdź połączenie.');
    return ok;
  };

  const body = edit ? (
    <WarmupForm
      w={edit}
      isNew={!(profile.warmups ?? []).some((x) => x.id === edit.id)}
      onCancel={() => setEdit(null)}
      onSave={async (w) => {
        // błąd zapisu: formularz zostaje otwarty, wpisane ćwiczenia nie przepadają
        if (!(await store(upsertWarmup(profile.warmups, w), 'Zapisano rozgrzewkę.'))) return;
        setEdit(null);
        setFilter('Moje');
        setOpenId(w.id);
      }}
    />
  ) : (
    <>
      <div className="between wul-top">
        <div>
          <span className="eyebrow">Biblioteka</span>
          <h3>Rozgrzewki</h3>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdit({ id: uid(), name: '', min: 0, items: [{ name: '', dose: '' }] })}>
          + Nowa
        </button>
      </div>
      <Seg options={FILTERS} value={filter} onChange={setFilter} label="Filtr rozgrzewek" />
      {list.length === 0 ? (
        <p className="muted small">{filter === 'Moje' ? 'Nie masz jeszcze własnych rozgrzewek. Dodaj nową albo skopiuj gotową i zmień ją po swojemu.' : 'Brak rozgrzewek.'}</p>
      ) : (
        <ul className="wul-list">
          {list.map((w) => {
            const open = openId === w.id;
            return (
              <li key={w.id} className={`wul-item ${open ? 'open' : ''}`}>
                <button type="button" className="wul-row" aria-expanded={open} onClick={() => setOpenId(open ? null : w.id)}>
                  <span className="grow">
                    <b>{w.name}</b>
                    <span className="muted small wul-meta">
                      ok. {w.min} min · {nEx(w.items.length)}
                    </span>
                  </span>
                  {w.own ? <Tag tone="muted">moja</Tag> : w.run ? <Tag tone="muted">bieg</Tag> : null}
                  <Icon name={open ? 'chevU' : 'chevD'} size={16} />
                </button>
                {open && (
                  <div className="wul-body">
                    <ol className="wul-steps">
                      {w.items.map((x, i) => (
                        <li key={i}>
                          <span>{x.name}</span>
                          <span className="muted">{x.dose}</span>
                        </li>
                      ))}
                    </ol>
                    <div className="actions wul-actions">
                      {onPick && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => onPick(w)}>
                          Wstaw do treningu
                        </button>
                      )}
                      {w.own ? (
                        <>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(structuredClone({ ...w, own: undefined }))}>
                            <Icon name="edit" size={14} /> Edytuj
                          </button>
                          <IconBtn
                            icon="trash"
                            label="Usuń rozgrzewkę"
                            danger
                            onClick={async () => {
                              if (await ask(`Usunąć rozgrzewkę „${w.name}”? Plany, do których już ją wstawiono, zostają bez zmian.`)) await store(removeWarmup(profile.warmups, w.id), 'Usunięto rozgrzewkę.');
                            }}
                          />
                        </>
                      ) : (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit({ id: uid(), name: `${w.name} (moja)`, min: w.min, ...(w.run ? { run: true } : {}), items: structuredClone(w.items) })}>
                          Kopiuj do moich
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted small">Rozgrzewka pojawi się na początku treningu jako lista do odhaczenia. Nie liczy się do serii ani tonażu.</p>
    </>
  );
  return createPortal(
    <Sheet label="Rozgrzewki" onClose={edit ? () => setEdit(null) : onClose}>
      {body}
    </Sheet>,
    document.body,
  );
}

function WarmupForm({ w, isNew, onCancel, onSave }: { w: WarmupPreset; isNew: boolean; onCancel: () => void; onSave: (w: WarmupPreset) => Promise<void> }) {
  // czas policzony z ćwiczeń (nie wpisany ręcznie) zostaje „automatyczny”: po zmianie listy liczy się od nowa
  const [d, setDraft] = useState<WarmupPreset>(() => (w.min === warmupMinutes(w.items.filter((x) => x.name.trim())) ? { ...w, min: 0 } : w));
  const [err, setErr] = useState<string | null>(null);
  // każda zmiana w formularzu chowa komunikat o błędzie (wcześniej zostawał po poprawieniu pola)
  const setD: typeof setDraft = (v) => {
    setErr(null);
    setDraft(v);
  };
  const setItem = (i: number, patch: Partial<WarmupItem>) => setD((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const est = warmupMinutes(d.items.filter((x) => x.name.trim()));
  return (
    <div className="wuf">
      <div>
        <span className="eyebrow">Moje rozgrzewki</span>
        <h3>{isNew ? 'Nowa rozgrzewka' : 'Edytuj rozgrzewkę'}</h3>
      </div>
      <label className="field">
        <span>Nazwa</span>
        <input className="input" value={d.name} placeholder="np. Przed przysiadem" onChange={(e) => setD({ ...d, name: e.target.value })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={!!d.run} onChange={(e) => setD({ ...d, run: e.target.checked || undefined })} /> Przed bieganiem (filtr „Bieg”)
      </label>
      <div className="wuf-rows">
        <div className="wuf-row wuf-row-head muted small" aria-hidden="true">
          <span>Ćwiczenie</span>
          <span>Czas lub powtórzenia</span>
          <span />
        </div>
        {d.items.map((x, i) => (
          <div key={i} className="wuf-row">
            <input className="input" value={x.name} placeholder="Ćwiczenie" aria-label={`Ćwiczenie ${i + 1}`} onChange={(e) => setItem(i, { name: e.target.value })} />
            <input className="input" value={x.dose} placeholder="30 s / 10 powt." aria-label={`Czas lub powtórzenia ${i + 1}`} onChange={(e) => setItem(i, { dose: e.target.value })} />
            <IconBtn icon="trash" label="Usuń ćwiczenie" onClick={() => setD({ ...d, items: d.items.filter((_, j) => j !== i) })} />
          </div>
        ))}
        {d.items.length < 20 && (
          <button type="button" className="link small" onClick={() => setD({ ...d, items: [...d.items, { name: '', dose: '' }] })}>
            + ćwiczenie
          </button>
        )}
      </div>
      <label className="field wuf-min">
        <span>Czas (min)</span>
        <input className="input" inputMode="numeric" value={d.min ? String(d.min) : ''} placeholder={est ? `ok. ${est}` : ''} onChange={(e) => setD({ ...d, min: Math.min(60, Math.max(0, parseInt(e.target.value, 10) || 0)) })} />
        <small className="muted">Puste: policzymy z ćwiczeń{est ? ` (ok. ${est} min)` : ''}.</small>
      </label>
      {err && <p className="warn-text small">{err}</p>}
      <div className="actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Anuluj
        </button>
        <span className="grow" />
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            const p = warmupProblem(d);
            if (p) return setErr(p);
            void onSave({ ...d, min: d.min || est });
          }}
        >
          Zapisz
        </button>
      </div>
    </div>
  );
}
