import { useStore } from '../../data/store';
import { Avatar } from '../../components/ui';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Client, Plan } from '../../domain';
import { noticeBlocks, noticeText, noticeTitle, openNotice, type NoticeRow } from '../../lib/planNotice';
import { uiPref } from '../../lib/uiPrefs';
import { useOwnApp } from '../ownApp';
import '../../styles/plan-b7.css';

function Blocks({ r }: { r: NoticeRow }) {
  const b = noticeBlocks(r);
  if (!b) return null;
  if (b.kind === 'sets')
    return (
      <span className="p7-bl" aria-hidden="true">
        {Array.from({ length: b.keep }, (_, i) => <i key={`k${i}`} />)}
        {Array.from({ length: b.added }, (_, i) => <i key={`a${i}`} className="is-new" style={{ ['--i' as string]: i }} />)}
        {Array.from({ length: b.removed }, (_, i) => <i key={`r${i}`} className="is-gone" />)}
      </span>
    );
  return (
    <span className="p7-ext" aria-hidden="true">
      <i />
      <i className={b.kind === 'more' ? 'is-new' : 'is-gone'} />
    </span>
  );
}

/** Karta „Co się zmieniło w planie” nad planem: raz, aż do „Jasne” (zapisane na koncie, więc znika też na innym telefonie). */
export function PlanNoticeCard({ client, plan }: { client: Client; plan: Plan }) {
  const { saveClientEntry } = useStore();
  const { profile } = useTrainerProfile();
  const own = useOwnApp();
  const n = openNotice(plan, uiPref(client, 'planNotice'));
  if (!n) return null;
  const units = new Set(n.rows.map((r) => r.unit)).size > 1;
  return (
    <section className="p7 p7-chg acard" aria-label="Co się zmieniło w planie">
      <h2 className="p7-disp">{noticeTitle(n.rows.length)}</h2>
      <div className="p7-df">
        {n.rows.slice(0, 8).map((r) => (
          <div key={r.key}>
            <b>{r.name}</b>
            <span>
              {noticeText(r)}
              {units && !r.day ? ` (${r.unit})` : ''}
            </span>
            <Blocks r={r} />
          </div>
        ))}
        {n.rows.length > 8 && <p className="muted small">i {n.rows.length - 8} więcej, zobaczysz je w treningach</p>}
      </div>
      {n.why && (
        <div className="p7-why-txt">
          <Avatar name={profile.name?.trim() || 'Trener'} size={34} />
          <p>{n.why}</p>
        </div>
      )}
      {own ? (
        <button type="button" className="btn btn-primary btn-block" onClick={() => void saveClientEntry(client.id, 'uiPrefs', { id: 'planNotice', value: n.id })}>
          Jasne
        </button>
      ) : (
        <p className="muted small">Karta zniknie, gdy podopieczny kliknie u siebie „Jasne”.</p>
      )}
    </section>
  );
}
