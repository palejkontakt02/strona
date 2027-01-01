import { useState } from 'react';
import { saveBackupMark, useTrainerProfile } from '../data/trainerProfile';
import type { BackupMark } from '../lib/trainerPrivate';

/*
 * Ostatnia kopia zapasowa i przypomnienie (80): zapis na koncie trenera (część prywatna profilu, tabela
 * trainer_private), więc widać je na każdym urządzeniu. Zapis w przeglądarce zostaje jako zapas bez sieci
 * i dla dat sprzed tej zmiany (przechodzą na konto przy pierwszym zapisie).
 */

const AT = 'fitowa-backup-at';
const REMIND = 'fitowa-backup-remind';
const SKIP = 'fitowa-backup-skip';
const get = (k: string) => {
  try {
    return localStorage.getItem(k) ?? undefined;
  } catch {
    return undefined;
  }
};
const keep = (m: Partial<BackupMark>) => {
  try {
    if (m.at) localStorage.setItem(AT, m.at);
    if (m.remind != null) localStorage.setItem(REMIND, m.remind ? '1' : '0');
    if (m.skip) localStorage.setItem(SKIP, m.skip);
  } catch {
    /* zostaje zapis na koncie */
  }
};
const later = (a?: string, b?: string) => ((a ?? '') > (b ?? '') ? a : b);

export function useBackup() {
  const { profile, loaded } = useTrainerProfile();
  const [, bump] = useState(0);
  const [onlyHere, setOnlyHere] = useState(false);
  const acc = profile.backup;
  const mark: BackupMark = { at: later(acc?.at, get(AT)), remind: acc?.remind ?? get(REMIND) !== '0', skip: later(acc?.skip, get(SKIP)) };
  const save = async (patch: Partial<BackupMark>): Promise<boolean> => {
    keep(patch);
    bump((n) => n + 1);
    // razem z poprawką idą starsze wartości z tej przeglądarki
    const ok = await saveBackupMark({ ...mark, ...patch });
    setOnlyHere(!ok);
    return ok;
  };
  return { ...mark, loaded, onlyHere, save };
}
