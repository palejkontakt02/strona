/**
 * „Grafika z rekordem” (karta podopiecznego → Monitoring → Ostatnie rekordy): podgląd w arkuszu,
 * relacja / post, przełączniki imię / ciężar / masa ciała, udostępnienie albo pobranie PNG.
 * Wymaga zgody podopiecznego „Publikacja moich wyników przez trenera” (lib/rodo.ts); bez niej „Poproś o zgodę”.
 * Treść: lib/recordShare.ts, rysowanie: athlete/recordCard.ts.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Client, TrainingSession } from '../../domain';
import { Icon, Seg } from '../../components/ui';
import { Sheet } from '../../components/Sheet';
import { useSendMessage } from '../../components/Chat';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import { consentState } from '../../lib/rodo';
import { DEFAULT_TOGGLES, recordLines, recordShare, type RecordToggles } from '../../lib/recordShare';
import type { ShareFormat } from '../../lib/workoutShare';
import { shareOrDownload } from '../../athlete/shareCanvas';
import { renderRecordCard } from '../../athlete/recordCard';

const FORMATS = ['Relacja', 'Post'] as const;
const FMT: Record<(typeof FORMATS)[number], ShareFormat> = { Relacja: 'story', Post: 'post' };
const TOGGLES: [keyof RecordToggles, string][] = [
  ['name', 'Imię'],
  ['weight', 'Ciężar'],
  ['body', 'Masa ciała'],
];

/** Treść prośby o zgodę (wiadomość do podopiecznego). */
export const PUBLISH_ASK =
  'Masz świetny wynik i chętnie pokażę go na Instagramie jako grafikę z rekordem (ćwiczenie i wynik, imię tylko jeśli chcesz). Jeśli się zgadzasz, włącz w aplikacji: Ustawienia, Moje dane, zgoda „Publikacja moich wyników przez trenera”. Zgodę wycofasz w każdej chwili.';

const longDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });

export function RecordShareSheet({
  client,
  sessions,
  rec,
  onClose,
}: {
  client: Client;
  sessions: TrainingSession[];
  rec: { name: string; date: string; load: unknown; reps: unknown };
  onClose: () => void;
}) {
  const { toast } = useStore();
  const { profile } = useTrainerProfile();
  const send = useSendMessage(client, true);
  const consent = consentState(client, 'publish');
  const [fmt, setFmt] = useState<(typeof FORMATS)[number]>('Relacja');
  const [tg, setTg] = useState<RecordToggles>(DEFAULT_TOGGLES);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const data = useMemo(() => recordShare(client, sessions, rec), [client, sessions, rec]);
  const lines = useMemo(() => recordLines(data, tg), [data, tg]);
  const format = FMT[fmt];
  const allowed = consent === 'on';
  const asked = (client.replies ?? []).some((r) => r.text === PUBLISH_ASK);

  useEffect(() => {
    if (!allowed) return;
    let off = false;
    let u: string | null = null;
    setErr(false);
    renderRecordCard({ lines, dateText: longDate(data.date), handle: profile.instagram }, format)
      .then((b) => {
        if (off) return;
        u = URL.createObjectURL(b);
        setBlob(b);
        setUrl(u);
      })
      .catch(() => !off && setErr(true));
    return () => {
      off = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [allowed, lines, format, data.date, profile.instagram]);

  const share = async () => {
    if (!blob || busy) return;
    setBusy(true);
    try {
      const res = await shareOrDownload(blob, `${data.fileBase}-${format === 'story' ? 'relacja' : 'post'}.png`, `Rekord: ${data.exercise}`);
      if (res === 'downloaded') toast('Grafika zapisana w pobranych plikach.');
    } finally {
      setBusy(false);
    }
  };

  const ask = async () => {
    if (busy) return;
    setBusy(true);
    await send(PUBLISH_ASK, { okMessage: 'Prośba o zgodę wysłana.' });
    setBusy(false);
  };

  const first = data.firstName || 'Podopieczny';
  return (
    <Sheet label="Grafika z rekordem" onClose={onClose}>
      <h2>Grafika z rekordem</h2>
      <p className="muted small rs-sub">
        {data.exercise} · {longDate(data.date)}
      </p>
      {!allowed ? (
        <div className="rs-consent">
          <p>
            <b>{first} nie zgodził(a) się jeszcze na publikację wyników.</b>
          </p>
          <p className="muted small">
            {consent === 'off'
              ? 'Zgoda została wycofana albo odmówiona. Grafikę przygotujesz, gdy podopieczny ją włączy.'
              : 'Grafikę przygotujesz, gdy podopieczny włączy u siebie zgodę „Publikacja moich wyników przez trenera” (Ustawienia, Moje dane).'}
          </p>
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void ask()}>
            <Icon name="chat" size={18} /> {asked ? 'Poproś o zgodę jeszcze raz' : 'Poproś o zgodę'}
          </button>
          {asked && <p className="muted small rs-asked">Prośba już wysłana w rozmowie.</p>}
        </div>
      ) : (
        <>
          <div className="ws-controls">
            <Seg options={FORMATS} value={fmt} onChange={setFmt} label="Format grafiki" />
          </div>
          <div className="chips rs-toggles" role="group" aria-label="Co pokazać na grafice">
            {TOGGLES.map(([k, label]) => {
              const disabled = (k === 'body' && !data.bodyweight) || (k === 'name' && !data.firstName) || (k === 'weight' && data.load == null);
              return (
                <button key={k} type="button" className={`chip ${tg[k] && !disabled ? 'active' : ''}`} aria-pressed={tg[k] && !disabled} disabled={disabled} onClick={() => setTg((t) => ({ ...t, [k]: !t[k] }))}>
                  {tg[k] && !disabled && <Icon name="check" size={14} />} {label}
                </button>
              );
            })}
          </div>
          <div className={`ws-preview ws-${format}`}>
            {url ? (
              <img src={url} alt={`Grafika z rekordem: ${lines.exercise} ${lines.big}${lines.unit ? ` ${lines.unit}` : ''}`} data-format={format} />
            ) : (
              <p className="muted small">{err ? 'Nie udało się przygotować grafiki.' : 'Przygotowuję grafikę…'}</p>
            )}
          </div>
          <p className="muted small ws-hint">
            {profile.instagram ? `Podpis: @${profile.instagram}` : 'Dodaj konto na Instagramie w Ustawieniach (Mój profil), pojawi się na dole grafiki.'}
            {!data.bodyweight && ' Masa ciała: brak pomiaru wagi.'}
          </p>
          <button type="button" className="btn btn-primary btn-block" disabled={!blob || busy} onClick={() => void share()}>
            <Icon name="download" size={18} /> {busy ? 'Przygotowuję…' : 'Udostępnij'}
          </button>
        </>
      )}
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        Zamknij
      </button>
    </Sheet>
  );
}
