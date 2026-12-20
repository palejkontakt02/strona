import { useEffect, useRef, useState } from 'react';
import { put } from '../data/db';
import { deleteClientFile, fileProblem, fileUrl, fmtSize, isImage, saveClientFile } from '../data/files';
import { useStore } from '../data/store';
import type { Client, Material } from '../domain';
import { fmtDay, uid } from '../format';
import { msgDay } from '../lib/comms';
import { Card, Icon, IconBtn } from './ui';

/** Odnośnik z pola: dopisuje https://, przepuszcza tylko http(s). */
export function cleanUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : null;
  } catch {
    return null;
  }
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

const seenKey = (clientId: string) => `fitowa-mat-seen-${clientId}`;
/** Pierwsze uruchomienie na tym urządzeniu (brak zapisu): „nowe” tylko z ostatnich 7 dni, nie cała półka. */
function seenAt(clientId: string): string {
  try {
    return localStorage.getItem(seenKey(clientId)) ?? new Date(Date.now() - 7 * 86400000).toISOString();
  } catch {
    return '';
  }
}
/** Ile materiałów podopieczny jeszcze nie widział na tym urządzeniu (licznik przy zakładce „Trener”). */
export function unseenMaterials(client: Client): number {
  const seen = seenAt(client.id);
  return (client.materials ?? []).filter((m) => m.at > seen).length;
}

function useUrls(list: Material[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = list.map((m) => m.ref ?? '').join('|');
  // linki do plików w chmurze są ważne godzinę — odnawiane co 50 min i po powrocie do aplikacji
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    let last = Date.now();
    const renew = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > 10 * 60_000) {
        last = Date.now();
        setFresh((n) => n + 1);
      }
    };
    const t = window.setInterval(() => ((last = Date.now()), setFresh((n) => n + 1)), 50 * 60_000);
    document.addEventListener('visibilitychange', renew);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', renew);
    };
  }, []);
  useEffect(() => {
    let off = false;
    const made: string[] = [];
    void Promise.all(
      list
        .filter((m) => m.kind === 'file' && m.ref)
        .map(async (m) => {
          try {
            const u = await fileUrl(m.ref!);
            if (u.startsWith('blob:')) {
              // spóźniony wynik po sprzątnięciu efektu — od razu zwalniamy
              if (off) URL.revokeObjectURL(u);
              else made.push(u);
            }
            return [m.ref!, u] as const;
          } catch {
            return [m.ref!, ''] as const;
          }
        }),
    ).then((pairs) => !off && setUrls(Object.fromEntries(pairs)));
    return () => {
      off = true;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fresh]);
  return urls;
}

function MaterialList({ list, urls, onRemove, freshAfter }: { list: Material[]; urls: Record<string, string>; onRemove?: (m: Material) => void; freshAfter?: string }) {
  return (
    <ul className="cfiles-list mat-list">
      {list.map((m) => {
        const href = m.kind === 'link' ? (cleanUrl(m.url ?? '') ?? undefined) : urls[m.ref ?? ''] || undefined;
        const img = m.kind === 'file' && isImage(m.type ?? '', m.title);
        const stop = (e: React.MouseEvent) => !href && e.preventDefault();
        return (
          <li key={m.id} className="cfile">
            <a className="cfile-thumb" href={href} target="_blank" rel="noreferrer noopener" aria-label={`Otwórz: ${m.title}`} onClick={stop}>
              {img && href ? <img src={href} alt="" loading="lazy" /> : <span className="cfile-icon">{m.kind === 'link' ? <Icon name="link" size={22} /> : img ? <Icon name="image" size={22} /> : 'PDF'}</span>}
            </a>
            <div className="cfile-info">
              <a className="cfile-name" href={href} target="_blank" rel="noreferrer noopener" onClick={stop}>
                {m.title}
              </a>
              <span className="muted small">
                {m.kind === 'link' ? host(m.url ?? '') : fmtSize(m.size ?? 0)} · {fmtDay(msgDay(m.at))}
                {freshAfter != null && m.at > freshAfter && <b className="mat-new"> · nowe</b>}
              </span>
              {m.note && <span className="small mat-note">{m.note}</span>}
            </div>
            {onRemove && <IconBtn icon="trash" label={`Usuń: ${m.title}`} onClick={() => onRemove(m)} />}
          </li>
        );
      })}
    </ul>
  );
}

/** Karta trenera: materiały dla podopiecznego (pliki PDF / zdjęcia i odnośniki z opisem). */
export function MaterialsEditor({ client }: { client: Client }) {
  const { apply, ask, toast } = useStore();
  const list = client.materials ?? [];
  const latest = useRef(client);
  latest.current = client;
  const urls = useUrls(list);
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [url, setUrl] = useState('');
  const [open, setOpen] = useState(false);

  const save = (materials: Material[], msg?: string) => apply([put('clients', { ...latest.current, materials })], msg);
  const meta = () => ({ note: note.trim().slice(0, 300) || undefined, at: new Date().toISOString() });
  const reset = () => {
    setTitle('');
    setNote('');
    setUrl('');
    setOpen(false);
  };

  const addFiles = async (picked: FileList | null) => {
    if (!picked?.length) return;
    const added: Material[] = [];
    // kopia od razu: pole pliku jest czyszczone zaraz po wyborze, a lista `picked` jest „żywa”
    const files = Array.from(picked);
    for (const f of files) {
      const bad = fileProblem(f);
      if (bad) {
        toast(bad);
        continue;
      }
      setBusy((b) => b + 1);
      try {
        const saved = await saveClientFile(f, client.id);
        const name = (files.length === 1 && title.trim()) || f.name.replace(/\.[a-z0-9]+$/i, '') || 'plik';
        added.push({ id: uid(), kind: 'file', title: name.slice(0, 120), ref: saved.ref, type: saved.type, size: saved.size, ...meta() });
      } catch {
        toast(`Nie udało się wysłać „${f.name}”. Sprawdź połączenie i spróbuj ponownie.`);
      } finally {
        setBusy((b) => b - 1);
      }
    }
    if (added.length && (await save([...added, ...(latest.current.materials ?? [])], added.length > 1 ? 'Materiały dodane.' : 'Materiał dodany.'))) reset();
  };

  const addLink = async () => {
    const href = cleanUrl(url);
    if (!href) return toast('Wklej pełny adres strony, np. https://przyklad.pl/artykul.');
    const m: Material = { id: uid(), kind: 'link', title: (title.trim() || host(href)).slice(0, 120), url: href, ...meta() };
    if (await save([m, ...(latest.current.materials ?? [])], 'Odnośnik dodany.')) reset();
  };

  const remove = async (m: Material) => {
    if (!(await ask(`Usunąć „${m.title}”? Zniknie też u podopiecznego.`, { confirm: 'Usuń' }))) return;
    if ((await save((latest.current.materials ?? []).filter((x) => x.id !== m.id), 'Materiał usunięty.')) && m.ref) void deleteClientFile(m.ref);
  };

  return (
    <Card
      title={list.length ? `Materiały dla podopiecznego (${list.length})` : 'Materiały dla podopiecznego'}
      className="mat-card"
      action={
        !open && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
            <Icon name="plus" size={14} /> Dodaj
          </button>
        )
      }
    >
      {!list.length && !open && <p className="muted small">Zalecenia, dieta, rozpiska rozgrzewki, artykuł albo film — podopieczny widzi je w zakładce „Trener”.</p>}
      {open && (
        <div className="mat-form">
          <label className="field">
            <span>Nazwa</span>
            <input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="np. Zalecenia żywieniowe" />
          </label>
          <label className="field">
            <span>Opis (nieobowiązkowo)</span>
            <input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="np. przeczytaj przed środą" />
          </label>
          <label className="field">
            <span>Odnośnik (zostaw puste, jeśli dodajesz plik)</span>
            <input className="input" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </label>
          <input ref={pick} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => (void addFiles(e.target.files), (e.target.value = ''))} />
          <div className="mat-actions">
            {url.trim() ? (
              <button type="button" className="btn btn-primary" onClick={() => void addLink()}>
                <Icon name="link" size={16} /> Dodaj odnośnik
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => pick.current?.click()} disabled={busy > 0} aria-busy={busy > 0}>
                <Icon name="clip" size={16} /> {busy > 0 ? 'Wysyłam…' : 'Wybierz plik (PDF, zdjęcie)'}
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={reset} disabled={busy > 0}>
              Anuluj
            </button>
          </div>
        </div>
      )}
      {list.length > 0 && <MaterialList list={list} urls={urls} onRemove={(m) => void remove(m)} />}
    </Card>
  );
}

/** Półka u podopiecznego (zakładka „Trener”): tylko do czytania; bez materiałów nic nie pokazuje. */
export function MaterialsShelf({ client }: { client: Client }) {
  const list = client.materials ?? [];
  const urls = useUrls(list);
  // „nowe” = dodane po ostatnim otwarciu zakładki; samo otwarcie je odhacza (znaczek zostaje do wyjścia)
  const [seen] = useState(() => seenAt(client.id));
  const newest = list.reduce((a, m) => (m.at > a ? m.at : a), '');
  useEffect(() => {
    if (!newest || newest <= seenAt(client.id)) return;
    try {
      localStorage.setItem(seenKey(client.id), newest);
    } catch {
      // bez zapamiętania
    }
  }, [client.id, newest]);
  if (!list.length) return null;
  return (
    <section className="card mat-shelf" aria-label="Materiały od trenera">
      <div className="card-head">
        <h4>Materiały od trenera</h4>
      </div>
      <MaterialList list={list} urls={urls} freshAfter={seen} />
    </section>
  );
}
