import { useEffect, useRef, useState } from 'react';
import type { ClinicalNote, MsgMedia } from '../domain';
import { chatMediaUrl, saveChatMedia } from '../data/chatMedia';
import { useStore } from '../data/store';
import { uid } from '../format';
import { canRecordVoice, useVoiceRecorder, VoicePlayer, type VoiceClip } from './VoiceNote';
import { Icon } from './ui';
import '../styles/prowadzenie.css';

/** Limit nagrania notatki po treningu (s). */
export const AFTER_NOTE_MAX_S = 20;
export const AFTER_TAGS = ['technika', 'ból', 'ciężar', 'samopoczucie', 'do sprawdzenia'] as const;

export interface AfterDraft {
  text: string;
  clip: VoiceClip | null;
  tags: string[];
}
export const emptyAfterDraft = (): AfterDraft => ({ text: '', clip: null, tags: [] });
export const afterDraftEmpty = (d: AfterDraft) => !d.text.trim() && !d.clip;

/** Zapisuje nagranie (jeśli jest) i składa wpis do notatek trenera. Rzuca błąd, gdy pliku nie da się zapisać. */
export async function afterNoteFrom(d: AfterDraft, clientId: string, date: string, sessionId?: string): Promise<ClinicalNote> {
  let audio: MsgMedia | undefined;
  // prywatna notatka trenera: nagranie idzie do folderu tylko dla trenera (podopieczny nie ma do niego dostępu)
  if (d.clip) audio = await saveChatMedia(d.clip.blob, 'audio', clientId, d.clip.dur, { trainerOnly: true });
  return {
    id: uid(),
    date,
    text: d.text.trim().slice(0, 4000) || (audio ? 'Notatka głosowa' : ''),
    after: true,
    ...(sessionId ? { sessionId } : {}),
    ...(audio ? { audio } : {}),
    ...(d.tags.length ? { tags: d.tags } : {}),
  };
}

/**
 * Notatka po treningu: do wyboru nagranie głosowe (do 20 s, jedno dotknięcie) albo wpisanie tekstu.
 * Tekst można dyktować z klawiatury telefonu; nagranie i tekst mogą iść razem.
 */
export function AfterNoteInput({ value, onChange, placeholder = 'np. Bark bez bólu, zostajemy na 80 kg.' }: { value: AfterDraft; onChange: (d: AfterDraft) => void; placeholder?: string }) {
  const { toast } = useStore();
  const can = canRecordVoice();
  const [how, setHow] = useState<'text' | 'voice'>('text');
  // nagranie kończy się później niż render, w którym ruszyło: bierzemy najnowszy szkic
  const vref = useRef(value);
  vref.current = value;
  const rec = useVoiceRecorder(
    (clip) => onChange({ ...vref.current, clip: { ...clip, dur: Math.min(clip.dur, AFTER_NOTE_MAX_S) } }),
    (msg) => toast(msg),
  );
  // limit 20 s: nagranie kończy się samo
  useEffect(() => {
    if (rec.state === 'rec' && rec.secs >= AFTER_NOTE_MAX_S) rec.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.secs, rec.state]);
  const left = Math.max(0, AFTER_NOTE_MAX_S - rec.secs);
  const toggleTag = (t: string) => onChange({ ...value, tags: value.tags.includes(t) ? value.tags.filter((x) => x !== t) : [...value.tags, t] });
  return (
    <div className="an">
      <div className="seg seg-sm an-how" role="radiogroup" aria-label="Sposób dodania notatki">
        <button type="button" role="radio" aria-checked={how === 'text'} className={how === 'text' ? 'active' : ''} onClick={() => setHow('text')}>
          <Icon name="edit" size={15} /> Wpisz
        </button>
        <button type="button" role="radio" aria-checked={how === 'voice'} className={how === 'voice' ? 'active' : ''} onClick={() => setHow('voice')}>
          <Icon name="mic" size={15} /> Nagraj
        </button>
      </div>
      {how === 'voice' &&
        (can ? (
          <div className="an-voice">
            {value.clip && rec.state === 'idle' ? (
              <div className="an-clip">
                <VoicePlayer src={value.clip.url} dur={value.clip.dur} label="Notatka głosowa" />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...value, clip: null })}>
                  Usuń nagranie
                </button>
              </div>
            ) : (
              <button type="button" className={`an-rec ${rec.state === 'rec' ? 'on' : ''}`} aria-pressed={rec.state === 'rec'} onClick={() => (rec.state === 'idle' ? void rec.start() : rec.stop())}>
                <span className="an-rec-dot" aria-hidden="true">
                  <Icon name={rec.state === 'rec' ? 'stop' : 'mic'} size={26} />
                </span>
                {rec.state === 'rec' ? (
                  <span className="an-rec-tx">
                    <b className="num">nagrywam 0:{String(rec.secs).padStart(2, '0')}</b>
                    <span className="muted small">
                      zostało {left} s z {AFTER_NOTE_MAX_S}. Dotknij, aby zakończyć
                    </span>
                  </span>
                ) : (
                  <span className="an-rec-tx">
                    <b>{rec.state === 'starting' ? 'Włączam mikrofon…' : 'Dotknij i mów'}</b>
                    <span className="muted small">do {AFTER_NOTE_MAX_S} sekund, nagranie trafi do karty podopiecznego</span>
                  </span>
                )}
              </button>
            )}
          </div>
        ) : (
          <p className="muted small">Ta przeglądarka nie nagrywa dźwięku. Wpisz notatkę albo podyktuj ją z klawiatury telefonu.</p>
        ))}
      <label className="field">
        <span className="sr-only">Treść notatki</span>
        <textarea
          className="input"
          rows={how === 'voice' ? 2 : 3}
          value={value.text}
          maxLength={4000}
          placeholder={how === 'voice' ? 'Tekst do nagrania (opcjonalnie). Możesz podyktować z klawiatury.' : placeholder}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
        />
      </label>
      <div className="lt-tags" role="group" aria-label="Etykiety notatki">
        {[...AFTER_TAGS, ...value.tags.filter((t) => !(AFTER_TAGS as readonly string[]).includes(t))].map((t) => (
          <button key={t} type="button" className={`chip ${value.tags.includes(t) ? 'active' : ''}`} aria-pressed={value.tags.includes(t)} onClick={() => toggleTag(t)}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Odtwarzacz nagrania notatki zapisanej w karcie (adres pobierany przy pokazaniu). */
export function AfterNoteAudio({ media }: { media: MsgMedia }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    let url = '';
    chatMediaUrl(media)
      .then((u) => {
        url = u;
        if (live) setSrc(u);
      })
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    };
  }, [media]);
  if (err) return <p className="muted small">Nagranie niedostępne ({err})</p>;
  return <VoicePlayer src={src} dur={media.dur} label="Notatka głosowa" />;
}
