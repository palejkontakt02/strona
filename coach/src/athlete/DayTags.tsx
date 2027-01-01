/** 195. „Co było inaczej?”: wiersz na „Dziś” i arkusz z czterema kafelkami. Logika: lib/dayTags.ts, dane: data/dayTags.ts. */
import { useState } from 'react';
import '../styles/zdrowie-postep.css';
import type { Client, TrainingSession } from '../domain';
import { Sheet } from '../components/Sheet';
import { Switch } from '../components/Switch';
import { Icon } from '../components/ui';
import { tagsSaved, useDayTags } from '../data/dayTags';
import { useStore } from '../data/store';
import { fmtDay, fmtLong } from '../format';
import { addDays, todayISO } from '../lib/dates';
import { DAY_TAGS, marksFor, markText, TAG_LABEL, type DayTag, type DayTags } from '../lib/dayTags';
import { liftDays } from '../lib/progressBase';
import { hasConsent } from '../lib/rodo';

const PATHS: Record<DayTag, string> = {
  alkohol: 'M7.5 3h9v5.5L14 12.5h-4L7.5 8.5zM12 12.5V20M8.5 20.5h7',
  podroz: 'M3.5 8h17v11.5h-17zM9 8V4.5h6V8M3.5 13h17',
  nocna: 'M19.5 14.5A8 8 0 1 1 10 4.5a6.5 6.5 0 0 0 9.5 10z',
  stres: 'M13.5 3L6 13.5h5L9.5 21 18 10h-5.5z',
};
/** Ścieżka symbolu w układzie 24×24 (także pod wykresem). */
export const TagPath = ({ tag }: { tag: DayTag }) => <path d={PATHS[tag]} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />;

/** Wiersz na „Dziś”; u trenera („Zobacz jako”) tylko udostępnione znaczniki i bez zapisu. */
export function DayTagsRow({ client, readOnly }: { client: Client; readOnly: boolean }) {
  const list = useDayTags(client.id, readOnly);
  const [open, setOpen] = useState(false);
  const today = todayISO();
  const now = list.find((d) => d.date === today)?.tags ?? [];
  if (readOnly && !now.length) return null;
  return (
    <>
      <button type="button" className="zd-row" disabled={readOnly} onClick={() => setOpen(true)}>
        <span className="td-row-title">Co było inaczej</span>
        <span className="td-row-hint muted small">{now.length ? now.map((t) => TAG_LABEL[t].toLowerCase()).join(', ') : 'zwykły dzień'}</span>
        <Icon name="chevR" size={16} />
      </button>
      {open && <DayTagsSheet client={client} list={list} onClose={() => setOpen(false)} />}
    </>
  );
}

function DayTagsSheet({ client, list, onClose }: { client: Client; list: DayTags[]; onClose: () => void }) {
  const { saveDayTags, toast } = useStore();
  const today = todayISO();
  const [date, setDate] = useState(today);
  const last = list[list.length - 1];
  const of = (d: string): DayTags => list.find((x) => x.date === d) ?? { date: d, tags: [], share: last?.share ?? true, shareAlcohol: false };
  const [e, setE] = useState<DayTags>(() => of(today));
  const [busy, setBusy] = useState(false);
  const health = hasConsent(client, 'health');
  const alc = e.tags.includes('alkohol');
  const other = e.tags.some((t) => t !== 'alkohol');
  const pick = (d: string) => (setDate(d), setE(of(d)));
  const save = async () => {
    setBusy(true);
    try {
      const entry = { ...e, tags: DAY_TAGS.filter((t) => e.tags.includes(t)) };
      const r = await saveDayTags(client.id, entry);
      tagsSaved(client.id, entry);
      toast(r === 'queued' ? 'Zapisane na telefonie. Wyśle się, gdy wróci internet.' : entry.tags.length ? 'Zapisane. Znajdziesz to pod wykresem ćwiczenia.' : 'Zapisane jako zwykły dzień.');
      onClose();
    } catch (x) {
      const m = (x as Error).message;
      toast(m === 'DB_OUTDATED' ? 'Nie zapisało się. Baza wymaga aktualizacji po stronie trenera (sekcja 74 w hardening.sql).' : 'Nie udało się zapisać. Sprawdź połączenie i spróbuj ponownie.');
      setBusy(false);
    }
  };
  return (
    <Sheet label="Co było inaczej?" onClose={onClose}>
      <div className="zd zd-tags">
        <div className="between zd-top">
          <span className="muted small first-cap">{fmtLong(date)}</span>
          <span className="zd-top-acts">
            <button type="button" className="link small" onClick={() => pick(date === today ? addDays(today, -1) : today)}>
              {date === today ? 'Wczoraj' : 'Dziś'}
            </button>
            <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
              <Icon name="x" />
            </button>
          </span>
        </div>
        <h2 className="zd-head">Co było inaczej?</h2>
        <div className="zd-tiles" role="group" aria-label="Co było inaczej">
          {DAY_TAGS.map((t) => {
            const on = e.tags.includes(t);
            return (
              <button key={t} type="button" className={`zd-tile ${on ? 'on' : ''}`} aria-pressed={on} disabled={t === 'alkohol' && !health && !on} onClick={() => setE({ ...e, tags: on ? e.tags.filter((x) => x !== t) : [...e.tags, t] })}>
                <svg width={26} height={26} viewBox="0 0 24 24" aria-hidden="true">
                  <TagPath tag={t} />
                </svg>
                <b>{TAG_LABEL[t]}</b>
              </button>
            );
          })}
        </div>
        <p className="muted small">{health ? 'Zwykły dzień? Nic nie zaznaczaj.' : 'Zwykły dzień? Nic nie zaznaczaj. Alkohol to dane o zdrowiu: najpierw włącz zgodę w Ustawieniach, Dane i konto.'}</p>
        {/* alkohol ma własną zgodę: wspólny przełącznik nigdy go nie odsłania */}
        {(other || !alc) && (
          <div className="zd-switch">
            <span>
              <b>Trener widzi ten znacznik</b>
              <span className="muted small">alkohol jest domyślnie ukryty</span>
            </span>
            <Switch on={e.share} label="Trener widzi ten znacznik" onClick={() => setE({ ...e, share: !e.share })} />
          </div>
        )}
        {alc && (
          <div className="zd-switch zd-in">
            <span>
              <b>Trener widzi alkohol</b>
              <span className="muted small">{e.shareAlcohol ? 'tylko ten dzień, możesz to cofnąć' : 'teraz widzisz go tylko Ty'}</span>
            </span>
            <Switch on={e.shareAlcohol} label="Trener widzi alkohol" onClick={() => setE({ ...e, shareAlcohol: !e.shareAlcohol })} />
          </div>
        )}
        <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void save()}>
          {busy ? 'Zapisuję…' : 'Zapisz'}
        </button>
      </div>
    </Sheet>
  );
}

/** Trener i Monitoring: słabsze dni ćwiczenia z wyjaśnieniem (trener widzi tylko udostępnione znaczniki). */
export function LiftMarks({ client, sessions, name, asTrainer }: { client: Client; sessions: TrainingSession[]; name: string; asTrainer: boolean }) {
  const list = useDayTags(client.id, asTrainer);
  const days = liftDays(sessions, name);
  const marks = marksFor(days.map((d) => d.date), list).slice(-3).reverse();
  if (!marks.length) return null;
  return (
    <ul className="zd-marks" aria-label="Co było inaczej">
      {marks.map((m) => (
        <li key={m.date} className="small">
          <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true">
            <TagPath tag={m.tags[0]} />
          </svg>
          <span>
            <b>
              {fmtDay(m.date)}, {String(days.find((d) => d.date === m.date)!.load).replace('.', ',')} kg
            </b>{' '}
            <span className="muted">{markText(m, days)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
