/**
 * „Udostępnij grafikę” po treningu (ekran „Trening zakończony” i szczegóły treningu w historii):
 * podgląd w arkuszu z przełącznikami format (relacja / post), styl (ciemny / przezroczysty) i własne zdjęcie jako tło.
 * Treść: lib/workoutShare.ts, rysowanie: workoutCard.ts, udostępnienie / pobranie: shareCanvas.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TrainingSession } from '../domain';
import { Icon, Seg } from '../components/ui';
import { Sheet } from '../components/Sheet';
import { useStore } from '../data/store';
import { useTrainerProfile } from '../data/trainerProfile';
import { SHARE_FORMAT_LABEL, SHARE_STYLE_LABEL, workoutShare, type ShareFormat, type ShareStyle } from '../lib/workoutShare';
import { shareOrDownload } from './shareCanvas';
import { loadPhoto, renderWorkoutCard, type CardOptions } from './workoutCard';

const FORMATS = ['Relacja', 'Post'] as const;
const STYLES = ['Ciemny', 'Przezroczysty'] as const;
const FMT: Record<(typeof FORMATS)[number], ShareFormat> = { Relacja: 'story', Post: 'post' };
const STY: Record<(typeof STYLES)[number], ShareStyle> = { Ciemny: 'dark', Przezroczysty: 'clear' };

export function WorkoutShareSheet({ session, records, onClose }: { session: TrainingSession; records?: { name: string; load?: number | null }[]; onClose: () => void }) {
  const { toast } = useStore();
  const { profile } = useTrainerProfile();
  const [fmt, setFmt] = useState<(typeof FORMATS)[number]>('Relacja');
  const [sty, setSty] = useState<(typeof STYLES)[number]>('Ciemny');
  const [photo, setPhoto] = useState<CardOptions['photo'] | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const data = useMemo(() => workoutShare(session, { records, trainer: profile.name }), [session, records, profile.name]);
  const format = FMT[fmt];
  const style = STY[sty];

  useEffect(() => {
    let off = false;
    let u: string | null = null;
    setErr(false);
    renderWorkoutCard(data, { format, style, photo: photo ?? undefined })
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
  }, [data, format, style, photo]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) return toast('Wybierz zdjęcie.');
    try {
      setPhoto(await loadPhoto(f));
    } catch {
      toast('Nie udało się otworzyć zdjęcia.');
    }
  };

  const share = async () => {
    if (!blob || busy) return;
    setBusy(true);
    try {
      const name = `${data.fileBase}-${format === 'story' ? 'relacja' : 'post'}${photo ? '-zdjecie' : style === 'clear' ? '-bez-tla' : ''}.png`;
      const res = await shareOrDownload(blob, name, data.title);
      if (res === 'downloaded') toast('Grafika zapisana w pobranych plikach.');
    } finally {
      setBusy(false);
    }
  };

  const clear = style === 'clear' && !photo;
  return (
    <Sheet label="Grafika do udostępnienia" onClose={onClose}>
      <h2>Udostępnij grafikę</h2>
      <div className="ws-controls">
        <Seg options={FORMATS} value={fmt} onChange={setFmt} label="Format grafiki" />
        <Seg options={STYLES} value={sty} onChange={setSty} label="Styl grafiki" />
      </div>
      <div className={`ws-preview ws-${format}${clear ? ' ws-checker' : ''}`}>
        {url ? (
          <img src={url} alt={`Grafika treningu ${data.title}: ${data.stats.map((s) => `${s.label} ${s.value}${s.unit ? ` ${s.unit}` : ''}`).join(', ')}`} data-format={format} data-style={photo ? 'photo' : style} />
        ) : (
          <p className="muted small">{err ? 'Nie udało się przygotować grafiki.' : 'Przygotowuję grafikę…'}</p>
        )}
      </div>
      <p className="muted small ws-hint">
        {photo
          ? 'Zdjęcie zostaje w telefonie: grafika powstaje na tym urządzeniu.'
          : clear
            ? 'Przezroczyste tło: nałóż grafikę na swoje zdjęcie w relacji (białe napisy).'
            : `${SHARE_FORMAT_LABEL[format]} · ${SHARE_STYLE_LABEL[style].toLowerCase()} styl`}
      </p>
      <div className="ws-photo">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
          <Icon name="image" size={16} /> {photo ? 'Zmień zdjęcie' : 'Ze zdjęciem'}
        </button>
        {photo && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhoto(null)}>
            Bez zdjęcia
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      <button type="button" className="btn btn-primary btn-block" disabled={!blob || busy} onClick={() => void share()}>
        <Icon name="download" size={18} /> {busy ? 'Przygotowuję…' : 'Udostępnij'}
      </button>
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        Zamknij
      </button>
    </Sheet>
  );
}
