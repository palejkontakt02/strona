/**
 * Drobne ustawienia podopiecznego zapisane na koncie, a nie tylko w telefonie (`client.uiPrefs`): zapisuje je sam
 * podopieczny przez saveClientEntry(…, 'uiPrefs', …) → funkcja save_client_ui (sekcja 71), także offline przez kolejkę.
 */
import type { Client } from '../domain';

export type UiPrefId = /** Id ostatniej karty „Co się zmieniło w planie”, zamkniętej przez „Jasne”. */ 'planNotice' | /** „1”: pełny zapis (RPE, tempo) mimo prostego opisu. */ 'fullWords';

export interface UiPref {
  id: UiPrefId;
  value: string;
}

export const uiPref = (c: Pick<Client, 'uiPrefs'> | null | undefined, id: UiPrefId): string | undefined => c?.uiPrefs?.find((x) => x.id === id)?.value || undefined;
