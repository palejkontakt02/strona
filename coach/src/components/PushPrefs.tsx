import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { currentSubscription, pushSupport } from '../data/push';
import { sendTestPush, usePushPrefs } from '../data/pushPrefs';
import { useStore } from '../data/store';
import { useTrainerProfile } from '../data/trainerProfile';
import { angleOf, catRows, lengthText, minText, minuteAt, moveHandle, quietLength, type PushPrefs as Prefs } from '../lib/pushPrefs';
import { Sheet } from './Sheet';
import { SheetHead } from './ChatLater';
import { Icon } from './ui';
import '../styles/rozmowa.css';

/** „Cisza nocna” (185) i „Co ma do mnie przychodzić” (186). Zasady stosuje baza przy każdej wysyłce. */
export function PushPrefs({ role }: { role: 'trainer' | 'client' }) {
  const { cloud } = useStore();
  const { prefs, save, state } = usePushPrefs(role);
  const [open, setOpen] = useState<'quiet' | 'kinds' | null>(null);
  if (pushSupport() === 'off' && cloud) return null;
  const rows = catRows(role);
  const on = rows.filter((r) => (r.id === 'visits' ? prefs.visits !== 'off' : !prefs.off.includes(r.id))).length;
  const note =
    state === 'outdated' ? 'Te ustawienia wymagają aktualizacji bazy po stronie trenera (Supabase, sekcja 72 w hardening.sql).' : state === 'offline' ? 'Nie udało się wczytać ustawień. Sprawdź internet i otwórz ten ekran jeszcze raz.' : '';
  const can = state === 'ready';
  return (
    <div className="pprefs">
      <button type="button" className="pprefs-row" disabled={!can} onClick={() => setOpen('quiet')}>
        <span>
          <b>Cisza nocna</b>
          <small>{prefs.quiet ? `${minText(prefs.from)} do ${minText(prefs.to)}` : 'wyłączona'}</small>
        </span>
        <Icon name="chevR" size={18} />
      </button>
      <button type="button" className="pprefs-row" disabled={!can} onClick={() => setOpen('kinds')}>
        <span>
          <b>Co ma do mnie przychodzić</b>
          <small>{on === rows.length ? (prefs.visits === 'cancel' ? 'wszystko, z wizyt tylko odwołania' : 'wszystko') : `${on} z ${rows.length} rodzajów`}</small>
        </span>
        <Icon name="chevR" size={18} />
      </button>
      {note && <p className="small push-why">{note}</p>}
      {open === 'quiet' && <QuietSheet role={role} prefs={prefs} save={save} cloud={cloud} onClose={() => setOpen(null)} />}
      {open === 'kinds' && <KindsSheet role={role} prefs={prefs} save={save} cloud={cloud} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Demo() {
  return <p className="small muted">Wersja próbna nie wysyła powiadomień. Ustawienie zapisuje się w tej przeglądarce, a działa po zalogowaniu w aplikacji online.</p>;
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" className={`push-switch ${on ? 'on' : ''}`} aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

/* ---------- cisza nocna ---------- */

const C = 120;
const R = 92;
const point = (m: number, r = R) => {
  const a = ((angleOf(m) - 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
};

function Dial({ prefs, save }: { prefs: Prefs; save: (p: Prefs) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<'from' | 'to' | null>(null);
  const len = quietLength(prefs);
  const [x1, y1] = point(prefs.from);
  const [x2, y2] = point(prefs.to);
  const move = (e: PointerEvent) => {
    if (!drag.current || !svg.current) return;
    const b = svg.current.getBoundingClientRect();
    const deg = (Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2) * 180) / Math.PI + 90;
    const next = moveHandle(prefs, drag.current, minuteAt(deg));
    if (next[drag.current] !== prefs[drag.current]) save(next);
  };
  const handle = (which: 'from' | 'to', x: number, y: number) => (
    <g
      role="slider"
      tabIndex={0}
      aria-label={which === 'from' ? 'Początek ciszy' : 'Koniec ciszy'}
      aria-valuemin={0}
      aria-valuemax={1425}
      aria-valuenow={prefs[which]}
      aria-valuetext={minText(prefs[which])}
      className="dial-k"
      onPointerDown={(e) => {
        drag.current = which;
        svg.current?.setPointerCapture(e.pointerId);
      }}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 15 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -15 : 0;
        if (!d) return;
        e.preventDefault();
        save(moveHandle(prefs, which, (prefs[which] + d + 1440) % 1440));
      }}
    >
      <circle cx={x} cy={y} r="22" className="hit" />
      <circle cx={x} cy={y} r="12" className="k" />
    </g>
  );
  return (
    <div className={`dial${prefs.quiet ? '' : ' off'}`}>
      <svg ref={svg} viewBox="0 0 240 240" onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
        <circle className="tr" cx={C} cy={C} r={R} />
        <path className="ar" pathLength={9} d={`M${x1} ${y1} A${R} ${R} 0 ${len > 720 ? 1 : 0} 1 ${x2} ${y2}`} />
        {[0, 6, 12, 18].map((h) => {
          const [x, y] = point(h * 60, 64);
          return (
            <text key={h} x={x} y={y + 4}>
              {h}
            </text>
          );
        })}
        {handle('from', x1, y1)}
        {handle('to', x2, y2)}
      </svg>
      <div className="dial-mid">
        <b>{lengthText(len)}</b>
        <span>
          {minText(prefs.from)} do {minText(prefs.to)}
        </span>
      </div>
    </div>
  );
}

function QuietSheet({ role, prefs, save, cloud, onClose }: { role: 'trainer' | 'client'; prefs: Prefs; save: (p: Prefs) => void; cloud: boolean; onClose: () => void }) {
  return (
    <Sheet label="Cisza nocna" onClose={onClose}>
      <SheetHead big title="Cisza nocna" onClose={onClose} />
      <div className="between pprefs-sw">
        <b>{prefs.quiet ? 'Włączona' : 'Wyłączona'}</b>
        <Switch on={prefs.quiet} label="Cisza nocna" onChange={(v) => save({ ...prefs, quiet: v })} />
      </div>
      <Dial prefs={prefs} save={(p) => save({ ...p, quiet: true })} />
      <p>Powiadomienia z tych godzin poczekają i przyjdą razem o {minText(prefs.to)}, jako jedno.</p>
      <div className="between pprefs-sw">
        <span>
          <b>Przepuść pilne</b>
          <small>ból albo odwołana wizyta</small>
        </span>
        <Switch on={prefs.urgent} label="Przepuść pilne" onChange={(v) => save({ ...prefs, urgent: v })} />
      </div>
      <p className="muted small">{role === 'trainer' ? 'Godziny w Polsce. Dotyczy wszystkich Twoich urządzeń.' : 'Godziny w Polsce. Trener może pisać o każdej porze, telefon odezwie się rano.'}</p>
      {!cloud && <Demo />}
    </Sheet>
  );
}

/* ---------- które powiadomienia ---------- */

function KindsSheet({ role, prefs, save, cloud, onClose }: { role: 'trainer' | 'client'; prefs: Prefs; save: (p: Prefs) => void; cloud: boolean; onClose: () => void }) {
  const { profile } = useTrainerProfile();
  const coach = profile.name?.trim().split(' ')[0] || 'Trener';
  const [warn, setWarn] = useState(false);
  const rows = catRows(role, coach);
  const pick = (v: Prefs['visits']) => {
    save({ ...prefs, visits: v });
    setWarn(false);
  };
  return (
    <Sheet label="Co ma do mnie przychodzić" onClose={onClose}>
      <SheetHead big title="Co ma do mnie przychodzić" onClose={onClose} />
      {warn ? (
        <div className="kinds-warn" role="alertdialog" aria-label="Wyłączyć wizyty?">
          <h4 className="rz-big">Wyłączyć wizyty?</h4>
          <p>{role === 'client' ? `Nie dowiesz się, gdy ${coach} odwoła albo przesunie trening. Możesz przyjechać na darmo.` : 'Nie dowiesz się, gdy ktoś odwoła albo przesunie trening. Możesz przyjechać na darmo.'}</p>
          <button type="button" className="btn btn-primary btn-block" autoFocus onClick={() => pick('cancel')}>
            Zostaw tylko odwołania
          </button>
          <button type="button" className="btn btn-secondary btn-block" onClick={() => pick('off')}>
            Wyłącz wszystko o wizytach
          </button>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setWarn(false)}>
            Wróć
          </button>
        </div>
      ) : (
        <>
          <ul className="kinds">
            {rows.map((r) => {
              const on = r.id === 'visits' ? prefs.visits !== 'off' : !prefs.off.includes(r.id);
              return (
                <li key={r.id} className={on ? '' : 'off'}>
                  <span>
                    <b>{r.name}</b>
                    <small>{r.id === 'visits' && prefs.visits === 'cancel' ? 'tylko odwołania i zmiany godziny' : r.example}</small>
                  </span>
                  <Switch
                    on={on}
                    label={r.name}
                    onChange={(v) => {
                      if (r.id === 'visits') return v ? pick('all') : setWarn(true);
                      const id = r.id;
                      save({ ...prefs, off: v ? prefs.off.filter((x) => x !== id) : [...prefs.off, id] });
                    }}
                  />
                </li>
              );
            })}
          </ul>
          {prefs.visits === 'cancel' && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => pick('all')}>
              Przywróć wszystkie o wizytach
            </button>
          )}
          {role === 'trainer' && <p className="muted small">Pilnych wiadomości i bólu od 5/10 nie da się tu wyłączyć. W nocy decyduje „Przepuść pilne”.</p>}
          <TestPush cloud={cloud} />
        </>
      )}
    </Sheet>
  );
}

function TestPush({ cloud }: { cloud: boolean }) {
  const [sub, setSub] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (cloud && pushSupport() === 'ok') void currentSubscription().then((s) => setSub(!!s && Notification.permission === 'granted'));
  }, [cloud]);
  if (!cloud) return <Demo />;
  if (!sub) return <p className="small muted">Na tym urządzeniu powiadomienia są wyłączone. Włącz je w ustawieniach, wtedy wyślesz próbne.</p>;
  const run = async () => {
    setBusy(true);
    setMsg('');
    try {
      const s = await sendTestPush();
      setSent(true);
      const n = s == null ? 0 : Math.max(1, Math.round(s));
      setMsg(s == null ? 'Wysłane, ale nie doszło w 20 sekund. Sprawdź, czy telefon nie ma trybu „Nie przeszkadzać” albo oszczędzania baterii.' : `doszło po ${n} ${n === 1 ? 'sekundzie' : 'sekundach'}`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="test-push">
      <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void run()}>
        {busy ? 'Czekam, aż dojdzie…' : sent ? 'Wyślij próbne jeszcze raz' : 'Wyślij próbne'}
      </button>
      <p className="muted small" aria-live="polite">
        {msg}
      </p>
    </div>
  );
}
