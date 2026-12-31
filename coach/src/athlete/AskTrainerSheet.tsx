import { useEffect, useState } from 'react';
import type { Client, MsgRef } from '../domain';
import { DraftPreview, RefTag, useAttach, useSendMessage, type Draft } from '../components/Chat';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import '../styles/player-focus.css';

/**
 * „Zapytaj trenera” w odtwarzaczu: nagranie serii i pytanie w jednym arkuszu. Trener dostaje film od razu
 * z ćwiczeniem, serią i ciężarem (wiadomość w rozmowie z odnośnikiem do ćwiczenia). Pytanie wpisuje podopieczny sam.
 */
export function AskTrainerSheet({ client, msgRef, setInfo, onClose }: { client: Client; msgRef: MsgRef; /** „seria 2 z 4 · 100 kg × 5” */ setInfo: string; onClose: () => void }) {
  const send = useSendMessage(client, false);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const attach = useAttach((d) => setDraft((cur) => (cur && URL.revokeObjectURL(cur.url), d)));
  useEffect(() => () => void (draft && URL.revokeObjectURL(draft.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const can = !!text.trim() || !!draft;
  const submit = async () => {
    if (busy || !can) return;
    setBusy(true);
    const q = text.trim();
    // kontekst serii w treści: trener widzi ciężar i serię także w e-mailu i na liście wiadomości
    const body = `Pytanie o technikę${setInfo ? ` (${setInfo})` : ''}${q ? `: ${q}` : draft ? ': nagranie do oceny' : ''}`;
    const ok = await send(body, { draft, ref: msgRef });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet label="Zapytaj trenera" onClose={onClose}>
      <div className="between">
        <h2 className="ask-title">Zapytaj trenera</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <RefTag r={msgRef} />
      {setInfo && <p className="muted small ask-set">{setInfo}</p>}
      <form
        className="ref-form ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {draft ? (
          <>
            <DraftPreview d={draft} onRemove={() => setDraft((cur) => (cur && URL.revokeObjectURL(cur.url), null))} />
            <div className="ref-attach">
              <button type="button" className="btn btn-ghost btn-sm" onClick={attach.recordVideo}>
                Nagraj ponownie
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={attach.pickVideo}>
                Z galerii
              </button>
            </div>
          </>
        ) : (
          <div className="ask-record">
            <button type="button" className="btn btn-secondary btn-lg" onClick={attach.recordVideo}>
              <Icon name="cam" size={18} /> Nagraj serię
            </button>
            <button type="button" className="btn btn-ghost" onClick={attach.pickVideo}>
              Z galerii
            </button>
          </div>
        )}
        <label className="field">
          <span>O co chcesz zapytać?</span>
          <textarea className="input" rows={3} maxLength={1800} value={text} onChange={(e) => setText(e.target.value)} placeholder="Napisz swoimi słowami" aria-label="Pytanie do trenera" />
        </label>
        <p className="muted small">{draft ? 'Trener dostanie nagranie razem z ćwiczeniem, serią i ciężarem. Odpowie w zakładce Trener.' : 'Możesz wysłać samo pytanie albo dołączyć nagranie serii.'}</p>
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !can}>
          {busy ? 'Wysyłam…' : 'Wyślij trenerowi'}
        </button>
      </form>
      {attach.ui}
    </Sheet>
  );
}
