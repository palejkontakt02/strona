/**
 * Mapa siły (Postępy → Mapa siły): gdzie przybywa siły, a gdzie stoi. Dla każdej partii średnia zmiana
 * szacowanego maksimum w ćwiczeniach, w których ta partia pracuje jako główna. Testy w strengthMap.test.ts.
 */
import type { ISODate, TrainingSession } from '../domain';
import { liftChange, liftDays, liftList } from './progressBase';
import { MUSCLE_LABEL, MUSCLES, musclesOf, type Muscle } from './progressMuscles';

/** 3 rośnie (od +5%), 2 lekko rośnie (od +1%), 1 stoi, 0 za mało danych. */
export type MapTier = 0 | 1 | 2 | 3;
export const MAP_TIER_NAME = ['za mało danych', 'stoi', 'lekko rośnie', 'rośnie'] as const;

export interface MuscleStrength {
  muscle: Muscle;
  label: string;
  /** null = za mało danych. */
  pct: number | null;
  tier: MapTier;
  /** Ćwiczenia, z których liczone. */
  lifts: string[];
}

export const mapTier = (pct: number | null): MapTier => (pct == null ? 0 : pct >= 0.05 ? 3 : pct >= 0.01 ? 2 : 1);

export function strengthMap(sessions: TrainingSession[], from: ISODate, to: ISODate): MuscleStrength[] {
  const upTo = sessions.filter((s) => s.date <= to);
  const acc = new Map<Muscle, { sum: number; lifts: string[] }>();
  for (const l of liftList(upTo)) {
    if (l.count < 2) continue;
    const ch = liftChange(liftDays(upTo, l.name), l.name, from, to);
    if (!ch) continue;
    for (const m of musclesOf(l.name).primary) {
      const a = acc.get(m) ?? { sum: 0, lifts: [] };
      a.sum += ch.pct;
      a.lifts.push(l.name);
      acc.set(m, a);
    }
  }
  return MUSCLES.map((m) => {
    const a = acc.get(m);
    const pct = a ? a.sum / a.lifts.length : null;
    return { muscle: m, label: MUSCLE_LABEL[m], pct, tier: mapTier(pct), lifts: a?.lifts ?? [] };
  });
}

/** Partie z danymi, od największego przyrostu. */
export const rankedMuscles = (rows: MuscleStrength[]) => rows.filter((r) => r.pct != null).sort((a, b) => b.pct! - a.pct!);

/** Jedno zdanie pod listą: co stoi („Stoi: klatka, barki.”) albo że wszystko rośnie. */
export function mapSummary(rows: MuscleStrength[]): string | null {
  const known = rows.filter((r) => r.pct != null);
  if (!known.length) return null;
  const flat = known.filter((r) => r.tier === 1).map((r) => r.label.toLocaleLowerCase('pl'));
  if (!flat.length) return 'Rośnie każda partia, którą trenujesz z ciężarem.';
  if (flat.length === known.length) return 'W tym okresie siła stoi w każdej partii. Po dłuższym czasie treningu to się zdarza.';
  return `Stoi: ${flat.join(', ')}.`;
}
