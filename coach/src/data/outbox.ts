import { applyChanges, type Change, type Db } from './db';

/**
 * Kolejka zapisów offline („skrzynka nadawcza”): zmiana, której nie udało się wysłać z powodu braku sieci,
 * czeka w localStorage tego urządzenia (osobno dla każdego konta) i jest wysyłana po powrocie internetu —
 * po kolei, a kilka zapisów tego samego rekordu (kolekcja + id) to jeden wpis z najnowszą wersją.
 */

const PREFIX = 'fitowa-outbox:';

/** Zapis, który nie odpowie w tym czasie, traktujemy jak brak sieci (słaby zasięg na sali) — trafia do kolejki. */
export const APPLY_TIMEOUT_MS = 15_000;

export function withTimeout<T>(p: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  if (!(ms > 0)) return p;
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      // zapytanie, na które już nie czekamy, nie może dojść do bazy później (i nadpisać nowszej wersji)
      onTimeout?.();
      reject(new Error('Request timed out'));
    }, ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

/** Klucz rekordu: kolekcja + id. */
export const changeKey = (c: Change) => `${c.col}:${c.op === 'del' ? c.id : (c.item as { id: string }).id}`;

/** Dopisuje zmiany do kolejki; ten sam rekord — nowsza wersja zastępuje starszą w jej miejscu (kolejność zostaje). */
export function enqueue(box: readonly Change[], changes: readonly Change[]): Change[] {
  const out = [...box];
  for (const ch of changes) {
    const i = out.findIndex((x) => changeKey(x) === changeKey(ch));
    if (i >= 0) out[i] = ch;
    else out.push(ch);
  }
  return out;
}

/** Błąd do ponowienia (brak internetu, zerwane połączenie, wygasłe logowanie, 429, 5xx) — a nie odmowa bazy (RLS, walidacja), której ponawianie nic nie da. */
export function isNetworkError(e: unknown, online: boolean = typeof navigator === 'undefined' ? true : navigator.onLine !== false): boolean {
  const err = (e ?? {}) as { message?: unknown; code?: unknown; status?: unknown; name?: unknown };
  const code = typeof err.code === 'string' ? err.code : '';
  const text = typeof err.message === 'string' ? err.message : String(e);
  // chwilowe: wygasłe logowanie (odświeży się samo), limit zapytań, przeciążenie / awaria serwera — spróbuj później
  if (code === 'PGRST301' || code === 'PGRST303' || /jwt expired|token.*expired|too many requests|rate limit/i.test(text)) return true;
  if (typeof err.status === 'number' && (err.status === 401 || err.status === 408 || err.status === 429 || err.status >= 500)) return true;
  // chwilowe po stronie serwera: PostgREST bez bazy / cache schematu (restart), brak połączenia z bazą, przeciążenie, przekroczony czas, konflikt serializacji
  if (/^(PGRST00[0-3]|08...|53...|57014|57P0[1-3]|40001|40P01)$/.test(code)) return true;
  // odpowiedź bez kodu i nie z bazy (np. strona HTML z 502 od bramki) — też chwilowe
  if (!code && /<html|bad gateway|service unavailable|gateway time-?out|upstream/i.test(text)) return true;
  // kod z bazy / PostgREST (np. 42501, 23514) = serwer odpowiedział odmową — ponawianie nic nie da
  if (/^(\d{5}|[A-Z]{5}|PGRST\d+)$/.test(code)) return false;
  if (typeof err.status === 'number' && err.status >= 400 && err.status < 500) return false;
  if (!online) return true;
  const msg = `${typeof err.name === 'string' ? err.name : ''} ${typeof err.message === 'string' ? err.message : String(e)}`;
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|network error|timed? ?out|aborterror|ERR_INTERNET|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(msg);
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function readOutbox(scope: string, st: Storage | undefined = storage()): Change[] {
  try {
    const raw = st?.getItem(PREFIX + scope);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((c): c is Change => !!c && typeof c === 'object' && (c.op === 'put' || c.op === 'del') && typeof c.col === 'string') : [];
  } catch {
    return [];
  }
}

export function writeOutbox(scope: string, box: readonly Change[], st: Storage | undefined = storage()): void {
  try {
    if (box.length) st?.setItem(PREFIX + scope, JSON.stringify(box));
    else st?.removeItem(PREFIX + scope);
  } catch {
    // brak miejsca / dostępu — kolejka zostaje w pamięci tej karty
  }
}

export interface FlushResult {
  sent: number;
  /** Zmiany odrzucone przez bazę (nie sieć) — usunięte z kolejki. */
  failed: Change[];
  /** Przerwano, bo dalej brak sieci. */
  offline: boolean;
}

/** Kolejka jednego konta na tym urządzeniu. */
export class Outbox {
  items: Change[];
  private running: Promise<FlushResult> | null = null;
  /** Numer zapisu i ostatni wysłany numer per rekord — spóźniony (timeout) starszy zapis nie wraca do kolejki nad nowszym. */
  private seq = 0;
  private sentSeq = new Map<string, number>();
  /** Numer zapisu wersji, która czeka w kolejce (per rekord) — starsza wersja nie blokuje wejścia nowszej. */
  private queuedSeq = new Map<string, number>();
  /** Zapisy idą do bazy jeden po drugim (dwa zapytania w locie mogłyby dojść w odwrotnej kolejności). */
  private chain: Promise<unknown> = Promise.resolve();
  /** Zmiana z kolejki doszła do bazy (store pilnuje, żeby trwające pobranie nie zdjęło jej z ekranu). */
  onSent?: (ch: Change) => void;
  /** Zmiana odrzucona przez bazę przy wysyłce z kolejki — trafia na listę „Niewysłane” (nie znika po cichu). */
  onFailed?: (ch: Change, e: unknown) => void;

  constructor(
    private repo: { apply(changes: Change[], signal?: AbortSignal): Promise<void> },
    readonly scope: string,
    private onChange: (n: number) => void = () => undefined,
    private st: Storage | undefined = storage(),
    private isNet: (e: unknown) => boolean = isNetworkError,
    private timeoutMs: number = APPLY_TIMEOUT_MS,
  ) {
    this.items = readOutbox(scope, st);
  }

  /** Jedno zapytanie naraz; po czasie `timeoutMs` jest przerywane i kolejka idzie dalej. */
  private send(changes: Change[]): Promise<void> {
    const run = this.chain.then(() => {
      const ac = typeof AbortController === 'undefined' ? undefined : new AbortController();
      return withTimeout(this.repo.apply(changes, ac?.signal), this.timeoutMs, () => ac?.abort());
    });
    this.chain = run.catch(() => undefined);
    return run;
  }

  private set(next: Change[]) {
    this.items = next;
    writeOutbox(this.scope, next, this.st);
    this.onChange(next.length);
  }

  /** Dane z serwera + zmiany czekające w kolejce (przeładowanie nie gubi zapisów offline). */
  merge(db: Db): Db {
    return this.items.length ? applyChanges(db, this.items) : db;
  }

  /**
   * Zapis: od razu do bazy, a przy braku sieci — do kolejki. Gdy kolejka nie jest pusta, nowa zmiana idzie
   * za starszymi (żeby starsza wersja rekordu nie nadpisała nowszej). Błąd bazy (nie sieci) — wyjątek.
   */
  async submit(changes: Change[]): Promise<'sent' | 'queued'> {
    if (!this.items.length && !this.running) {
      const my = ++this.seq;
      try {
        await withTimeout(this.send(changes), this.timeoutMs);
        for (const ch of changes) this.sentSeq.set(changeKey(ch), Math.max(my, this.sentSeq.get(changeKey(ch)) ?? 0));
        // starsza wersja tego rekordu, która w międzyczasie trafiła do kolejki, nie może pójść po nowszej
        const stale = (x: Change) => changes.some((ch) => changeKey(ch) === changeKey(x)) && (this.queuedSeq.get(changeKey(x)) ?? 0) < my;
        if (this.items.some(stale)) this.set(this.items.filter((x) => !stale(x)));
        return 'sent';
      } catch (e) {
        if (!this.isNet(e)) throw e;
        // w międzyczasie poszła albo czeka nowsza wersja tego rekordu — starszej nie kolejkujemy
        const keep = changes.filter((ch) => (this.sentSeq.get(changeKey(ch)) ?? 0) < my && (this.queuedSeq.get(changeKey(ch)) ?? 0) < my);
        for (const ch of keep) this.queuedSeq.set(changeKey(ch), my);
        if (keep.length) this.set(enqueue(this.items, keep));
        return 'queued';
      }
    }
    // kolejka czeka na sieć — nowa zmiana staje za starszymi; na wysyłkę czekamy najwyżej chwilę,
    // potem wracamy (ekran nie „wisi” na słabym zasięgu), a wysyłka idzie dalej w tle
    const my = ++this.seq;
    for (const ch of changes) this.queuedSeq.set(changeKey(ch), my);
    this.set(enqueue(this.items, changes));
    const queued = this.items.filter((x) => changes.includes(x));
    const flushing = this.flush();
    const r = await Promise.race([flushing, new Promise<null>((ok) => setTimeout(() => ok(null), Math.min(this.timeoutMs, 3000)))]);
    if (r && r.failed.some((x) => queued.includes(x))) throw new Error('Zapis odrzucony przez bazę');
    return this.items.some((x) => queued.includes(x)) ? 'queued' : 'sent';
  }

  /** Wysyła kolejkę po kolei; przy braku sieci przerywa, odrzucone przez bazę usuwa. */
  flush(): Promise<FlushResult> {
    if (this.running) return this.running.then(() => this.flush());
    const run = (async () => {
      const res: FlushResult = { sent: 0, failed: [], offline: false };
      while (this.items.length) {
        const ch = this.items[0];
        try {
          await this.send([ch]);
          this.sentSeq.set(changeKey(ch), ++this.seq);
          res.sent++;
          this.onSent?.(ch);
        } catch (e) {
          if (this.isNet(e)) {
            res.offline = true;
            break;
          }
          res.failed.push(ch);
          this.onFailed?.(ch, e);
        }
        // nowsza wersja tego rekordu (zapisana w trakcie wysyłki) zostaje w kolejce
        this.set(this.items.filter((x) => x !== ch));
      }
      return res;
    })();
    this.running = run;
    return run.finally(() => {
      this.running = null;
    });
  }

  clear() {
    this.set([]);
  }
}
