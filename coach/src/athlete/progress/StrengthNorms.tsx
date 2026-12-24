import type { Client, TrainingSession } from '../../domain';
import { todayISO } from '../../lib/dates';
import { isFemale } from '../../lib/gender';
import { LEVEL_LABEL, LIFT_LABEL, strengthProfile, thresholdMarks, type LiftScore, type StrengthLevel } from '../../lib/strengthNorms';
import { Term } from '../../components/Term';

const f1 = (v: number) => (Math.round(v * 100) / 100).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
const kg = (v: number) => `${(Math.round(v * 2) / 2).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} kg`;

function Row({ s, sex, bw }: { s: LiftScore; sex: 'f' | 'm'; bw: number | null }) {
  const reps = s.lift === 'pullup';
  const next = (s.level + 1) as StrengthLevel;
  return (
    <li className="sn-row">
      <div className="sn-top">
        <b>{LIFT_LABEL[s.lift]}</b>
        <span className="sn-level">{LEVEL_LABEL[s.level]}</span>
      </div>
      <div className="sn-bar" aria-hidden>
        {thresholdMarks(sex, s.lift).map((m, i) => (
          <i key={i} className="sn-mark" style={{ left: `${m * 100}%` }} />
        ))}
        <span className="sn-fill" style={{ width: `${Math.max(3, s.bar * 100)}%` }} />
      </div>
      <div className="sn-sub muted small">
        {reps ? `${s.value} powt. z masą ciała` : `szac. maks. ${kg(s.value)}${bw ? ` · ${f1(s.value / bw)} × masy ciała` : ''}`}
        {s.toNext != null && <> · do poziomu {LEVEL_LABEL[next]}: +{reps ? `${s.toNext} powt.` : kg(s.toNext)}</>}
      </div>
    </li>
  );
}

/** Postępy → „Twoja siła”: szacowany 1RM / masa ciała na tle orientacyjnych norm (lib/strengthNorms.ts). */
export function StrengthNormsCard({ client, sessions }: { client: Client; sessions: TrainingSession[] }) {
  const sex = isFemale(client) ? 'f' : 'm';
  const p = strengthProfile({
    sessions,
    tests: client.tests ?? [],
    measurements: [...(client.measurements ?? []), ...(client.selfMeasurements ?? [])],
    sex,
    dob: client.dob,
    today: todayISO(),
  });
  if (!p.lifts.length && !p.bw) return null;
  const missingBw = !p.bw;
  return (
    <>
      <h2 className="ath-sec">
        Twoja siła
        <Term id="1rm" label="szacowane maksimum" />
      </h2>
      <section className="acard sn-card">
        {p.lifts.length ? (
          <ul className="sn-list">
            {p.lifts.map((s) => (
              <Row key={s.lift} s={s} sex={sex} bw={p.bw} />
            ))}
          </ul>
        ) : (
          <p className="muted small">Po treningach z przysiadem, martwym ciągiem, wyciskaniem leżąc albo podciąganiem zobaczysz tu swój poziom.</p>
        )}
        {missingBw && p.lifts.length > 0 && <p className="small">Dodaj pomiar masy ciała (niżej, Ciało), żeby porównać przysiad, martwy ciąg i wyciskanie.</p>}
        <p className="muted small sn-foot">
          Orientacyjnie: porównanie z typowymi wynikami osób trenujących ({sex === 'f' ? 'kobiety' : 'mężczyźni'}
          {p.age != null ? `, z poprawką na wiek ${p.age} lat` : ''}). Szacunek z Twoich serii z ostatnich 6 miesięcy, nie test maksymalny.
        </p>
      </section>
    </>
  );
}
