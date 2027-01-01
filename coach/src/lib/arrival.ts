import type { Appointment, Location, LocationArrival, TrainingSession } from '../domain';

/* „Jak dojechać i którędy wejść”: trzy krótkie wskazówki przy miejscu. Podopieczny czyta je z tej samej listy miejsc co nazwę i adres. */

export const ARRIVAL_MAX = 160;
export const ARRIVAL_FIELDS = [
  { key: 'park', label: 'Gdzie zaparkować', ph: 'np. Zaparkuj za budynkiem, wjazd od ul. Lipowej' },
  { key: 'door', label: 'Które wejście', ph: 'np. Szare drzwi od podwórka, obok apteki' },
  { key: 'next', label: 'Co dalej', ph: 'np. Pierwsze piętro, szatnia po lewej, czekam obok' },
] as const;
export type ArrivalKey = (typeof ARRIVAL_FIELDS)[number]['key'];

/** Porządkuje wskazówki (puste znikają, długość ograniczona). Nic nie wpisano = undefined. */
export function cleanArrival(raw: unknown): LocationArrival | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: LocationArrival = {};
  for (const { key } of ARRIVAL_FIELDS) {
    const v = (raw as Record<string, unknown>)[key];
    const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, ARRIVAL_MAX) : '';
    if (t) out[key] = t;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Kroki drogi: do pierwszego przecinka główna myśl, reszta mniejszym drukiem. */
export function arrivalSteps(l: Pick<Location, 'arrival'> | undefined): { key: ArrivalKey; main: string; sub: string }[] {
  const a = cleanArrival(l?.arrival);
  if (!a) return [];
  return ARRIVAL_FIELDS.filter(({ key }) => a[key]).map(({ key }) => {
    const t = a[key]!;
    const i = t.indexOf(',');
    return { key, main: (i > 0 ? t.slice(0, i) : t).trim(), sub: i > 0 ? t.slice(i + 1).trim() : '' };
  });
}

/** Nawigacja do adresu w mapach telefonu; bez adresu = null. */
export function mapsUrl(l: Pick<Location, 'address'> | undefined): string | null {
  const q = l?.address?.trim();
  return q ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}` : null;
}

/** Czy jest co pokazać podopiecznemu. */
export const hasArrival = (l: Location | undefined): l is Location => !!l && (arrivalSteps(l).length > 0 || !!l.address?.trim());

/** Pierwszy raz w tym miejscu: nie było tu jeszcze odbytej wizyty ani zapisanego treningu. */
export function firstTimeAt(locationId: string | undefined, clientId: string, appts: Appointment[], sessions: TrainingSession[]): boolean {
  if (!locationId) return false;
  return !appts.some((a) => a.clientId === clientId && a.locationId === locationId && a.status === 'done') && !sessions.some((s) => s.clientId === clientId && s.locationId === locationId);
}
