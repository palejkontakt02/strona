/**
 * „Zobacz jako {imię}”: podgląd aplikacji podopiecznego ma niczego nie zapisywać, także w pamięci
 * przeglądarki trenera. Aplikacja podopiecznego zapisuje na urządzeniu drobne znaczniki (ostatnio czytana
 * rozmowa, szkic ankiety, zakładka, seria tygodni). W podglądzie te zapisy są pomijane, a wszystko inne
 * (dane trenera, logowanie, kolejka zmian) zapisuje się normalnie.
 */

/** Klucze urządzenia podopiecznego bez id osoby w nazwie. */
const ATHLETE_PREFIXES = ['fitowa-visits-open', 'fitowa-ath-plan-open-'];

/** Czy zapis pod tym kluczem należy do aplikacji podopiecznego oglądanej w podglądzie. */
export function isAthleteDeviceKey(key: string, clientId: string): boolean {
  if (!key.startsWith('fitowa-')) return false;
  return (!!clientId && key.includes(clientId)) || ATHLETE_PREFIXES.some((p) => key.startsWith(p));
}

/** Trwa podgląd „Zobacz jako”: pliki podopiecznego (zdjęcia, nagrania, badania) nie są wysyłane ani kasowane. */
export const isPreviewing = (): boolean => activeId != null;
/** Wysyłka pliku w podglądzie: przerwana, zanim cokolwiek trafi do magazynu. */
export function stopInPreview(): void {
  if (isPreviewing()) throw new Error('PREVIEW');
}

type StorageLike = { setItem(key: string, value: string): void; removeItem(key: string): void };

let patched: StorageLike | null = null;
let activeId: string | null = null;

/**
 * Włącza (id osoby) albo wyłącza (null) pomijanie zapisów podopiecznego na czas podglądu. Można wołać
 * wielokrotnie: liczy się ostatnie wywołanie. `proto` = Storage.prototype (obejmuje localStorage
 * i sessionStorage); parametr ułatwia testy.
 */
export function setPreviewClient(clientId: string | null, proto: StorageLike | undefined = typeof Storage !== 'undefined' ? Storage.prototype : undefined): void {
  activeId = clientId;
  if (!proto || !clientId || patched === proto) return;
  patched = proto;
  const set = proto.setItem;
  const remove = proto.removeItem;
  proto.setItem = function (this: StorageLike, key: string, value: string) {
    if (activeId && isAthleteDeviceKey(String(key), activeId)) return;
    return set.call(this, key, value);
  };
  proto.removeItem = function (this: StorageLike, key: string) {
    if (activeId && isAthleteDeviceKey(String(key), activeId)) return;
    return remove.call(this, key);
  };
}
