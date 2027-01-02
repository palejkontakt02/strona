import { OwnFilmButton } from '../components/OwnFilm';
import { SendMarkButton } from '../components/SendMark';
import { isUploadedFilm } from '../lib/offlineFilms';
import { applyIllness, illnessText, restoreIllness, runStep } from '../lib/illnessReturn';
import { healthWithLimits } from '../lib/healthLimits';
import { safeUrl } from '../format';
import { SetCommentCard } from './SetCommentCard';
import { useTrainerProfile } from '../data/trainerProfile';
import { MenuButton } from '../components/MenuButton';
import { todayISO } from '../lib/dates';
import { currentPlan, nextWorkout } from '../lib/plan';
import { runTotals } from '../lib/running';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Sheet } from '../components/Sheet';
import { useDialog } from '../components/useDialog';
import { Icon, IconBtn } from '../components/ui';
import { SetVideoButton } from '../components/SetVideo';
import { ChargeSelect, LocationSelect } from '../components/location';
import type { Billing, Client, PainSpot, PlanExercise, RunProfile, SetGroup, TrainingSession } from '../domain';
import { PlateCalc } from '../components/PlateCalc';
import { WarmupSheet } from '../components/WarmupSheet';
import { WarmupBlockCard } from './WarmupBlockCard';
import { warmSummary } from '../lib/warmupLibrary';
import { warmupTarget } from '../lib/warmup';
import { PainMap } from '../components/PainMap';
import { cleanPainMap, painSummary } from '../lib/painMap';
import { RunBuilder, RunTargetList } from '../components/RunBuilder';
import { chargeProblem, isSolo, plansOf, savePlan, savedSameDay, saveSession, sessionsOf, dupText } from '../data/ops';
import { useStore } from '../data/store';
import { doneOn, dueOn } from '../lib/habits';
import { fmtDay, fmtRest, fnum, plural, uid } from '../format';
import { defaultCharge, packageHint, packageStatus } from '../lib/billing';
import { fmtSec as fmtHold, num, numIn, repsN, secOf, sidesOf, sumReps } from '../lib/parse';
import { barbellByName, checkRecord, loadStep, recentE1, sessionRecords, stepLoad } from '../lib/strength';
import { rpeLevel } from '../lib/dataColors';
import { emptyRunExercise, fmtDur, paceText, parseDur, parseKm, recoverySec, targetText } from '../lib/running';
import {
  adHocCardio,
  adHocExercise,
  timedByName,
  loadPerOf,
  appendExercise,
  applyRunLayout,
  blockRest,
  buildRunExercise,
  completeSet,
  moveExercise,
  nextBlockSet,
  removeExercise,
  renameExercise,
  runBlocks,
  runToExercises,
  toggleLink,
  type Run,
  type RunExercise,
  type RunSet,
} from '../lib/run';
import { LoadPerToggle } from '../components/LoadPerToggle';
import { RefComment } from '../components/RefComment';
import { compareWorkouts, fillFromLast, fmtLast, isNoLoad, lastExerciseLog, previousWorkout, resultDelta, srpeFromSets, workIndex, workoutStats } from '../lib/lastResult';
import type { SetLog } from '../domain';
import { canSpeak, primeRestAudio, setAudioMode, restAudioPlaying, restFlashOn, restSoundOn, doneHaptic, setRestFlash, setRestSound, setVoice, speak, startRestAudio, stopRestAudio, useMixedAudio, useWakeLock, voiceOn, keepAwakeOn, restBuzzOn, restCountOn, setKeepAwake, setRestBuzz, setRestCount } from './playerDevice';
import { applyComeback, comebackFor, comebackText, restoreFull, type Comeback, type ComebackOrig } from '../lib/comeback';
import { flashText, nextSetInfo, speechText } from '../lib/announce';
import { exNoteEntry, exNoteFor } from '../lib/exNotes';
import { WorkoutDone, type DoneInfo } from './WorkoutDone';
import { TrainerDone, type CoachDone } from './TrainerDone';
import { commaNum, showRunHelp, soloByDefault } from '../lib/playerView';
import { Term } from '../components/Term';
import { useSimpleWords } from './plan7/SimpleSet';
import { CycleHint } from './Cycle';
import { fmtVel } from '../lib/barSpeed';
import '../styles/kamera.css';
import { NextUpBar, PinnedBar, PinnedChips, QuickAdd, SetNoteSheet, SwapSheet } from './LiveTools';
import { ModeTimer } from './ModeTimer';
import { useLiveCmd } from './liveCmd';
import { restCountKey, restEndKey, signalGate } from '../lib/restSignal';
import { insertExercise, insertIndex, pinnedOver, quickExercise, swapInPlan } from '../lib/liveCoach';
import { PlayerFocus, RunProgressBar, WholeWorkoutSheet } from './PlayerFocus';
import { ExHelpSheet } from './ExHelpSheet';
import { AskTrainerSheet } from './AskTrainerSheet';
import { ExCantSheet } from './ExCantSheet';
import { BigHold } from './BigHold';
import { recordStory, type RecordStory } from '../lib/recordStory';
import { finishLeft } from '../lib/finishAsk';
import { FinishHold } from './ruch/FinishHold';
import { RecordStamp } from './ruch/RecordStamp';
import { FinishDetail } from './FinishDetail';
import { betterThanLast, cleanFeel, feelText, setTargetText, type WorkoutFeel } from '../lib/playerFocus';
import { nextDate } from '../lib/plan';
import { ShortTimeSheet } from './ShortTimeSheet';
import { BulkSaveSheet } from './BulkSaveSheet';
import { UnwellScreen } from './UnwellScreen';
import { cutMark, restoreCut } from '../lib/shortTime';
import { bulkSets, undoBulk } from '../lib/bulkSave';

/** Kamera przy ćwiczeniu (licznik powtórzeń, prędkość sztangi) — osobna paczka, ładowana po „Licz kamerą”. */
const CameraCoach = lazy(() => import('./CameraCoach').then((m) => ({ default: m.CameraCoach })));

/** Jeden sygnał na koniec tej samej przerwy, także gdy liczy ją kilka odtwarzaczy naraz (trening pary). */
const restGate = signalGate();
let audio: AudioContext | null = null;
function beep(freq: number, dur: number) {
  try {
    setAudioMode('mix'); // sygnał miesza się z muzyką z innych aplikacji, nie zatrzymuje jej
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = freq;
    o.connect(g);
    g.connect(audio.destination);
    g.gain.setValueAtTime(0.15, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.start();
    o.stop(audio.currentTime + dur);
  } catch {
    // brak dźwięku w tej przeglądarce
  }
}
function vibrate(p: number | number[]) {
  try {
    navigator.vibrate?.(p);
  } catch {
    // brak wibracji
  }
}

const fmtSec = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

interface Props {
  client: Client;
  run: Run;
  setRun: (r: Run) => void;
  onHome: () => void;
  onSaved: () => void;
  /** `trainer` — trener prowadzi trening 1:1 (rozliczenie przy zapisie, wizyta → odbyta). */
  mode?: 'athlete' | 'trainer';
  homeLabel?: string;
  /** Trening na żywo: wyjście do panelu z górnego paska (trening zostaje „w toku”); „Zmień trening” przechodzi wtedy do „Więcej”. */
  onBack?: () => void;
  /** Anulowanie rozpoczętego treningu (nic się nie zapisuje). */
  onCancel?: () => void;
  appointmentId?: string;
  /** Trening w parze: przerwa tej osoby (zakładka partnera i widok pary pokazują odliczanie). */
  onRest?: (rest: { end: number; total: number } | null) => void;
  /** Wejście z karty przerwanego treningu przez „Zapisz zrobione”: od razu otwiera podsumowanie. */
  startFinish?: boolean;
}

interface Finish {
  srpe: string;
  pain: string;
  duration: string;
  notes: string;
  charge: Billing;
  amount: string;
  paidNow: boolean;
  locationId: string;
  /** Samodzielnie czy z trenerem — wybór przy zapisie, do zmiany później w historii. */
  solo: boolean;
  /** Gdzie boli (przy bólu > 0). */
  painMap: PainSpot[];
  /** Szczegóły oceny treningu: co najtrudniejsze, energia, dopiski. */
  feel?: WorkoutFeel;
}

/** Ćwiczenie na stronę: czas zmiany strony między lewą a prawą (s). */
const SWITCH_SEC = 5;

/** Ból zgłoszony w trakcie treningu (`stop` — trening przerwany). */
interface PainStop {
  level: number;
  spots: PainSpot[];
  exName: string;
  exIndex: number;
  stop: boolean;
}

interface Hold {
  end: number;
  total: number;
  what?: string;
  /** Na stronę: lewa → zmiana → prawa (druga strona odlicza się sama). `pre`: 3 sekundy na ustawienie się (duży stoper). */
  side?: 'L' | 'switch' | 'P' | 'pre';
  second?: number;
  /** Duży stoper na cały ekran (podopieczny): po odliczaniu startu rusza seria `after`. */
  big?: boolean;
  after?: { total: number; side?: 'L'; second?: number };
  /** Seria, której dotyczy stoper („Koniec teraz” wpisuje faktyczny czas). */
  at?: { k: number; i: number };
  /** Wynik tej serii poprzednim razem. */
  last?: string;
}

/** Mapa bólu do zapisu: tylko przy bólu > 0 i z zaznaczonymi miejscami. */
function painOf(f: Finish): PainSpot[] | undefined {
  const m = Number(f.pain) > 0 ? cleanPainMap(f.painMap) : [];
  return m.length ? m : undefined;
}

/** Płynne przewijanie, chyba że użytkownik wyłączył animacje. */
const smoothScroll = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/** Czas od startu; po kilku godzinach (trening wznowiony następnego dnia) zostawia pole puste do wpisania. */
/** Skala Borga CR-10 (sRPE, Foster) — słowo przy każdej liczbie. */
const SRPE_WORDS = ['odpoczynek', 'bardzo, bardzo lekko', 'bardzo lekko', 'lekko', 'umiarkowanie', 'trochę ciężko', 'ciężko', 'ciężko+', 'bardzo ciężko', 'bardzo, bardzo ciężko', 'maksimum'];

function elapsedMinutes(startedAt: number): string {
  const m = Math.round((Date.now() - startedAt) / 60000);
  // kilka minut = trening uzupełniany po fakcie — puste pole zamiast zaniżonego czasu (i obciążenia)
  return m >= 10 && m <= 240 ? String(m) : '';
}

export function Player({ client, run, setRun, onHome, onSaved, onCancel, mode = 'athlete', homeLabel = 'Wróć', appointmentId, onRest, onBack, startFinish }: Props) {
  const { db, apply, toast, ask, sendClientNote, sendClientMessage, saveHabitDay, saveClientEntry } = useStore();
  const simple = useSimpleWords(client);
  // przerwa przeżywa odświeżenie / zamknięcie aplikacji (tylko ten sam trening i tylko, gdy jeszcze trwa)
  const restKey = `fitowa-rest:${client.id}`;
  const [rest, setRest] = useState<{ end: number; total: number; note?: string } | null>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(restKey) || 'null') as { tag?: number; r?: { end: number; total: number; note?: string } } | null;
      return v?.tag === run.startedAt && v.r && v.r.end > Date.now() ? v.r : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (rest) localStorage.setItem(restKey, JSON.stringify({ tag: run.startedAt, r: rest }));
      else localStorage.removeItem(restKey);
    } catch {
      /* bez zapamiętania */
    }
  }, [rest, restKey, run.startedAt]);
  useEffect(() => {
    onRest?.(rest ? { end: rest.end, total: rest.total } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rest?.end, rest?.total, onRest]);
  // trener: szybka notatka do serii, zamiana ćwiczenia w locie i stoper trybów
  const [rowNote, setRowNote] = useState<{ k: number; i: number; num: string } | null>(null);
  const [swapFor, setSwapFor] = useState<number | null>(null);
  const [timerOpen, setTimerOpen] = useState(false);
  // trener: „Mało czasu” (152) i „Wszystko zgodnie z planem” (159)
  const [shortOpen, setShortOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  // polecenia z widoku pary (zaliczenie serii, wynik, przerwa) trafiają do tych samych funkcji co dotknięcia tutaj
  const cmdRef = useRef<(c: import('./liveCmd').LiveCmd) => void>(() => {});
  useLiveCmd(mode === 'trainer', client.id, (c) => cmdRef.current(c));
  const [hold, setHold] = useState<Hold | null>(null);
  const [plates, setPlates] = useState<{ kg: number; title: string } | null>(null);
  // kamera przy ćwiczeniu: które ćwiczenie i do której serii trafią powtórzenia
  const [camFor, setCamFor] = useState<{ k: number; i: number } | null>(null);
  // kalkulator rozgrzewki: arkusz z seriami do pierwszej serii roboczej (tylko widok, bez zapisu)
  const [warmOpen, setWarmOpen] = useState<{ kg: number; title: string } | null>(null);
  // obwód / superseria: dokładnie ta seria jest następna (A1 → A2 → przerwa → A1)
  const [nextSet, setNextSet] = useState<{ k: number; i: number } | null>(null);
  /** Historia bez poprawianego treningu (do rekordów). */
  const history = () => sessionsOf(db, client.id).filter((x) => x.id !== run.editSessionId);
  const [tempoOpen, setTempoOpen] = useState(false);
  // podsumowanie (wysiłek, ból, notatka) przeżywa odświeżenie strony / zamknięcie aplikacji — szkic na tym urządzeniu
  const finishKey = `fitowa-finish:${client.id}`;
  const finishTag = `${run.startedAt}|${run.editSessionId ?? ''}|${mode}`;
  // id nowego treningu ustalone przy otwarciu podsumowania (i zapisane w szkicu) — ponowiony zapis nadpisuje ten sam trening, nie dubluje
  const newIdRef = useRef<string | null>(null);
  const [finish, setFinish] = useState<Finish | null>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(finishKey) || 'null') as { tag?: string; f?: Finish; sid?: string } | null;
      if (v?.tag !== finishTag || !v.f) return null;
      newIdRef.current = v.sid ?? null;
      return v.f;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (finish) localStorage.setItem(finishKey, JSON.stringify({ tag: finishTag, f: finish, sid: newIdRef.current ?? undefined }));
      else localStorage.removeItem(finishKey);
    } catch {
      // bez szkicu
    }
  }, [finish, finishKey, finishTag]);
  // zgłoszony w trakcie ból i id zarezerwowane dla tego treningu (wiadomość do trenera już na nie wskazuje) też przeżywają odświeżenie
  const painKey = `fitowa-painstop:${client.id}`;
  const painTag = `${run.startedAt}|${mode}`;
  const painDraft = useRef<{ ps?: PainStop; sid?: string } | null | undefined>(undefined);
  if (painDraft.current === undefined) {
    try {
      const v = JSON.parse(localStorage.getItem(painKey) || 'null') as { tag?: string; ps?: PainStop; sid?: string } | null;
      painDraft.current = v?.tag === painTag ? v : null;
    } catch {
      painDraft.current = null;
    }
  }
  // id treningu zarezerwowane przy „Przerwij, bo boli” / pytaniu do trenera — wiadomość wskazuje na ten zapis
  const painSidRef = useRef<string | null>(painDraft.current?.sid ?? null);
  const keepPain = () => {
    try {
      if (!run.editSessionId && (painStop || painSidRef.current)) localStorage.setItem(painKey, JSON.stringify({ tag: painTag, ps: painStop ?? undefined, sid: painSidRef.current ?? undefined }));
    } catch {
      // bez zapamiętania
    }
  };
  /** Koniec treningu: szkice na tym urządzeniu nie są już potrzebne (komponent zaraz znika, efekty nie zdążą). */
  const dropDrafts = () => {
    try {
      localStorage.removeItem(finishKey);
      localStorage.removeItem(restKey);
      localStorage.removeItem(painKey);
    } catch {
      /* ignoruj */
    }
  };
  const [adding, setAdding] = useState(run.ex.length === 0);
  const [layoutOpen, setLayoutOpen] = useState(false);
  // ćwiczenia z rozwiniętym wyborem typu (cardio / na czas / na stronę)
  const [optsOpen, setOptsOpen] = useState<Set<number>>(new Set());
  // „Jak wykonać”: wskazówki trenera z biblioteki rozwinięte pod ćwiczeniem
  const [cuesOpen, setCuesOpen] = useState<Set<number>>(new Set());
  const libOf = (name: string) => db.library.find((l) => l.name.trim().toLowerCase() === name.trim().toLowerCase());
  /** Zamiennik na ten trening (sprzęt zajęty): nowa nazwa, serie bez podpowiedzi z poprzedniego ćwiczenia. */
  const swapEx = (k: number, alt: string) =>
    update((r) => {
      const x = r.ex[k];
      const from = x.name;
      x.name = alt;
      x.video = libOf(alt)?.video;
      x.notes = [`Zamiennik za „${from}”`, x.notes].filter(Boolean).join('. ');
      x.sets = x.sets.map((st) => (st.done ? st : { ...st, load: '', sug: '', edited: false, entered: false }));
    });
  // rozwinięta linia meta ćwiczenia (długa wskazówka z planu)
  const [metaOpen, setMetaOpen] = useState<Set<number>>(new Set());
  const trainer = mode === 'trainer';
  const blocks = runBlocks(run);
  const bi = Math.max(0, blocks.findIndex((b) => b.includes(run.idx)));
  const block = blocks[bi] ?? [];
  const last = bi >= blocks.length - 1;
  const tempoEx = block.map((k) => run.ex[k]).find((x) => x.tempo);
  // superseria / obwód: następna seria w kolejności rund (do zaznaczenia bieżącej serii)
  const blockCur = block.length > 1 ? nextBlockSet(run, block) : null;
  const [hintNext, setHintNext] = useState<number | null>(null);
  // ekran „Trening zakończony” (podopieczny, nowy trening) — po zapisie, przed powrotem do Dziś
  const [doneInfo, setDoneInfo] = useState<DoneInfo | null>(null);
  // trener (trening na żywo): podsumowanie plan a wykonanie po zapisie
  const [coachDone, setCoachDone] = useState<CoachDone | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  /** 235: pytanie o zakończenie przed czasem (przytrzymaj). */
  const [finishAsk, setFinishAsk] = useState(false);
  // trener: notatka do ćwiczenia zapisywana z treningiem (indeks ćwiczenia)
  const [coachNoteFor, setCoachNoteFor] = useState<number | null>(null);
  // wysiłek podpowiedziany z RPE serii (żeby opisać, skąd domyślna wartość)
  const [srpeHint, setSrpeHint] = useState<string | null>(null);
  /** Brakujące pole przy zapisie (obrys i przewinięcie do niego). */
  const [missing, setMissing] = useState<'srpe' | 'where' | null>(null);
  /** Telefon: panel urazów / bólu / ostatnich wyników otwarty. */
  const [ctxOpen, setCtxOpen] = useState(false);
  const [sound, setSound] = useState(restSoundOn);
  // ćwiczenia bez ciężaru, przy których ktoś jednak chce wpisać kg
  const [kgOn, setKgOn] = useState<Set<number>>(new Set());
  // koniec przerwy: pełnoekranowy napis (domyślnie wł.) i zapowiedź głosowa (domyślnie wył.)
  const [flashOn, setFlashOn] = useState(restFlashOn);
  const [voice, setVoiceOn] = useState(voiceOn);
  const [flash, setFlash] = useState<string | null>(null);
  /** Duży baner po pobiciu rekordu (znika sam po chwili albo po dotknięciu). */
  const [prBanner, setPrBanner] = useState<{ name: string; main: string; sub: string; story?: RecordStory } | null>(null);
  useEffect(() => {
    // podopieczny: pełny ekran rekordu (227) czeka na „Dalej” albo na koniec przerwy
    if (!prBanner || prBanner.story) return;
    const t = window.setTimeout(() => setPrBanner(null), 3200);
    return () => window.clearTimeout(t);
  }, [prBanner]);
  // „Przerwij, bo boli”: arkusz (indeks ćwiczenia), zgłoszony ból (do podsumowania i zapisu)
  const [painFor, setPainFor] = useState<number | null>(null);
  // po zgłoszeniu bólu bez przerywania: krótka informacja, co dalej
  const [painAck, setPainAck] = useState<{ level: number; skipped: boolean } | null>(null);
  const [painStop, setPainStop] = useState<PainStop | null>(() => painDraft.current?.ps ?? null);
  useEffect(() => keepPain(), [painStop]); // eslint-disable-line react-hooks/exhaustive-deps
  // notatka podopiecznego do ćwiczenia (indeks ćwiczenia w edycji)
  const [noteFor, setNoteFor] = useState<number | null>(null);
  // widok „jedno ćwiczenie na ekranie” (podopieczny); „table” = tabela wszystkich serii
  const [view, setViewState] = useState<'focus' | 'table'>(() => {
    try {
      return localStorage.getItem('fitowa-player-view') === 'table' ? 'table' : 'focus';
    } catch {
      return 'focus';
    }
  });
  const setView = (v: 'focus' | 'table') => {
    setViewState(v);
    try {
      localStorage.setItem('fitowa-player-view', v);
    } catch {
      // bez zapamiętania
    }
    window.scrollTo(0, 0);
  };
  const [allOpen, setAllOpen] = useState(false);
  const [helpFor, setHelpFor] = useState<number | null>(null);
  const [askFor, setAskFor] = useState<{ k: number; i: number } | null>(null);
  const [cantFor, setCantFor] = useState<number | null>(null);
  // ustawienia „Podczas treningu” (zapamiętane na telefonie)
  const [awake, setAwake] = useState(keepAwakeOn);
  const [buzz, setBuzz] = useState(restBuzzOn);
  const [count3, setCount3] = useState(restCountOn);
  // kiedy ostatnio coś zmieniono w treningu: karta wznowienia mówi „przerwany 42 min temu”
  useEffect(() => {
    if (run.editSessionId || mode !== 'athlete') return;
    try {
      localStorage.setItem(`fitowa-run-touch:${client.id}`, String(Date.now()));
    } catch {
      // bez zapamiętania
    }
  }, [run, client.id, mode]);

  // powrót po przerwie: pierwszy trening po ≥ N dniach — podpowiedzi ciężaru niższe o X% (raz na trening, zapamiętane)
  const cbKey = `fitowa-comeback-${client.id}-${run.startedAt}`;
  // klucze z wcześniejszych treningów tego podopiecznego są już niepotrzebne
  useEffect(() => {
    try {
      const pre = `fitowa-comeback-${client.id}-`;
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(pre) && k !== cbKey) localStorage.removeItem(k);
      }
    } catch {
      /* ignoruj */
    }
  }, [client.id, cbKey]);
  const [cb, setCb] = useState<{ c: Comeback; orig: ComebackOrig; full?: boolean; ill?: undefined } | { ill: 1 | 2; ex: Run['ex']; full?: boolean } | null>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(cbKey) || 'null');
      return v?.c || v?.ill ? v : null;
    } catch {
      return null;
    }
  });
  const storeCb = (v: typeof cb) => {
    setCb(v);
    try {
      localStorage.setItem(cbKey, JSON.stringify(v ?? { none: true }));
    } catch {
      // bez zapamiętania — po odświeżeniu komunikat zniknie, ciężary zostają
    }
  };
  useEffect(() => {
    if (run.editSessionId || run.ex.some((e) => e.sets.some((x) => x.done))) return;
    try {
      if (localStorage.getItem(cbKey)) return; // już sprawdzone dla tego treningu
    } catch {
      // brak localStorage — sprawdzamy w pamięci
    }
    if (cb) return;
    // po chorobie (200): krok powrotu zamiast zwykłej obniżki po przerwie
    const step = mode === 'athlete' && run.date === todayISO() ? runStep(client, sessionsOf(db, client.id), run.date) : null;
    if (step) {
      const next = applyIllness(run, step);
      setRun(next);
      storeCb({ ill: step, ex: run.ex });
      return;
    }
    const c = comebackFor(sessionsOf(db, client.id), run.date, client.comeback, client.absences);
    if (!c) {
      storeCb(null);
      return;
    }
    const r = applyComeback(run, c.pct);
    if (!Object.keys(r.orig).length) return storeCb(null);
    setRun(r.run);
    storeCb({ c, orig: r.orig });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Po końcu przerwy (przy otwartej aplikacji): duży napis z następną serią i zapowiedź głosowa. */
  const announceNext = () => {
    // przerwa się skończyła: ekran rekordu nie zasłania następnej serii
    setPrBanner(null);
    const x = nextSetInfo(run, nextSet);
    if (!x) return;
    if (flashOn && document.visibilityState === 'visible') setFlash(flashText(x));
    speak(speechText(x));
  };

  // ekran nie gaśnie w trakcie treningu (zwolnienie po zakończeniu / wyjściu)
  useWakeLock(!doneInfo && awake);
  useMixedAudio();
  // przerwa: plik „cisza + sygnał” gra przy zablokowanym ekranie; pominięcie / zmiana — nowy plik albo stop
  useEffect(() => {
    if (rest && sound && !doneInfo) startRestAudio(
        rest.end,
        { title: rest.note ? `Przerwa (${rest.note})` : 'Przerwa', subtitle: run.name },
        // ekran blokady: „następny” pomija przerwę, „poprzedni” dodaje 15 s (to samo co przyciski w aplikacji)
        { skip: () => setRest(null), plus: () => setRest((r) => (r ? { ...r, end: r.end + 15000, total: r.total + 15 } : r)) },
      );
    else stopRestAudio(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rest?.end, sound, doneInfo]);
  useEffect(() => () => stopRestAudio(), []);

  /** Ostatnie wykonanie ćwiczenia (serie robocze) — „ostatnio 60×8” i strzałki przy wyniku. */
  const lastCache = useRef<{ key: string; map: Map<string, SetLog[]> }>({ key: '', map: new Map() });
  const lastOf = useCallback(
    (name: string): SetLog[] => {
      const key = `${db.sessions.length}|${run.date}|${run.editSessionId ?? ''}`;
      if (lastCache.current.key !== key) lastCache.current = { key, map: new Map() };
      const m = lastCache.current.map;
      if (!m.has(name)) m.set(name, lastExerciseLog(sessionsOf(db, client.id), name, { before: run.date, excludeId: run.editSessionId }));
      return m.get(name)!;
    },
    [db, client.id, run.date, run.editSessionId],
  );
  /** Pierwsze ćwiczenie ze sztangą ≥ 40 kg, przed pierwszą serią roboczą: link „Rozgrzewka”. */
  const warm = warmupTarget(run.ex);
  /** Bez kolumny kg i bez kamery w każdym wierszu (masa ciała, skoki, deska…). */
  const noLoad = (k: number) => {
    const e = run.ex[k];
    if (!e || kgOn.has(k)) return false;
    return isNoLoad(e, { cat: db.library.find((l) => l.name.toLowerCase() === e.name.toLowerCase())?.cat, last: lastOf(e.name) });
  };

  /** Dawne nazwy ćwiczenia z biblioteki (notatki podopiecznego zapisane przed zmianą nazwy). */
  const akaOf = (name: string) => db.library.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase())?.aka ?? [];
  const update = (fn: (r: Run) => void) => {
    const next = structuredClone(run);
    fn(next);
    setRun(next);
    return next;
  };
  const setSet = (k: number, i: number, patch: Partial<RunSet>) => update((r) => void Object.assign(r.ex[k].sets[i], patch));
  const go = (b: number) => {
    setHintNext(null);
    setNextSet(null);
    const next = update((r) => void (r.idx = blocks[b][0]));
    window.scrollTo(0, 0);
    // przejście do ćwiczenia: zapowiedź głosowa pierwszej niezaliczonej serii (gdy włączona)
    if (voice) {
      const x = nextSetInfo(next);
      if (x && blocks[b].includes(x.k)) speak(speechText(x));
    }
  };

  const lastTick = useRef<{ at: number; key: string }>({ at: 0, key: '' });
  const onDone = async (k: number, i: number) => {
    const ex = run.ex[k];
    const s = ex.sets[i];
    const wasDone = s.done;
    // drugie dotknięcie tuż po pierwszym (układ się przesunął) nie zalicza kolejnej serii
    const key = `${k}-${i}`;
    if (Date.now() - lastTick.current.at < 600 && lastTick.current.key !== key) return;
    lastTick.current = { at: Date.now(), key };
    if (wasDone) {
      // cofnięcie serii zatrzymuje też odliczanie przerwy
      update((r) => void (r.ex[k].sets = completeSet(r.ex[k], i).sets.map((x, j) => (j === i ? { ...x, pr: undefined, bulk: undefined } : x))));
      setRest(null);
      setHintNext(null);
      setNextSet(null);
      return;
    }
    if (s.rpe.trim() && numIn(s.rpe, 1, 10) == null) return toast('RPE: od 1 do 10 (jak ciężka była seria).');
    if (ex.cardio) {
      if (!s.reps.trim() && !(s.dist ?? '').trim()) return toast('Wpisz czas (min albo m:ss) albo dystans (km).');
      const d = parseDur(s.reps);
      if (s.reps.trim() && (d == null || d < 0.05 || d > 1440)) return toast('Czas: minuty (np. 20) albo minuty:sekundy (np. 3:05).');
      if ((s.dist ?? '').trim() && (parseKm(s.dist) ?? 0) > 300) return toast('Dystans: km (np. 3,5) albo metry (np. 400 m).');
      if ((s.dist ?? '').trim() && parseKm(s.dist) == null) return toast('Dystans: km (np. 3,5) albo metry (np. 400 m).');
      if ((s.hr ?? '').trim() && numIn(s.hr, 30, 240) == null) return toast('Tętno: od 30 do 240.');
      const km = parseKm(s.dist);
      // „1:20” przy 16 km to 1 min 20 s — tempo niemożliwe, prawie na pewno chodziło o godziny
      if (d && km && km >= 0.8 && d / km < 2.4) return toast(`Tempo ${paceText(d, km)} to za szybko: „${s.reps.trim()}” to ${fmtDur(d)}. Dla godzin wpisz np. 1:20:00 albo 80.`);
      const next = update((r) => void (r.ex[k].sets[i].done = true));
      doneHaptic();
      // przerwa po powtórzeniu (z odcinka albo całego biegu) — tylko między powtórzeniami tego samego odcinka
      const nextSet = run.ex[k].sets[i + 1];
      const rec = recoverySec(s.rest || ex.rest);
      // kolejne powtórzenie tego samego odcinka (bez numeru bloku — ten sam rodzaj, nie rozgrzewka)
      const sameBlock = !!nextSet && !nextSet.done && (s.gi != null ? nextSet.gi === s.gi : !s.warmup && !nextSet.warmup && nextSet.label === s.label);
      if (sameBlock && (rec === null || (rec === 0 && (s.rest || ex.rest)))) toast(`Teraz: ${s.rest || ex.rest}`);
      else if (sameBlock && rec && !next.ex.every((e) => e.sets.every((x) => x.done))) setRest({ end: Date.now() + rec * 1000, total: rec });
      return;
    }
    const hasPrev = ex.sets.slice(0, i).some((x) => x.done && !x.warmup);
    if (s.unit === 's') {
      // seria na czas: sekundy, m:ss albo „2 min”; na stronę „30/25”
      if (!s.warmup && !hasPrev && !s.reps.trim()) return toast('Wpisz czas serii (np. 30 albo 1:30).');
      if (s.reps.trim() && !sidesOf(s.reps) && !secOf(s.reps)) return toast('Czas: sekundy (np. 45), minuty:sekundy (1:30) albo „2 min”.');
    } else {
      if (!s.warmup && !hasPrev && !s.reps.trim()) return toast('Wpisz liczbę powtórzeń.');
      if (s.reps.trim() && !/\d/.test(s.reps)) return toast('Powtórzenia: wpisz liczbę.');
      if (s.reps.trim() && sumReps(s.reps) === 0) return toast('Powtórzenia: co najmniej 1.');
    }
    if (s.load.trim() && !/^\s*-?\d+([.,]\d+)?\s*(kg)?\s*$/i.test(s.load)) return toast(`Ciężar „${s.load.trim()}”: wpisz samą liczbę, np. 42,5.`);
    const load = num(s.load);
    if (load != null && load < 0) return toast('Ciężar nie może być ujemny.');
    const best = recentE1(sessionsOf(db, client.id), ex.name);
    if (load != null && (load > 400 || (best != null && load > best * 1.5)) && !(await ask(`${fnum(load)} kg to dużo więcej niż dotychczas${best ? ` (szacowane maks. ${fnum(best, 0)} kg)` : ''}. Na pewno?`, { confirm: 'Tak, zalicz', danger: false }))) return;
    const res = completeSet(ex, i);
    // rekord: seria robocza z ciężarem (bez serii na czas i kompleksów) lepsza niż dotąd w historii i dziś
    const ds = res.sets[i];
    const hit =
      !ds.warmup && !ex.cardio && !ex.timed && !ds.unit && !ds.reps.includes('+')
        ? checkRecord(history(), ex.name, res.sets.slice(0, i).filter((x) => x.done && !x.warmup && !x.unit && !x.reps.includes('+')), ds)
        : null;
    res.sets[i] = { ...ds, pr: hit?.text };
    // puste pole kg przy ćwiczeniu z ciężarem: wpisujemy ciężar z poprzedniego razu (zamiast zapisu bez kilogramów)
    if (!ds.warmup && !ds.unit && !res.sets[i].load.trim() && !noLoad(k)) {
      const wi0 = workIndex(ex.sets, i);
      const prevKg = (wi0 != null ? lastOf(ex.name)[wi0]?.load : undefined) ?? lastOf(ex.name).find((x) => x.load != null)?.load;
      if (prevKg != null && prevKg > 0) {
        res.sets[i] = { ...res.sets[i], load: String(prevKg).replace('.', ',') };
        toast(`Wpisano ciężar jak ostatnio: ${fnum(prevKg)} kg. Popraw, jeśli było inaczej.`);
      }
    }
    const next = update((r) => void (r.ex[k].sets = res.sets));
    if (hit) {
      vibrate([80, 60, 80, 60, 160]);
      setPrBanner({ name: ex.name, main: `${hit.reps} × ${fnum(hit.load)} kg`, sub: `szacowane maks. ${fnum(hit.e1, 0)} kg`, story: trainer || editing ? undefined : recordStory(history(), ex.name, res.sets.slice(0, i).filter((x) => x.done && !x.warmup && !x.unit && !x.reps.includes('+')), hit) });
    } else doneHaptic();
    const br = blockRest(next, k, i);
    setHintNext(br.next ?? null);
    const allDone = next.ex.every((e) => e.sets.every((x) => x.done));
    // obwód: wskaż następną serię (ta sama runda → kolejne ćwiczenie; runda zamknięta → A1 po przerwie)
    const bl = runBlocks(next).find((b) => b.includes(k)) ?? [k];
    const ns = bl.length > 1 && !s.warmup ? nextBlockSet(next, bl) : null;
    setNextSet(ns ? { k: ns.k, i: ns.i } : null);
    if (ns) {
      setHintNext(ns.k);
      window.setTimeout(() => {
        const row = document.querySelector<HTMLElement>(`[data-set="${ns.k}-${ns.i}"]`);
        row?.scrollIntoView({ behavior: smoothScroll(), block: 'center' });
        row?.querySelector<HTMLButtonElement>('button.ok')?.focus({ preventScroll: true });
      }, 60);
    } else if (!s.warmup && window.matchMedia?.('(max-width: 720px)').matches) {
      // telefon: następna niezrobiona seria tego ćwiczenia na widoku (nie pod minutnikiem)
      const ni = next.ex[k].sets.findIndex((x, j) => j > i && !x.done);
      if (ni >= 0)
        window.setTimeout(() => document.querySelector<HTMLElement>(`[data-set="${k}-${ni}"]`)?.scrollIntoView({ behavior: smoothScroll(), block: 'center' }), 60);
    }
    const roundClosed = ns && br.next == null;
    // po ostatniej serii całego treningu nie ma już przerwy — tylko „Zakończ”
    if (allDone) setRest(null);
    else if (br.rest) setRest({ end: Date.now() + br.rest * 1000, total: br.rest, note: roundClosed ? `dalej runda ${ns.round + 1} z ${ns.rounds}` : undefined });
  };

  /** Koniec odliczania serii na czas; na stronę: lewa → „Zmiana strony” → prawa. */
  const onHoldEnd = () => {
    const h = hold;
    if (h?.side === 'pre' && h.after) {
      // koniec odliczania startu: rusza właściwa seria
      vibrate(160);
      beep(988, 0.3);
      setHold({ ...h, end: Date.now() + h.after.total * 1000, total: h.after.total, side: h.after.side, second: h.after.second, after: undefined });
      return;
    }
    if (h?.side === 'L') {
      vibrate([300, 120, 300]);
      beep(660, 0.3);
      toast('Zmiana strony');
      setHold({ ...h, end: Date.now() + SWITCH_SEC * 1000, total: SWITCH_SEC, side: 'switch' });
      return;
    }
    if (h?.side === 'switch') {
      vibrate(200);
      beep(880, 0.12);
      const sec = h.second || 1;
      setHold({ ...h, end: Date.now() + sec * 1000, total: sec, side: 'P' });
      return;
    }
    vibrate([200, 100, 200, 100, 300]);
    beep(880, 0.25);
    if (h?.big) window.setTimeout(() => beep(1175, 0.35), 280);
    toast(h?.big ? 'Koniec. Dotknij „Zrobione”.' : 'Koniec. Zalicz serię ✓');
    setHold(null);
  };
  /**
   * Start stopera serii na czas. Podopieczny: duży stoper na cały ekran z 3 sekundami na ustawienie się;
   * trener prowadzący: dotychczasowy pasek od razu.
   */
  const startHold = (h: { total: number; what: string; side?: 'L'; second?: number; at?: { k: number; i: number }; last?: string }) => {
    if (h.total <= 0) return;
    if (trainer) return setHold({ end: Date.now() + h.total * 1000, total: h.total, what: h.what, side: h.side, second: h.second });
    beep(660, 0.1);
    setHold({ end: Date.now() + 3000, total: 3, what: h.what, side: 'pre', big: true, after: { total: h.total, side: h.side, second: h.second }, at: h.at, last: h.last });
  };
  /** Stoper dla serii (k, i) z widoku jednego ćwiczenia i z tabeli serii. */
  const holdFor = (k: number, i: number) => {
    const e = run.ex[k];
    const s = e.sets[i];
    const sec = holdSec(s);
    const n = s.warmup ? 'rozgrzewka' : `seria ${e.sets.slice(0, i + 1).filter((x) => !x.warmup).length} z ${e.sets.filter((x) => !x.warmup).length}`;
    const wi = workIndex(e.sets, i);
    const prev = wi != null ? lastOf(e.name)[wi] : undefined;
    const last = prev?.unit === 's' && prev.reps ? fmtSec(Math.round(prev.reps)) : undefined;
    const lr = e.perSide ? sidesOf(s.reps) : null;
    const second = lr ? Math.round(lr[1] * (s.unit === 'min' ? 60 : 1)) : sec;
    startHold({ total: sec, what: `${e.name} · ${n}`, at: { k, i }, last, ...(e.perSide ? { side: 'L' as const, second: second || sec } : {}) });
  };

  const editing = run.editSessionId ? db.sessions.find((x) => x.id === run.editSessionId) : undefined;

  // jeden zapis naraz: przy słabym zasięgu zapis trwa, a kolejne naciśnięcia nie mogą tworzyć kolejnych treningów
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await doSave();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const marksOf = (e: RunExercise) => e.sets.some((x) => x.done);
  /** Znaczniki zapisu wynikające z przebiegu treningu (domain.ts: TrainingSession). */
  const runMarks = (): Pick<TrainingSession, 'short' | 'cut' | 'bulk'> => {
    const cut = cutMark(run);
    const bulk = bulkSets(run);
    return { ...(run.short ? { short: { done: run.ex.filter((e) => e.planExId && marksOf(e)).length, of: run.short.of } } : {}), ...(cut ? { cut } : {}), ...(bulk ? { bulk } : {}) };
  };
  /* ---------- „Źle się czuję” (192) ---------- */
  const openUnwell = () => {
    setMoreOpen(false);
    setRest(null);
    setHold(null);
    setFlash(null);
    // id zarezerwowane od razu: odświeżenie i ponowiony zapis nie zrobią drugiego treningu
    painSidRef.current ??= uid();
    keepPain();
    update((r) => void (r.unwell = { at: Date.now(), step: 'help' }));
  };
  /** Zapis przerwanego treningu: bez oceny wysiłku, także bez zaliczonej serii; potem od razu „Dziś”. */
  const saveUnwell = async (note: string | null) => {
    const u = run.unwell;
    if (!u || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const d = new Date(u.at);
      const minutes = Math.round((u.at - run.startedAt) / 60000);
      const session: TrainingSession = {
        id: (painSidRef.current ??= uid()),
        clientId: client.id,
        date: run.date,
        workoutName: run.name,
        charge: 'brak',
        duration: minutes >= 1 && minutes <= 600 ? minutes : undefined,
        planId: run.planId,
        workoutId: run.workoutId,
        ...(run.extraOf ? { extraOf: run.extraOf } : {}),
        ...(run.repeatOf ? { repeatOf: run.repeatOf } : {}),
        ...(warmSummary(run.warm) ? { warmup: warmSummary(run.warm) } : {}),
        ...runMarks(),
        exercises: runToExercises(run),
        solo: soloByDefault(db.appointments, client.id, run.date, run.startedAt),
        stopped: { at: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, done: run.ex.filter(marksOf).length, of: run.ex.length },
      };
      const { changes } = saveSession(db, { session, isNew: true });
      if (!(await apply(changes, 'Trening zapisany jako przerwany.'))) return; // ekran zostaje: można ponowić zapis
      if (note) void sendClientMessage(client.id, `${note} („${run.name}”)`, { sessionId: session.id, ref: { sessionId: session.id, workout: run.name, date: run.date } });
      dropDrafts();
      onSaved();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const doSave = async () => {
    if (!finish) return;
    if (finish.srpe === '') {
      setMissing('srpe');
      document.querySelector('.sheet .scale-11')?.scrollIntoView({ behavior: smoothScroll(), block: 'center' });
      return toast('Zaznacz, jak ciężki był cały trening (0–10), żeby zapisać.');
    }
    // ból ≥3 bez miejsca — pytamy raz, gdzie boli (trener dostaje wtedy konkret, nie samo „3/10”)
    if (Number(finish.pain) >= 3 && !finish.painMap?.length && missing !== 'where') {
      setMissing('where');
      document.querySelector('.sheet .pain-where')?.scrollIntoView({ behavior: smoothScroll(), block: 'center' });
      return toast('Zaznacz na sylwetce, gdzie boli. Możesz też zapisać jeszcze raz bez miejsca.');
    }
    if (trainer && !editing && finish.charge === 'pojedyncza' && numIn(finish.amount, 0.01, 1_000_000) == null) return toast('Wpisz kwotę za sesję (zł) albo zmień rozliczenie.');
    if (finish.duration.trim() && numIn(finish.duration, 1, 600) == null) return toast('Czas trwania: od 1 do 600 minut.');
    const problem = trainer ? chargeProblem(db, finish.charge, finish.locationId) : null;
    if (problem) return toast(problem);
    if (editing) {
      const updated: TrainingSession = {
        ...editing,
        workoutName: run.name,
        charge: trainer ? finish.charge : editing.charge,
        duration: numIn(finish.duration, 1, 600) ?? undefined,
        srpe: Number(finish.srpe),
        pain: finish.pain === '' ? undefined : Number(finish.pain),
        painMap: painOf(finish),
        notes: finish.notes.trim() || undefined,
        feel: trainer ? editing.feel : cleanFeel(finish.feel),
        locationId: (trainer ? finish.locationId : editing.locationId) || undefined,
        exercises: runToExercises(run),
        solo: finish.solo,
      };
      if (updated.exercises.length === 0) return toast('Zostaw przynajmniej jedną zaliczoną serię (✓).');
      const { changes } = saveSession(db, { session: updated, isNew: false });
      if (!(await apply(changes, 'Zapisano zmiany w treningu.'))) return; // trening zostaje — można ponowić zapis
      // ból podniesiony do ≥5 przy poprawce — trener dostaje informację tak samo jak przy pierwszym zapisie
      if (!trainer && updated.pain != null && updated.pain >= 5 && (editing.pain ?? 0) < 5) {
        void sendClientNote(client.id, `Ból ${updated.pain}/10${updated.painMap?.length ? ` (${painSummary(updated.painMap)})` : ''} po treningu „${updated.workoutName || 'Trening'}”${updated.notes ? `: ${updated.notes}` : ''}`, updated.id);
        void ask(`Ból ${updated.pain}/10. Trener wie. Do jego odpowiedzi nie zwiększaj ciężarów. Jeśli ból narasta albo nie mija do jutra, odpuść trening, który go wywołuje.`, { confirm: 'Rozumiem', danger: false, cancel: 'Zamknij' });
      }
      setFinish(null);
      dropDrafts();
      onSaved();
      return;
    }
    const today = run.date;
    const check = client.checkins.find((c) => c.date === today);
    const session: TrainingSession = {
      id: (newIdRef.current ??= uid()),
      clientId: client.id,
      date: today,
      workoutName: run.name,
      charge: trainer ? finish.charge : 'brak',
      duration: numIn(finish.duration, 1, 600) ?? undefined,
      srpe: Number(finish.srpe),
      pain: finish.pain === '' ? undefined : Number(finish.pain),
      painMap: painOf(finish),
      notes: finish.notes.trim() || undefined,
      ...(!trainer && cleanFeel(finish.feel) ? { feel: cleanFeel(finish.feel) } : {}),
      wellness: check ? { sleep: check.sleep, energy: check.energy, muscle: check.muscle, stress: check.stress, mood: check.mood } : undefined,
      // samodzielnie (np. w domu) — bez miejsca klubu, żeby nie liczyło się do rozliczeń z klubem
      locationId: (trainer ? finish.locationId : undefined) || undefined,
      planId: run.planId,
      workoutId: run.workoutId,
      ...(run.extraOf ? { extraOf: run.extraOf } : {}),
      ...(run.repeatOf ? { repeatOf: run.repeatOf } : {}),
      ...(warmSummary(run.warm) ? { warmup: warmSummary(run.warm) } : {}),
      // dopiski do zapisu: wersja minimum, skrócony na tej wizycie, serie zapisane zbiorczo
      ...runMarks(),
      exercises: runToExercises(run),
      solo: finish.solo,
      withIds: run.pairWith?.filter((id) => id !== client.id).length ? run.pairWith.filter((id) => id !== client.id) : undefined,
      // „Przerwij, bo boli” → „Zakończ trening”: zapis częściowy z miejscem i natężeniem bólu
      stoppedForPain: !trainer && painStop?.stop ? { level: painStop.level, spots: cleanPainMap(painStop.spots).length ? cleanPainMap(painStop.spots) : undefined, exName: painStop.exName, exIndex: painStop.exIndex } : undefined,
    };
    // przerwany z bólu: zapis także bez zaliczonej serii (trener widzi, że trening się zaczął i dlaczego się skończył)
    if (session.exercises.length === 0 && !session.stoppedForPain) return toast('Zalicz przynajmniej jedną serię (✓), zanim zapiszesz trening.');
    // ten sam trening z planu zapisany już tego dnia (np. przez trenera w trakcie) — drugi zapis tylko po potwierdzeniu
    const dupS = session.planId && session.workoutId ? db.sessions.find((x) => x.id !== session.id && x.clientId === client.id && x.planId === session.planId && x.workoutId === session.workoutId && x.date === session.date) : undefined;
    if (dupS && !(await ask(dupText(dupS), { confirm: 'Zapisz drugi raz', danger: false }))) return;
    // trening bez planu (własny, pusty, powtórka), a ćwiczenia w większości jak następny z planu — zaliczyć go w planie?
    if (!session.planId && !session.stoppedForPain) {
      const cur = currentPlan(plansOf(db, client.id));
      const nx = cur ? nextWorkout(cur, sessionsOf(db, client.id)) : null;
      const want = nx ? [...new Set(nx.workout.exercises.map((e) => e.name.trim().toLowerCase()).filter(Boolean))] : [];
      const got = new Set(session.exercises.map((e) => e.name.trim().toLowerCase()));
      if (cur && nx && want.length >= 2 && want.filter((n) => got.has(n)).length / want.length >= 0.7 && !savedSameDay(db, client.id, cur.id, nx.workout.id, session.date)) {
        if (await ask(`Ten trening wygląda jak „${nx.workout.name}” z planu (${nx.week.name}). Zaliczyć go w planie? Plan przejdzie do następnego treningu.`, { confirm: 'Zalicz w planie', cancel: 'Nie, zapisz osobno', danger: false })) {
          session.planId = cur.id;
          session.workoutId = nx.workout.id;
        }
      }
    }
    // wizyta z innego dnia: zapis z datą wizyty albo bez łączenia z nią
    let apptId = finish.solo ? undefined : appointmentId;
    const appt = apptId ? db.appointments.find((a) => a.id === apptId) : undefined;
    if (appt && appt.date !== session.date) {
      if (await ask(`Ta wizyta jest ${fmtDay(appt.date)}, a trening zapisuje się z datą ${fmtDay(session.date)}. Zapisać z datą wizyty (${fmtDay(appt.date)})?`, { confirm: `Tak, ${fmtDay(appt.date)}` })) session.date = appt.date;
      else apptId = undefined;
    }
    const { changes, message } = saveSession(db, { session, isNew: true, appointmentId: apptId, matchAppointment: trainer && !(appointmentId && !apptId), amount: trainer ? num(finish.amount) ?? undefined : undefined, paidNow: finish.paidNow });
    // podsumowanie liczone przed zapisem — po nim ten trening jest już w historii (rekordy porównują się z wcześniejszymi)
    const before = history();
    const summary: DoneInfo | null = trainer
      ? null
      : (() => {
          const stats = workoutStats(session);
          const prev = previousWorkout(before, session, db.plans);
          const cmp = compareWorkouts(stats, prev ? workoutStats(prev) : undefined);
          // lepiej niż ostatnio (po ćwiczeniach) i następny trening z planu po zapisie tego
          const bt = betterThanLast(session, before);
          const planNow = currentPlan(plansOf(db, client.id));
          const nxt = planNow ? nextWorkout(planNow, [...before, session]) : null;
          return {
            better: bt.items.length || bt.same ? bt : null,
            next: nxt && !(nxt.workout.id === session.workoutId && planNow?.id === session.planId) ? { name: nxt.workout.name, week: nxt.week.name, date: nextDate(planNow, nxt, todayISO()) } : null,
            sessionId: session.id,
            clientId: client.id,
            name: session.workoutName || 'Trening',
            date: session.date,
            duration: session.duration,
            km: runTotals(session)?.km || undefined,
            stats,
            records: recordsOf(before).map((p) => ({ name: p.name, text: `${p.hit.reps} × ${fnum(p.hit.load)} kg`, load: p.hit.load, story: recordStory(before, p.name, [], p.hit) })),
            session,
            diff: cmp && prev ? { ...cmp, date: prev.date } : null,
            brand: 'Fitowa',
            stoppedForPain: !!session.stoppedForPain,
            number: before.length + 1,
          };
        })();
    if (!(await apply(changes, trainer ? message : 'Trening zapisany.'))) return; // trening zostaje — można ponowić zapis
    // notatka z podsumowania trafia też do wiadomości trenera (z odnośnikiem do treningu)
    // zadanie dzienne o tej samej nazwie co trening (np. „Ćwiczenia na kręgosłup”) odhacza się samo
    if (!trainer) {
      const key = (t: string) => t.toLowerCase().replace(/[^a-ząćęłńóśźż0-9 ]/g, '').trim();
      const wn = key(session.workoutName || '');
      const done = doneOn(client.habitLog, session.date);
      const match = dueOn(client.habits, session.date).filter((h) => !done.includes(h.id) && wn.length >= 4 && (key(h.title).includes(wn) || wn.includes(key(h.title))));
      if (match.length) void saveHabitDay(client.id, session.date, [...done, ...match.map((h) => h.id)]);
    }
    // ból ≥5/10 po treningu samodzielnym: trener dostaje informację od razu (z notatką, jeśli jest)
    // ból zgłoszony już w trakcie („Przerwij, bo boli”) — trener dostał wiadomość, bez drugiej
    const hurt = !trainer && !painStop && session.pain != null && session.pain >= 5;
    // ocena treningu (co najtrudniejsze, energia) idzie do trenera razem z notatką
    const feelLine = !trainer && session.notes ? feelText(session.feel) : '';
    if (hurt || (!trainer && session.notes))
      void sendClientNote(
        client.id,
        `${hurt ? `Ból ${session.pain}/10${session.painMap?.length ? ` (${painSummary(session.painMap)})` : ''} po treningu` : 'Po treningu'} „${session.workoutName || 'Trening'}”${session.notes ? `: ${session.notes}` : ''}${feelLine ? ` (${feelLine})` : ''}`,
        session.id,
      );
    if (hurt) void ask(`Ból ${session.pain}/10. Trener wie. Do jego odpowiedzi nie zwiększaj ciężarów. Jeśli ból narasta albo nie mija do jutra, odpuść trening, który go wywołuje.`, { confirm: 'Rozumiem', danger: false, cancel: 'Zamknij' });
    setFinish(null);
    // podsumowanie trenera (liczby, notatka do karty, wiadomość): także w treningu pary, zanim przejdziemy do kolejnej osoby
    if (trainer && (onBack || run.pairWith?.length)) {
      const rows: CoachDone['rows'] = [...run.ex
        .filter((e) => e.name)
        .map((e) => {
          const work = e.sets.filter((x) => !x.warmup);
          const did = work.filter((x) => x.done);
          const spec = work.find((x) => x.spec)?.spec ?? '';
          const tRpe = work.find((x) => x.tRpe)?.tRpe ?? '';
          const unit = e.timed ? ' s' : '';
          const best = [...did].sort((a, b) => (parseFloat(b.load.replace(',', '.')) || 0) - (parseFloat(a.load.replace(',', '.')) || 0))[0];
          return {
            label: e.label,
            name: e.name,
            plan: [work[0]?.reps ? `${work.length} × ${work[0].reps}${unit}` : `${work.length} ${work.length === 1 ? 'seria' : work.length < 5 ? 'serie' : 'serii'}`, spec, tRpe && `RPE ${tRpe}`].filter(Boolean).join(' · '),
            done: did.length ? `${did.length}/${work.length}${best ? ` · ${best.reps}${unit}${best.load ? ` × ${best.load} kg` : ''}` : ''}` : /Pominięte/.test(e.notes ?? '') ? 'pominięte' : 'nie zrobione',
            state: (did.length === 0 ? 'skip' : did.length < work.length ? 'part' : 'ok') as CoachDone['rows'][number]['state'],
          };
        }), ...(session.cut?.dropped ?? []).map((name) => ({ name, plan: 'w planie', done: 'odpadło, mało czasu', state: 'skip' as const }))];
      setRest(null);
      setHold(null);
      setRun({ ...run, editSessionId: session.id });
      setCoachDone({ clientId: client.id, name: session.workoutName || 'Trening', date: session.date, duration: session.duration, rows, sessionId: session.id, records: recordsOf(before).map((p) => ({ name: p.name, text: `${fnum(p.hit.load)} kg × ${p.hit.reps}` })) });
      return;
    }
    if (summary) {
      // ekran „Trening zakończony”; trening w toku przechodzi w poprawki zapisanego — zamknięcie aplikacji
      // na tym ekranie i powrót nie zapisze go drugi raz
      setRest(null);
      setHold(null);
      dropDrafts();
      setRun({ ...run, editSessionId: session.id });
      setDoneInfo(summary);
      return;
    }
    dropDrafts();
    onSaved();
  };
  /** Rekordy w tym treningu względem historii `hist`. */
  const recordsOf = (hist: TrainingSession[]) =>
    sessionRecords(
      hist,
      run.ex.map((e) => ({ name: e.name, cardio: e.cardio, timed: e.timed, sets: e.sets.filter((x) => x.done).map((x) => ({ load: x.load, reps: x.reps, rpe: x.rpe, warmup: x.warmup, unit: x.unit })) })),
    );

  /** Przed podsumowaniem: nagrania na niezaliczonych seriach i trening skończony dużo wcześniej. */
  const openFinish = async (fromCard = false) => {
    if (!editing && !run.ex.some((e) => e.sets.some((x) => x.done || x.video))) return toast('Zalicz przynajmniej jedną serię (✓), zanim zakończysz trening.');
    const open = run.ex.flatMap((e, k) => e.sets.map((x, i) => ({ x, k, i }))).filter(({ x }) => !x.done);
    const withVideo = open.filter(({ x }) => x.video);
    let added = 0;
    if (withVideo.length) {
      const yes = await ask(
        `${withVideo.length === 1 ? 'Jedna seria z nagraniem nie jest zaliczona' : `${withVideo.length} serie z nagraniem nie są zaliczone`} (brak ✓). Zapisują się tylko zaliczone serie. Zaliczyć ${withVideo.length === 1 ? 'ją' : 'je'}, żeby nagranie zostało?`,
        { confirm: 'Zalicz z nagraniem' },
      );
      if (yes) {
        update((r) => withVideo.forEach(({ k, i }) => (r.ex[k].sets[i].done = true)));
        added = withVideo.filter(({ x }) => !x.warmup).length;
      }
      else if (!(await ask('Zakończyć bez tych serii? Ich nagrania nie zostaną zapisane.', { confirm: 'Zakończ bez nich', danger: true }))) return;
    }
    const total = run.ex.reduce((a, e) => a + e.sets.filter((x) => !x.warmup).length, 0);
    const done = run.ex.reduce((a, e) => a + e.sets.filter((x) => !x.warmup && x.done).length, 0) + added;
    // podopieczny: zostały serie, więc zakończenie trzeba przytrzymać (235); trener prowadzący ma zwykłe pytanie
    if (!trainer && !editing) {
      // „Zapisz zrobione” z karty przerwanego treningu to już świadoma decyzja; pytamy tylko, gdy zrobiona jest mniejsza część
      if (total - done > 0 && (!fromCard || done < total / 2)) return setFinishAsk(true);
      return showFinish();
    }
    if (!editing && total > 2 && done < total / 2 && !(await ask(`Zaliczono ${done} z ${total} serii roboczych. Zakończyć trening teraz? Niezaliczone serie nie zostaną zapisane${run.workoutId ? ', a trening z planu będzie zaliczony i plan przejdzie do następnego' : ''}.`, { confirm: 'Zakończ' }))) return;
    showFinish();
  };
  const showFinish = (ps = painStop) => {
    newIdRef.current = painSidRef.current ?? uid(); // nowe podsumowanie = nowy trening (albo zarezerwowany przy zgłoszeniu bólu)
    const charge = defaultCharge(client, sessionsOf(db, client.id));
    if (editing) {
      setFinish({
        srpe: editing.srpe != null ? String(editing.srpe) : '',
        pain: editing.pain != null ? String(editing.pain) : '',
        duration: editing.duration != null ? String(editing.duration) : '',
        notes: editing.notes ?? '',
        charge: editing.charge,
        amount: '',
        paidNow: true,
        locationId: editing.locationId ?? '',
        solo: isSolo(db, editing),
        painMap: editing.painMap ?? [],
        feel: editing.feel,
      });
      return;
    }
    // podopieczny: „Z trenerem” tylko, gdy wizyta zaczyna się w oknie ±2 h od startu treningu
    const solo = !trainer && soloByDefault(db.appointments, client.id, run.date, run.startedAt);
    // wysiłek całego treningu podpowiedziany ze średniego RPE serii — zwykle wystarczy „Zapisz”
    const fromRpe = srpeFromSets(run.ex.flatMap((e) => e.sets.filter((x) => x.done && !x.warmup).map((x) => x.rpe)));
    setSrpeHint(fromRpe != null ? String(fromRpe) : null);
    setFinish({
      srpe: !trainer && fromRpe != null ? String(fromRpe) : '',
      // ból zgłoszony w trakcie („Przerwij, bo boli”) — od razu w podsumowaniu
      pain: ps ? String(ps.level) : '',
      // bieg wpisany po fakcie: czas z odcinków (suma wpisanych minut)
      duration: elapsedMinutes(run.startedAt) || (() => {
        const m = run.ex.filter((e) => e.cardio).reduce((a, e) => a + e.sets.filter((x) => x.done).reduce((b, x) => b + (parseDur(x.reps) ?? 0), 0), 0);
        return m >= 1 ? String(Math.round(m)) : '';
      })(),
      notes: '',
      charge,
      // w parze — stawka „w parze” z profilu (jeśli ustawiona)
      amount: run.pairWith?.length && client.pairRate ? String(client.pairRate) : client.singleRate ? String(client.singleRate) : '',
      paidNow: true,
      locationId: db.appointments.find((a) => a.id === appointmentId)?.locationId ?? client.locationId ?? '',
      // podopieczny: domyślnie sam, chyba że wizyta blisko startu treningu; trener prowadzący: z trenerem
      solo,
      painMap: ps ? ps.spots : [],
    });
  };

  // „Zapisz zrobione” z karty przerwanego treningu: od razu podsumowanie
  useEffect(() => {
    if (startFinish && !finish) void openFinish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** „Nie dam rady”: o ile lżej w pozostałych seriach (ok. 10%, zaokrąglone do kroku sprzętu). */
  const lighterKg = (e: RunExercise, kg: number) => {
    const st = loadStep(kg, e.name, loadPerOf(e));
    const nk = Math.max(st, Math.round((kg * 0.9) / st) * st);
    return nk < kg ? nk : Math.max(0, kg - st);
  };
  const lighterOf = (k: number): string | undefined => {
    const e = run.ex[k];
    if (!e || e.cardio || noLoad(k)) return undefined;
    const kg = num(e.sets.find((x) => !x.done && (num(x.load) ?? 0) > 0)?.load);
    if (kg == null) return undefined;
    const nk = lighterKg(e, kg);
    return nk > 0 && nk < kg ? `${fnum(kg, 2)} → ${fnum(nk, 2)} kg` : undefined;
  };
  const makeLighter = (k: number) => {
    update((r) => {
      const e = r.ex[k];
      e.sets = e.sets.map((st) => {
        const kg = num(st.load);
        if (st.done || kg == null || kg <= 0) return st;
        return { ...st, load: String(lighterKg(e, kg)), edited: true, sug: '' };
      });
      e.notes = [e.notes, 'Lżej o ok. 10% (nie dam rady)'].filter(Boolean).join('. ');
    });
    toast('Zmniejszono ciężar w pozostałych seriach.');
  };

  const helpText = run.ex.every((x) => x.cardio)
    ? 'Wpisz czas i dystans (tętno, jeśli masz), potem ✓. RPE (1–10) = jak ciężko było; możesz zostawić puste.'
    : run.ex.some((x) => x.cardio)
      ? 'Wpisz wynik (powtórzenia i kg albo czas i dystans), potem ✓. RPE (1–10) = jak ciężka była seria; możesz zostawić puste.'
      : 'Wpisz wynik, potem ✓. „ostatnio” pod serią wpisuje wynik z poprzedniego razu. RPE (1–10) = jak ciężka była seria; możesz zostawić puste.';
  const doneSets = run.ex.reduce((a, x) => a + x.sets.filter((s) => s.done).length, 0);
  // jeden licznik w całym treningu: serie robocze (bez rozgrzewki) — ten sam w nagłówku, na liście i przy końcu
  const workTotal = run.ex.reduce((a, x) => a + x.sets.filter((s) => !s.warmup).length, 0);
  const workDone = run.ex.reduce((a, x) => a + x.sets.filter((s) => !s.warmup && s.done).length, 0);
  const workLeft = workTotal - workDone;
  const blockName = (b: number[]) => b.map((k) => run.ex[k].name).join(' + ');

  /** Długie przytrzymanie numeru serii (trener) — usunięcie z potwierdzeniem; zwykłe stuknięcie nic nie usuwa. */
  const pressRef = useRef<number | null>(null);
  const pressProps = (k: number, i: number, num: string) => ({
    onPointerDown: () => {
      if (pressRef.current) clearTimeout(pressRef.current);
      pressRef.current = window.setTimeout(() => {
        pressRef.current = null;
        vibrate(30);
        void removeAt(k, i, num);
      }, 650);
    },
    onPointerUp: () => {
      if (pressRef.current) {
        clearTimeout(pressRef.current);
        pressRef.current = null;
        toast('Przytrzymaj numer serii, żeby ją usunąć.');
      }
    },
    onPointerLeave: () => {
      if (pressRef.current) clearTimeout(pressRef.current);
      pressRef.current = null;
    },
    onContextMenu: (ev: React.MouseEvent) => ev.preventDefault(),
  });

  /** ± przy bieżącej serii: powtórzenia (±1, seria na czas ±5 s) i ciężar (krok sprzętu: sztanga 2,5 kg, hantle 1 / 2 kg). */
  const steppers = (k: number, i: number, no: string, bare: boolean) => {
    const e = run.ex[k];
    const s = e.sets[i];
    if (e.cardio || e.perSide) return null;
    // kompleks („2+1”) i zakres zostają do wpisania; ± tylko przy zwykłej liczbie
    const showReps = /^\d*$/.test(s.reps.trim());
    const timed = s.unit === 's';
    const rStep = timed ? 5 : 1;
    const reps = Number(s.reps.trim() || 0);
    // puste pole: ± startuje od ciężaru z poprzedniego razu, nie od zera
    const wiS = workIndex(e.sets, i);
    const kg = num(s.load) ?? (wiS != null ? lastOf(e.name)[wiS]?.load : undefined) ?? lastOf(e.name).find((x) => x.load != null)?.load ?? 0;
    const per = loadPerOf(e);
    const showKg = !bare && !sidesWide(e);
    if (!showReps && !showKg) return null;
    const kgStep = String(loadStep(kg, e.name, per)).replace('.', ',');
    const setReps = (d: number) => {
      const v = Math.max(0, reps + d);
      setSet(k, i, { reps: v > 0 ? String(v) : '', entered: true });
    };
    const setKg = (d: number) => {
      const v = num(s.load) == null && kg > 0 ? kg : stepLoad(kg, e.name, per, d);
      setSet(k, i, { load: v > 0 ? String(v) : '', edited: true });
    };
    return (
      <div className={`stp-row ${showReps ? '' : 'kg-only'}`} role="group" aria-label={`Zmień wynik serii ${no}`}>
        {showReps && (
          <span className="stp">
            <button type="button" className="stp-btn stp-minus" aria-label={`${timed ? 'Czas' : 'Powtórzenia'} minus ${rStep}${timed ? ' s' : ''}, ${e.name}, seria ${no}`} disabled={reps <= 0} onClick={() => setReps(-rStep)}>
              <Icon name="minus" size={20} />
            </button>
            <span className="stp-step" aria-hidden="true">
              {rStep} {timed ? 's' : 'powt.'}
            </span>
            <button type="button" className="stp-btn stp-plus" aria-label={`${timed ? 'Czas' : 'Powtórzenia'} plus ${rStep}${timed ? ' s' : ''}, ${e.name}, seria ${no}`} onClick={() => setReps(rStep)}>
              <Icon name="plus" size={20} />
            </button>
          </span>
        )}
        {showKg && (
          <span className="stp">
            <button type="button" className="stp-btn stp-minus" aria-label={`Ciężar minus ${kgStep} kg, ${e.name}, seria ${no}`} disabled={kg <= 0} onClick={() => setKg(-1)}>
              <Icon name="minus" size={20} />
            </button>
            <span className="stp-step" aria-hidden="true">
              {kgStep} kg
            </span>
            <button type="button" className="stp-btn stp-plus" aria-label={`Ciężar plus ${kgStep} kg, ${e.name}, seria ${no}`} onClick={() => setKg(1)}>
              <Icon name="plus" size={20} />
            </button>
          </span>
        )}
      </div>
    );
  };

  const setRow = (k: number, i: number, num: string, label?: string, blockNoLoad?: boolean) => {
    const s = run.ex[k].sets[i];
    const e = run.ex[k];
    const bare = blockNoLoad ?? noLoad(k);
    const isNext = nextSet ? nextSet.k === k && nextSet.i === i && !s.done : hintNext === k && !s.done;
    // bieżąca seria (jedna na ekranie): przy niej ± do powtórzeń i ciężaru
    const active = !s.done && (nextSet ? isNext : blockCur ? blockCur.k === k && blockCur.i === i : e.sets.findIndex((x) => !x.done) === i);
    // trzy stany wartości: zadana z planu (is-target), wpisana teraz, zaliczona (wiersz .done);
    // ciężar ma własny znacznik (`edited`), RPE odróżnia wpis od podpowiedzi w placeholderze
    const tgt = !s.done && !s.entered ? 'is-target' : '';
    // narzędzia serii: tempo z planu i kalkulator talerzy (sztanga)
    const kg = numIn(s.load, 0.01, 2000);
    const showTempo = !!e.tempoStr && !s.done && !s.warmup && !s.unit && !e.cardio;
    // talerze tylko przy następnej serii ćwiczenia (bez powtarzania w każdym wierszu)
    const showPlates = !s.done && !e.cardio && !e.timed && kg != null && kg > 20 && barbellByName(e.name) && e.sets.findIndex((x) => !x.done) === i;
    const tools =
      showTempo || showPlates ? (
        <span className="setx">
          {showTempo && (
            <span className="tempo-chip" title="Tempo (s): opuszczanie, pauza w dole, podnoszenie, pauza w górze">
              tempo {e.tempoStr}
            </span>
          )}
          {showTempo && <Term id="tempo" />}
          {showPlates && (
            <button type="button" className="plate-btn" aria-label={`Talerze, ${e.name}, seria ${num}`} onClick={() => setPlates({ kg: kg!, title: e.name })}>
              talerze
            </button>
          )}
        </span>
      ) : null;
    // ta sama seria poprzednim razem: „ostatnio 60×8” (stuknięcie kopiuje do pól) i strzałka po zaliczeniu
    const wi = e.cardio ? null : workIndex(e.sets, i);
    const lastSet = wi != null ? lastOf(e.name)[wi] : undefined;
    const lastText = fmtLast(lastSet);
    const deltas = s.done && lastSet ? resultDelta(lastSet, { load: bare ? '' : s.load, reps: s.reps, unit: s.unit }) : [];
    const lastLine =
      lastText || deltas.length ? (
        <div className="prevhint lastline">
          {lastText &&
            (s.done ? (
              <span className="last-txt">ostatnio {lastText}</span>
            ) : (
              <button
                type="button"
                className="last-btn"
                aria-label={`Wpisz wynik z ostatniego razu: ${lastText}, ${e.name}, seria ${num}`}
                onClick={() => {
                  const f = fillFromLast(lastSet!);
                  setSet(k, i, { reps: f.reps || s.reps, entered: true, ...(bare || !f.load ? {} : { load: f.load, edited: true }) });
                }}
              >
                ostatnio <b>{lastText}</b>
              </button>
            ))}
          {deltas.map((d) => (
            <span key={d.text} className={`delta ${d.dir === 'same' ? 'delta-same' : ''} ${s.pr && d.dir === 'up' ? 'is-pr' : ''}`}>
              {d.text}
            </span>
          ))}
        </div>
      ) : null;
    const snInner = label ? <span className="ex-label">{label}</span> : num;
    return (
      <div key={`${k}-${i}`} data-set={`${k}-${i}`}>
        {/* superseria / obwód: nazwa ćwiczenia przy każdej serii (samo „C1” nic nie mówi) */}
        {label && (
          <div className={`set-exname ${s.done ? 'done' : ''}`}>
            {e.name}
            {s.warmup ? ' · rozgrzewka' : ''}
          </div>
        )}
        <div className={`sgrid ${run.ex[k].cardio ? 'cardio' : ''} ${bare && !e.cardio ? 'noload' : ''} ${blockNoLoad === undefined && e.perSide && !e.cardio && !bare && !sidesWide(e) ? 'sides' : ''} ${s.done ? 'done' : ''} ${s.warmup ? 'warm' : ''} ${isNext ? 'is-next' : ''} ${active ? 'is-active' : ''}`}>
          {trainer && run.ex[k].sets.length > 1 ? (
            <button type="button" className="sn sn-btn" {...pressProps(k, i, num)} aria-label={`Seria ${num}, ${run.ex[k].name}. Przytrzymaj, żeby usunąć`} title="Przytrzymaj, żeby usunąć tę serię">
              {snInner}
            </button>
          ) : (
            <span className="sn">{snInner}</span>
          )}
          {run.ex[k].cardio ? (
            // cardio: czas, dystans, tętno, RPE (bez ciężaru i nagrania)
            <>
              <input value={s.reps} className={tgt} placeholder="min" onChange={(ev) => setSet(k, i, { reps: ev.target.value, entered: true })} aria-label={`Czas (minuty albo m:ss), ${run.ex[k].name}, odcinek ${num}`} />
              <input inputMode="decimal" value={s.dist ?? ''} className={tgt} placeholder="km" onChange={(ev) => setSet(k, i, { dist: ev.target.value, entered: true })} aria-label={`Dystans (km), ${run.ex[k].name}, odcinek ${num}`} />
              <input inputMode="numeric" value={s.hr ?? ''} placeholder="tętno" onChange={(ev) => setSet(k, i, { hr: ev.target.value })} aria-label={`Średnie tętno, ${run.ex[k].name}, odcinek ${num}`} />
              <RpeField value={s.rpe} target={s.tRpe} placeholder={s.tRpe || 'RPE'} onChange={(v) => setSet(k, i, { rpe: v })} label={`RPE, ${run.ex[k].name}, odcinek ${num}`} />
            </>
          ) : run.ex[k].perSide ? (
            // na stronę: osobno lewa i prawa (różny wynik, np. 30/20 s)
            <span className={`lr ${sidesWide(run.ex[k]) ? 'wide' : ''}`}>
              {(() => {
                // zadany zakres z planu („20–25 s”) to podpowiedź, nie wpis: puste pola z zakresem jako podpowiedzią
                // (wcześniej zakres trafiał do obu pól i każda zmiana doklejała go jeszcze raz: „20–25/20–25/…”)
                // zapis z zakresem („20–25”) albo zepsuty przez wcześniejszy błąd („20–25/20–25/…”) = jeszcze nic nie wpisano
                const plain = (v: string) => /^\s*\d+(?:[.,]\d+)?\s*[a-z".']*\s*$/i.test(v);
                const ranged = !s.done && !sidesOf(s.reps) && !plain(s.reps) && (!s.entered || /[–-]/.test(s.reps) || (s.reps.match(/\//g) ?? []).length > 1);
                const hint = ranged ? (s.reps.split('/')[0] ?? '').replace(/\s*(s|sek\.?|str\.?)\s*$/i, '').trim() : '';
                const parts = sidesOf(s.reps)?.map(String) ?? (s.reps.includes('/') ? s.reps.split('/').slice(0, 2).map((x) => x.trim()) : [s.reps, s.reps]);
                const [l, r] = ranged ? ['', ''] : parts;
                const split = !ranged && s.reps.includes('/');
                // L: dopóki strony są równe — wpis idzie na obie (zwykle tak jest); P: inna wartość rozdziela strony („25/20”)
                const setL = (nl: string) => setSet(k, i, { reps: split && nl !== r ? `${nl}/${r}` : nl, entered: true });
                const setR = (nr: string) => setSet(k, i, { reps: !l.trim() || nr === l ? nr : `${l}/${nr}`, entered: true });
                return (
                  <>
                    <input inputMode="numeric" value={l} className={tgt} placeholder={hint ? `L ${hint}` : 'L'} onFocus={selectAll} onChange={(ev) => setL(ev.target.value)} aria-label={`Lewa strona, ${run.ex[k].name}, seria ${num}`} />
                    <input inputMode="numeric" value={r} className={tgt} placeholder={hint ? `P ${hint}` : 'P'} onFocus={selectAll} onChange={(ev) => setR(ev.target.value)} aria-label={`Prawa strona, ${run.ex[k].name}, seria ${num}`} />
                  </>
                );
              })()}
            </span>
          ) : (
            s.unit && !s.done && holdSec(s) > 0 ? (
              // seria na czas: odliczanie w polu tej serii
              <span className="reps-hold">
                <input inputMode="text" value={s.reps} className={tgt} placeholder="s" onFocus={selectAll} onChange={(ev) => setSet(k, i, { reps: ev.target.value, entered: true })} aria-label={`Czas, ${run.ex[k].name}, seria ${num}`} />
                <button
                  type="button"
                  className="hold-btn"
                  aria-label={`Odliczaj ${fmtHold(holdSec(s))}: ${run.ex[k].name}, seria ${num}`}
                  title={`Odliczaj ${fmtHold(holdSec(s))}`}
                  onClick={() => (trainer ? setHold({ end: Date.now() + holdSec(s) * 1000, total: holdSec(s), what: `${label ?? run.ex[k].label ?? ''} ${run.ex[k].name.slice(0, 18)} · seria ${num}`.trim() }) : holdFor(k, i))}
                >
                  <Icon name="timer" size={16} />
                </button>
              </span>
            ) : (
              <input inputMode={s.unit === 's' || complexEx(run.ex[k]) ? 'text' : 'numeric'} value={s.reps} className={tgt} placeholder={s.unit === 's' ? 's' : undefined} onFocus={selectAll} onChange={(ev) => setSet(k, i, { reps: ev.target.value, entered: true })} aria-label={`${s.unit ? 'Czas' : 'Powtórzenia'}, ${run.ex[k].name}, seria ${num}`} />
            )
          )}
          {!run.ex[k].cardio && (
            <>
              {!sidesWide(run.ex[k]) && !bare && <input inputMode="decimal" value={commaNum(s.load)} className={`${s.sug && !s.edited ? 'sugg' : ''} ${!s.done && !s.edited ? 'is-target' : ''}`} onFocus={selectAll} onChange={(ev) => setSet(k, i, { load: ev.target.value, edited: true })} aria-label={`Ciężar, ${run.ex[k].name}, seria ${num}`} />}
              <RpeField value={commaNum(s.rpe)} target={s.tRpe} placeholder={commaNum(s.tRpe)} onChange={(v) => setSet(k, i, { rpe: v })} label={`RPE, ${run.ex[k].name}, seria ${num}`} />
              {!bare && <SetVideoButton clientId={client.id} video={s.video} title={`${run.ex[k].name} · seria ${num}`} onChange={(video) => setSet(k, i, { video })} />}
            </>
          )}
          <button className="ok" aria-pressed={s.done} aria-label={s.done ? 'Cofnij serię' : 'Seria zaliczona'} onClick={() => onDone(k, i)}>
            <Icon name="check" size={22} />
          </button>
        </div>
        {run.ex[k].cardio && (s.pace || paceText(parseDur(s.reps), parseKm(s.dist))) && (
          // bieg: cel ze strefą (tętno / tempo z profilu) i tempo wyliczone z czasu i dystansu
          <div className="prevhint">
            {s.pace && <>cel: {targetText(s.pace, client.run, client.dob)}</>}
            {s.pace && paceText(parseDur(s.reps), parseKm(s.dist)) && ' · '}
            {paceText(parseDur(s.reps), parseKm(s.dist)) && <b>tempo {paceText(parseDur(s.reps), parseKm(s.dist))}</b>}
          </div>
        )}
        {s.pr && s.done && (
          <div className="prhint" role="status">
            <Icon name="trophy" size={15} /> {s.pr}
          </div>
        )}
        {trainer && !e.cardio && (s.note || s.done) && (
          <button type="button" className={`link small set-note ${s.note ? 'has-note' : ''}`} aria-label={`Notatka do serii ${num}, ${e.name}`} onClick={() => setRowNote({ k, i, num })}>
            {s.note ? <>Notatka: {s.note}</> : '+ notatka do serii'}
          </button>
        )}
        {trainer && !s.done && lastSet?.note && <div className="prevhint set-note-last">notatka z ostatniego razu: {lastSet.note}</div>}
        {(() => {
          const sug = s.sug && !s.done && !e.cardio ? <div className="sughint">{commaNum(s.sug)}</div> : null;
          const hint = sug || lastLine ? (sug && lastLine ? <div className="hintcol">{sug}{lastLine}</div> : sug ?? lastLine) : null;
          if (!tools) return hint;
          return (
            <div className="setline">
              {hint ?? <span />}
              {tools}
            </div>
          );
        })()}
        {s.vel && numIn(s.vel, 0.01, 5) != null && (
          <div className="prevhint vel-line">
            prędkość z kamery <b>{fmtVel(numIn(s.vel, 0.01, 5))}</b> <span className="camc-beta">beta</span>
          </div>
        )}
        {active && steppers(k, i, num, bare)}
        {/* cardio i „na stronę” — odliczanie pod wierszem (seria na czas ma stoper w polu) */}
        {s.unit && !s.done && (run.ex[k].cardio ? (parseDur(s.reps) ?? 0) > 0 : run.ex[k].perSide && holdSec(s) > 0) && (
          <button
            className="link small hold-start"
            onClick={() => {
              const sec = run.ex[k].cardio ? Math.round((parseDur(s.reps) ?? 0) * 60) : holdSec(s);
              const what = `${run.ex[k].name.slice(0, 18)} · ${num}`;
              if (run.ex[k].cardio) return setHold({ end: Date.now() + sec * 1000, total: sec, what });
              // na stronę: lewa, sygnał „Zmiana strony”, prawa — bez dotykania telefonu
              if (!trainer) return holdFor(k, i);
              const lr = sidesOf(s.reps);
              const second = lr ? Math.round(lr[1] * (s.unit === 'min' ? 60 : 1)) : sec;
              setHold({ end: Date.now() + sec * 1000, total: sec, what, side: 'L', second: second || sec });
            }}
          >
            <Icon name="timer" size={16} /> Odliczaj {run.ex[k].cardio ? fmtDur(parseDur(s.reps) ?? 0) : fmtHold(holdSec(s))}
            {run.ex[k].perSide ? ', jedna strona, potem druga' : ''}
          </button>
        )}
        {trainer && s.warmup && !s.done && (
          <div className="warm-tools">
            {run.ex[k].sets[i - 1]?.warmup && !run.ex[k].sets[i - 1].done && (
              <button className="link small muted" aria-label="Przesuń serię wstępną wyżej" onClick={() => moveWarmup(k, i, -1)}>
                <Icon name="up" size={12} /> wyżej
              </button>
            )}
            {run.ex[k].sets[i + 1]?.warmup && (
              <button className="link small muted" aria-label="Przesuń serię wstępną niżej" onClick={() => moveWarmup(k, i, 1)}>
                <Icon name="chevD" size={12} /> niżej
              </button>
            )}
            <button className="link small muted warm-remove" onClick={() => (s.video ? void removeAt(k, i, 'wstępną') : removeWarmup(k, i))}>
              <Icon name="x" size={12} /> usuń tę serię wstępną
            </button>
          </div>
        )}
        {trainer && !s.warmup && !s.done && !s.reps.trim() && !s.load.trim() && run.ex[k].sets.length > 1 && (
          <button className="link small muted warm-remove" onClick={() => (s.video ? void removeAt(k, i, num) : removeWarmup(k, i))}>
            <Icon name="x" size={12} /> usuń tę serię
          </button>
        )}
      </div>
    );
  };

  /** Zamiana kolejności dwóch serii wstępnych (zrobione zostają na swoim miejscu). */
  const moveWarmup = (k: number, i: number, dir: -1 | 1) =>
    update((r) => {
      const sets = r.ex[k].sets;
      const j = i + dir;
      if (!sets[i]?.warmup || !sets[j]?.warmup || sets[j].done) return;
      [sets[i], sets[j]] = [sets[j], sets[i]];
    });
  const addWarmup = (k: number) =>
    update((r) => {
      const sets = r.ex[k].sets;
      const firstWork = sets.find((s) => !s.warmup);
      // nowa seria wstępna trafia pod ostatnią wstępną (tuż nad roboczymi), z ciężarem w połowie drogi do roboczego
      let at = 0;
      sets.forEach((s, i) => s.warmup && (at = i + 1));
      const prevW = at > 0 ? Number(String(sets[at - 1].load).replace(',', '.')) : NaN;
      const work = Number(String(firstWork?.load ?? '').replace(',', '.'));
      const mid = prevW > 0 && work > prevW ? Math.round((prevW + work) / 2 / 2.5) * 2.5 : NaN;
      const load = mid > prevW && mid < work ? String(mid).replace('.', ',') : '';
      sets.splice(at, 0, { load, reps: (at > 0 ? sets[at - 1].reps : firstWork?.reps) || '5', rpe: '', done: false, warmup: true, sug: '', edited: false, tRpe: '', spec: '', rest: '', label: 'Rozgrzewka' });
    });
  const addSet = (ks: number[]) =>
    update((r) => {
      // Runda wyrównuje blok: ćwiczenia z mniejszą liczbą serii dostają brakujące, przy równych — każde po jednej.
      const lens = ks.map((k) => r.ex[k].sets.length);
      const target = Math.max(...lens) + (lens.every((n) => n === lens[0]) ? 1 : 0);
      for (const k of ks) {
        const sets = r.ex[k].sets;
        const src = sets[sets.length - 1];
        while (sets.length < target) sets.push({ ...src, done: false, rpe: '', sug: '', edited: false, entered: false, first: false, warmup: false, video: undefined, coachNote: undefined });
      }
    });
  const removeSet = async (ks: number[]) => {
    if (ks.some((k) => run.ex[k].sets[run.ex[k].sets.length - 1]?.done) && !(await ask('Usunąć ostatnią serię? Jest już zaliczona.', { confirm: 'Usuń serię' }))) return;
    update((r) => {
      for (const k of ks) if (r.ex[k].sets.length > 1) r.ex[k].sets.pop();
    });
  };
  /** Usuwa jedną serię wstępną (rozgrzewkę) — np. dodaną przez pomyłkę. */
  const removeWarmup = (k: number, i: number) =>
    update((r) => {
      const sets = r.ex[k].sets;
      const [gone] = sets.splice(i, 1);
      // nagłówek grupy („Robocze 3 × 2”) przechodzi na następną serię tej grupy
      if (gone?.first && sets[i] && sets[i].gi === gone.gi) sets[i].first = true;
    });
  /** Dowolna seria do usunięcia — dotknięcie numeru serii. */
  const removeAt = async (k: number, i: number, num: string) => {
    const s = run.ex[k].sets[i];
    const what = [s.reps && `${s.reps} powt.`, s.load && `${String(s.load).replace(".", ",")} kg`].filter(Boolean).join(' × ');
    if (!(await ask(`Usunąć serię ${num}${what ? ` (${what})` : ''}: ${run.ex[k].name}?${s.done ? ' Jest już zaliczona.' : ''}${s.video ? ' Jej nagranie też zniknie.' : ''}`, { confirm: 'Usuń serię' }))) return;
    removeWarmup(k, i);
  };

  const header = (k: number, blockBare?: boolean, rest?: string) => {
    const e = run.ex[k];
    const bare = blockBare ?? noLoad(k);
    // bez ciężaru: jedna kamera na ćwiczenie — nagranie trafia do bieżącej serii
    const camAt = (() => {
      const i = e.sets.findIndex((x) => !x.done && !x.warmup);
      return i >= 0 ? i : e.sets.length - 1;
    })();
    const kind = [e.cardio && 'cardio', e.timed && 'na czas', e.perSide && 'na każdą stronę'].filter(Boolean).join(' · ');
    const note = exNoteFor(client.exNotes, e.name, akaOf(e.name));
    // jedna linia meta: rodzaj, przerwa, tempo, wskazówka z planu
    const meta = [!trainer && kind, rest && `przerwa ${fmtRest(rest)}`, e.tempo && `tempo ${e.tempoStr}`].filter(Boolean).join(' · ');
    const cam = bare && camAt >= 0 && !e.cardio;
    const lib = libOf(e.name);
    // zamienniki z biblioteki; trener bez zapisanych zamienników dostaje ćwiczenia z tej samej kategorii
    const ownAlts = lib?.alts ?? [];
    const sameCat = trainer && !ownAlts.length && lib ? db.library.filter((l) => l.cat === lib.cat && l.name !== e.name).map((l) => l.name).slice(0, 12) : [];
    const alts = !e.sets.some((x) => x.done) ? (ownAlts.length ? ownAlts : sameCat) : [];
    return (
      <div key={`h${k}`} className="run-ex-head">
        <h2>
          {e.label && <span className="ex-label ex-label-lg">{e.label}</span>} {e.name}
        </h2>
        {(meta || e.notes) && (
          // jedna linia meta; długa wskazówka z planu rozwija się po stuknięciu
          <button type="button" className={`ex-meta muted small ${metaOpen.has(k) ? 'open' : ''}`} aria-expanded={metaOpen.has(k)} onClick={() => setMetaOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; })}>
            {meta && <span className="ex-meta-k">{meta}</span>}
            {meta && e.notes && ' · '}
            {e.notes}
          </button>
        )}
        <SetCommentCard clientId={client.id} name={e.name} excludeId={run.editSessionId} before={run.date} trainer={trainer} />
        {note && (
          <p className="exnote-text">
            {trainer && <span className="exnote-who">Notatka podopiecznego: </span>}
            {note.text}
          </p>
        )}
        {trainer && <PinnedChips pinned={pinnedNote} exName={e.name} over={e.sets.some((x) => pinnedOver(pinnedNote, e.name, x.load))} />}
        {warm && warm.index === k && (
          <button type="button" className="link small warm-calc-link" onClick={() => setWarmOpen({ kg: warm.kg, title: e.name })}>
            Rozgrzewka do {fnum(warm.kg)} kg
          </button>
        )}
        {/* rząd narzędzi ćwiczenia — jeden wzór: przycisk z ikoną i etykietą */}
        {(
          <div className={`ex-tools ${trainer ? 'ex-tools-row' : ''}`}>
            {trainer && (
              <button type="button" className={`btn btn-ghost btn-sm ex-tool ${e.notes ? 'has-note' : ''}`} aria-label={`Notatka do ćwiczenia: ${e.name}`} onClick={() => setCoachNoteFor(k)}>
                <Icon name="edit" size={16} /> Notatka
              </button>
            )}
            {trainer && e.sets.some((x) => !x.done) && (
              <MenuButton
                label={`Pomiń: ${e.name}`}
                title="Dlaczego pomijacie to ćwiczenie?"
                className="btn btn-ghost btn-sm ex-tool"
                items={['Ból lub dyskomfort', 'Zmęczenie', 'Brak czasu', 'Zajęty sprzęt', 'Inny powód'].map((why) => ({ text: why, run: () => skipEx(k, why) }))}
              >
                <Icon name="chevR" size={16} /> Pomiń
              </MenuButton>
            )}
            {!trainer && (
              <button type="button" className={`btn btn-ghost btn-sm ex-tool exnote-btn ${note ? 'has-note' : ''}`} aria-label={`${note ? 'Twoja notatka' : 'Dodaj notatkę'}: ${e.name}`} title="Twoja notatka do ćwiczenia (np. ustawienie maszyny)" onClick={() => setNoteFor(k)}>
                <Icon name="edit" size={16} /> Notatka
              </button>
            )}
            {!trainer && <RefComment clientId={client.id} sessionId={run.editSessionId} exIndex={k} />}
            {!e.cardio && !e.timed && e.sets.some((x) => !x.done) && (
              <button type="button" className="btn btn-ghost btn-sm ex-tool" aria-label={`Licz kamerą: ${e.name}`} title="Kamera liczy powtórzenia albo mierzy prędkość sztangi" onClick={() => setCamFor({ k, i: [e.sets.findIndex((x) => !x.done && !x.warmup), e.sets.findIndex((x) => !x.done)].find((x) => x >= 0) ?? 0 })}>
                <Icon name="eye" size={16} /> Licz kamerą
              </button>
            )}
            {cam && (
              <span className={`ex-cam ex-tool ${e.sets.some((x) => x.video) ? 'has-video' : ''}`}>
                <SetVideoButton clientId={client.id} video={e.sets[camAt]?.video} title={`${e.name} · nagranie techniki`} onChange={(video) => setSet(k, camAt, { video })} />
              </span>
            )}
            {bare && !e.cardio && (
              <button type="button" className="btn btn-ghost btn-sm ex-tool ex-kg-on" aria-label={`Dodaj ciężar (kg): ${e.name}`} onClick={() => setKgOn((o) => new Set([...o, k]))}>
                <Icon name="plus" size={16} /> kg
              </button>
            )}
            {trainer && !e.cardio && !e.sets.some((x) => x.done) && (
              <button type="button" className="btn btn-ghost btn-sm ex-tool ex-tool-swap" aria-label={`Zamień ćwiczenie: ${e.name}`} onClick={() => setSwapFor(k)}>
                <Icon name="repeat" size={16} /> Zamień
              </button>
            )}
            {!trainer && alts.length > 0 && (
              <MenuButton label={`Zamiennik: ${e.name}`} title="Zamiennik na ten trening" className="btn btn-ghost btn-sm ex-tool" items={alts.map((a) => ({ text: a, hint: 'tylko na ten trening', run: () => swapEx(k, a) }))}>
                <Icon name="repeat" size={16} /> {trainer ? 'Zamień' : 'Zamiennik'}
              </MenuButton>
            )}
            {lib?.cues ? (
              <button type="button" className={`btn btn-ghost btn-sm ex-tool${cuesOpen.has(k) ? ' is-on' : ''}`} aria-expanded={cuesOpen.has(k)} onClick={() => setCuesOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; })}>
                ⓘ Jak wykonać
              </button>
            ) : isUploadedFilm(e.video) ? (
              <OwnFilmButton film={e.video!} name={e.name} className="btn btn-ghost btn-sm ex-tool" />
            ) : safeUrl(e.video) ? (
              <a className="btn btn-ghost btn-sm ex-tool" href={safeUrl(e.video)} target="_blank" rel="noreferrer">
                <Icon name="play" size={16} /> Jak wykonać
              </a>
            ) : (
              !trainer && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm ex-tool"
                  onClick={async () => {
                    if (!(await ask(`Nie ma jeszcze filmu do „${e.name}”. Wysłać trenerowi pytanie o technikę? Odpisze w czacie, a Ty rób ostrożnie, z lżejszym ciężarem.`, { confirm: 'Zapytaj trenera', danger: false }))) return;
                    if (await sendClientNote(client.id, `Pytanie o technikę: „${e.name}” (trening „${run.name}”). Jak to poprawnie wykonać?`)) toast('Wysłane. Trener odpisze w zakładce Trener.');
                  }}
                >
                  ⓘ Jak wykonać
                </button>
              )
            )}
          </div>
        )}
        {lib?.cues && cuesOpen.has(k) && (
          <div className="ex-cues" role="note">
            <p className="pre small">{lib.cues}</p>
            {isUploadedFilm(e.video) && <OwnFilmButton film={e.video!} name={e.name} className="btn btn-ghost btn-sm" />}
            {safeUrl(e.video) && (
              <a className="btn btn-ghost btn-sm" href={safeUrl(e.video)} target="_blank" rel="noreferrer">
                <Icon name="play" size={16} /> Film
              </a>
            )}
          </div>
        )}
        {/* typ ćwiczenia (cardio / na czas / na stronę) schowany — na wierzchu tylko włączone; podopieczny go nie zmienia */}
        {trainer && !optsOpen.has(k) && !e.sets.some((x) => x.done) && (
          <button type="button" className="link small ex-opts-btn" onClick={() => setOptsOpen((o) => new Set([...o, k]))}>
            <Icon name="settings" size={14} /> Typ ćwiczenia
          </button>
        )}
        {trainer && (optsOpen.has(k) || e.cardio) && !e.sets.some((x) => x.done) && (
          <button
            type="button"
            className={`side-toggle ${e.cardio ? 'on' : ''}`}
            aria-pressed={!!e.cardio}
            onClick={() =>
              update((r) => {
                const x = r.ex[k];
                x.cardio = !x.cardio || undefined;
                x.perSide = undefined;
                x.sets = x.sets.map((st) => ({ ...st, unit: x.cardio ? 'min' : undefined, load: x.cardio ? '' : st.load, sug: '' }));
              })
            }
            title="Cardio: czas, dystans i tętno zamiast powtórzeń i ciężaru"
          >
            <Icon name="heart" size={14} /> {e.cardio ? 'Cardio: min / km / tętno' : 'Cardio?'}
          </button>
        )}
        {!e.cardio && !e.timed && ((trainer && optsOpen.has(k)) || !!loadPerOf(e)) && <LoadPerToggle value={loadPerOf(e)} onChange={(v) => update((r) => void (r.ex[k].loadPer = v))} />}
        {trainer && !e.cardio && (optsOpen.has(k) || e.timed) && !e.sets.some((x) => x.done) && (
          <button
            type="button"
            className={`side-toggle ${e.timed ? 'on' : ''}`}
            aria-pressed={!!e.timed}
            onClick={() =>
              update((r) => {
                const x = r.ex[k];
                x.timed = !x.timed || undefined;
                // na czas: sekundy w miejscu powtórzeń (wpisane liczby zostają)
                x.sets = x.sets.map((st) => ({ ...st, unit: x.timed ? 's' : undefined, reps: x.timed ? st.reps : st.reps.replace(/\s*s$/i, ''), sug: x.timed ? '' : st.sug }));
              })
            }
            title="Ćwiczenie na czas (deska, wall sit, zwis): wpisujesz sekundy zamiast powtórzeń"
          >
            <Icon name="timer" size={14} /> {e.timed ? 'Na czas: sekundy zamiast powtórzeń' : 'Na czas?'}
          </button>
        )}
        {trainer && !e.cardio && (optsOpen.has(k) || e.perSide) && (
        <button
          type="button"
          className={`side-toggle ${e.perSide ? 'on' : ''}`}
          aria-pressed={!!e.perSide}
          onClick={() => update((r) => void (r.ex[k].perSide = !r.ex[k].perSide || undefined))}
          title="Ćwiczenie na jedną stronę: wpisuj powtórzenia na każdą stronę"
        >
          ↔ {e.perSide ? (e.sets.some((x) => x.unit) ? 'Na każdą stronę: czas na stronę' : 'Na każdą stronę: powt. na stronę') : 'Na stronę? (np. 8 na lewą i 8 na prawą)'}
        </button>
        )}
      </div>
    );
  };

  /** Pojedyncze ćwiczenie: serie po kolei, z nagłówkami bloków serii. */
  const single = (k: number) => {
    const e = run.ex[k];
    let n = 0;
    const s0 = e.sets[0];
    const g0 = s0 && s0.first && (!s0.warmup || e.cardio) && s0.gdesc ? s0 : null;
    return (
      <>
        {header(k, undefined, e.rest)}
        {trainer && !e.cardio && (
          <button className="link small" onClick={() => addWarmup(k)}>
            + seria wstępna
          </button>
        )}
        {/* nagłówek pierwszej grupy serii („Robocze 4 × 5”) nad etykietami kolumn — etykiety tuż nad polami */}
        {g0 && (
          <div className="ghead ghead-top">
            <b>{g0.gdesc}</b>
            {g0.rest && <span className="muted small">przerwa {fmtRest(g0.rest)}</span>}
          </div>
        )}
        {e.cardio ? (
          <div className="sgrid sgrid-head cardio">
            <span />
            <span>czas</span>
            <span>km</span>
            <span>tętno</span>
            <span title="RPE: jak ciężki był odcinek, 1–10">RPE<Term id="rpe" /></span>
            <span />
          </div>
        ) : (
          <div className={`sgrid sgrid-head ${noLoad(k) ? 'noload' : e.perSide && !sidesWide(e) ? 'sides' : ''}`}>
            <span />
            <span className={sidesWide(e) ? 'wide' : undefined}>{repsHead(e)}</span>
            {!sidesWide(e) && !noLoad(k) && <span>{kgHead(e)}</span>}
            <span title="RPE: jak ciężka była seria, 1–10 (10 = nie dało się zrobić ani jednego powtórzenia więcej)">RPE<Term id="rpe" /></span>
            {!noLoad(k) && <span />}
            <span />
          </div>
        )}
        {e.sets.map((s, i) => {
          const cool = s.label === 'Schłodzenie' || s.label === 'Przerwa';
          if (!s.warmup && !cool) n++;
          return (
            <div key={i}>
              {s.first && (!s.warmup || e.cardio) && s.gdesc && !(i === 0 && g0) && (
                <div className="ghead">
                  <b>{s.gdesc}</b>
                  {s.rest && <span className="muted small">przerwa {fmtRest(s.rest)}</span>}
                </div>
              )}
              {setRow(k, i, s.warmup ? (e.cardio ? 'R' : 'W') : s.label === 'Przerwa' ? 'P' : cool ? 'S' : String(n))}
            </div>
          );
        })}
      </>
    );
  };

  /** Blok (superseria / obwód): serie ułożone rundami — A1, A2, A3, przerwa, kolejna runda. */
  const superset = (ks: number[]) => {
    const work = ks.map((k) => run.ex[k].sets.map((s, i) => ({ s, i })).filter((x) => !x.s.warmup));
    const warm = ks.flatMap((k) => run.ex[k].sets.map((s, i) => ({ k, s, i })).filter((x) => x.s.warmup));
    const rounds = Math.max(...work.map((w) => w.length));
    const lastRest = run.ex[ks[ks.length - 1]].rest;
    const cur = nextBlockSet(run, ks);
    // runda zamknięta: następna seria to pierwsze ćwiczenie bloku w kolejnej rundzie
    const newRound = !!cur && cur.round > 0 && ks.indexOf(cur.k) === 0;
    // kolumna kg znika tylko, gdy żadne ćwiczenie bloku nie ma ciężaru (jedna siatka dla całego bloku)
    const bare = ks.every((k) => noLoad(k));
    return (
      <>
        <div className="block-head">
          <span className="eyebrow">{ks.length === 2 ? 'Superseria' : 'Obwód'} · {ks.length} {plural(ks.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')} na zmianę<Term id="superseria" /></span>
          <span className="muted small">przerwa po rundzie {lastRest || '2:00'}</span>
        </div>
        {ks.map((k) => header(k, bare))}
        <div className={`sgrid sgrid-head ${bare ? 'noload' : ''}`}>
          <span />
          <span>{ks.some((k) => run.ex[k].timed || run.ex[k].cardio) ? 'powt./czas' : 'powt.'}</span>
          {!bare && <span>kg</span>}
          <span title="RPE: jak ciężka była seria, 1–10 (10 = nie dało się zrobić ani jednego powtórzenia więcej)">RPE<Term id="rpe" /></span>
          {!bare && <span />}
          <span />
        </div>
        {warm.length > 0 && warm.map(({ k, i }) => setRow(k, i, 'W', `${run.ex[k].label}·W`, bare))}
        {Array.from({ length: rounds }, (_, r) => (
          <div key={r} className={`round ${cur && cur.round === r ? 'cur' : ''}`}>
            <div className="round-label">
              Runda {r + 1} z {rounds}
            </div>
            {ks.map((k, j) => (work[j][r] ? setRow(k, work[j][r].i, String(r + 1), run.ex[k].label, bare) : null))}
          </div>
        ))}
        {hintNext != null && block.includes(hintNext) && (
          <div className="sughint next-hint">
            {newRound && cur
              ? `Runda ${cur.round + 1} z ${cur.rounds}. Po przerwie ${run.ex[hintNext].label} · ${run.ex[hintNext].name}`
              : `Teraz ${run.ex[hintNext].label} · ${run.ex[hintNext].name}, ${rest ? 'po krótkiej przerwie' : 'bez przerwy'}`}
          </div>
        )}
      </>
    );
  };

  /** „Przerwij, bo boli”: wiadomość do trenera od razu; potem zakończenie (zapis częściowy) albo pominięcie ćwiczenia. */
  const reportPain = (k: number, level: number, spots: PainSpot[], mode: 'stop' | 'skip' | 'go') => {
    const stop = mode === 'stop';
    const e = run.ex[k];
    if (!e) return;
    const clean = cleanPainMap(spots);
    const ps = { level, spots: clean, exName: e.name, exIndex: k, stop };
    setPainStop(ps);
    setPainFor(null);
    if (!run.editSessionId) painSidRef.current ??= uid();
    const sid = run.editSessionId ?? painSidRef.current ?? undefined;
    const where = painSummary(clean);
    void sendClientMessage(client.id, `Ból ${level}/10${where ? ` (${where})` : ''} przy „${e.name}”. ${stop ? 'Przerywam trening' : mode === 'go' ? 'Ćwiczę dalej' : 'Pomijam to ćwiczenie i ćwiczę dalej'}.`, {
      sessionId: sid,
      ref: { sessionId: sid, exIndex: k, exName: e.name, workout: run.name, date: run.date },
    });
    if (stop) {
      setRest(null);
      setHold(null);
      showFinish(ps);
      return;
    }
    setPainAck({ level, skipped: mode === 'skip' });
    if (mode === 'go') return;
    // pomiń: dalej od następnego bloku z niezaliczonymi seriami
    const kb = blocks.findIndex((b) => b.includes(k));
    const nb = blocks.findIndex((b, j) => j > kb && b.some((x) => run.ex[x].sets.some((st) => !st.done)));
    if (nb >= 0) go(nb);
    else toast('To było ostatnie ćwiczenie. Zakończ trening, kiedy chcesz.');
  };
  /** Trener pomija ćwiczenie: powód trafia do notatki ćwiczenia (zapis treningu), dalej następny blok. */
  const skipEx = (k: number, why: string) => {
    const name = run.ex[k].name;
    const kb = blocks.findIndex((b) => b.includes(k));
    const nb = blocks.findIndex((b, j) => j > kb && b.some((x) => run.ex[x].sets.some((st) => !st.done)));
    // jedna zmiana: notatka i przejście dalej (osobne go() nadpisałoby notatkę starą wersją)
    update((r) => {
      const x = r.ex[k];
      x.notes = [x.notes, `Pominięte: ${why.toLowerCase()}`].filter(Boolean).join('. ');
      if (nb >= 0) r.idx = blocks[nb][0];
    });
    toast(`„${name}” pominięte (${why.toLowerCase()}).`);
    if (nb >= 0) {
      setHintNext(null);
      setNextSet(null);
      window.scrollTo(0, 0);
    }
  };
  /** Trening do tabeli zbiorczej: puste kg przy ćwiczeniu z ciężarem uzupełnione jak przy zaliczaniu serii (ostatni wynik). */
  const bulkBase = (): Run => ({
    ...run,
    ex: run.ex.map((e, k) => {
      if (e.cardio || noLoad(k)) return e;
      const prev = lastOf(e.name);
      return {
        ...e,
        sets: e.sets.map((x, i) => {
          if (x.done || x.warmup || x.unit || x.load.trim()) return x;
          const wi = workIndex(e.sets, i);
          const kg = (wi != null ? prev[wi]?.load : undefined) ?? prev.find((p) => p.load != null)?.load;
          return kg ? { ...x, load: String(kg).replace('.', ',') } : x;
        }),
      };
    }),
  });
  /** Powrót z podsumowania do ćwiczeń: przerwanie z bólu staje się zwykłym zgłoszeniem (trening trwa dalej). */
  const closeFinish = () => {
    setFinish(null);
    if (painStop?.stop) setPainStop({ ...painStop, stop: false });
  };
  /** Ćwiczenie, którego dotyczy zgłoszenie bólu: pierwsze z niezaliczoną serią w bieżącym bloku. */
  const painDefault = () => block.find((k) => run.ex[k].sets.some((x) => !x.done)) ?? block[0] ?? 0;

  /**
   * Trening na żywo na tablecie / laptopie (od ok. 1000 px, CSS): lewa kolumna to lista ćwiczeń z postępem
   * (stuknięcie przechodzi do ćwiczenia), prawa to kontekst podopiecznego. Na telefonie obie są ukryte.
   */
  const liveRail = () => {
    const work = run.ex.reduce((a, x) => a + x.sets.filter((st) => !st.warmup).length, 0);
    const workDone = run.ex.reduce((a, x) => a + x.sets.filter((st) => !st.warmup && st.done).length, 0);
    return (
      <aside className="live-rail" aria-label="Ćwiczenia treningu">
        <div className="live-rail-head">
          <b className="num">
            {workDone}/{work}
          </b>
          <span className="muted small">serii roboczych</span>
        </div>
        <ol className="live-rail-list">
          {blocks.map((b, j) => {
            const sets = b.flatMap((k) => run.ex[k].sets.filter((st) => !st.warmup));
            const d = sets.filter((st) => st.done).length;
            const all = sets.length > 0 && d === sets.length;
            return (
              <li key={j}>
                <button type="button" className={`live-rail-item ${j === bi ? 'cur' : ''} ${all ? 'done' : ''}`} aria-current={j === bi ? 'step' : undefined} onClick={() => go(j)}>
                  <span className="live-rail-name">
                    {b.map((k) => (
                      <span key={k}>
                        {run.ex[k].label && <span className="live-rail-label">{run.ex[k].label}</span>}
                        {run.ex[k].name}
                      </span>
                    ))}
                  </span>
                  <span className="live-rail-n num">
                    {all ? <Icon name="check" size={16} /> : null}
                    {d}/{sets.length}
                  </span>
                  <span className="live-rail-bar" aria-hidden="true">
                    <i style={{ width: `${sets.length ? (d / sets.length) * 100 : 0}%` }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </aside>
    );
  };
  const liveCtx = () => {
    const h = healthWithLimits(db.trainer_notes.find((n) => n.clientId === client.id));
    const injuries = (client.injuryLog ?? []).filter((x) => x.status !== 'wyleczony');
    const health = [h?.contraindications, h?.restrictions, h?.meds && `leki: ${h.meds}`].filter(Boolean) as string[];
    const past = history().filter((x) => x.date <= run.date).sort((a, b) => b.date.localeCompare(a.date));
    const pains = past.filter((x) => (x.pain ?? 0) > 0).slice(0, 3);
    const cur = block.map((k) => run.ex[k]).filter((x) => !x.cardio);
    return (
      <aside className={`live-ctx ${ctxOpen ? 'is-open' : ''}`} aria-label={`Kontekst: ${client.name}`}>
        <button type="button" className="btn btn-ghost btn-sm live-ctx-close" onClick={() => setCtxOpen(false)}>
          Zamknij
        </button>
        {(injuries.length > 0 || health.length > 0 || client.injuries) && (
          <section className="live-ctx-sec live-ctx-warn">
            <h3>Urazy i ograniczenia</h3>
            <ul>
              {injuries.map((x) => (
                <li key={x.id}>
                  <b>
                    {x.name}
                    {x.side ? ` (${x.side})` : ''}
                  </b>{' '}
                  <span className="muted">{x.status}</span>
                  {x.note && <span className="live-ctx-note">{x.note}</span>}
                </li>
              ))}
              {client.injuries && <li>{client.injuries}</li>}
              {health.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>
        )}
        {cur.map((e) => {
          const s = past.find((x) => x.exercises.some((y) => y.name.trim().toLowerCase() === e.name.trim().toLowerCase() && !y.cardio));
          const logs = lastOf(e.name);
          const note = exNoteFor(client.exNotes, e.name, akaOf(e.name));
          return (
            <section key={e.name} className="live-ctx-sec">
              <h3>
                Ostatnio: {e.name}
                {s && <span className="muted small"> {fmtDay(s.date)}</span>}
              </h3>
              {logs.length ? (
                <ol className="live-ctx-sets">
                  {logs.map((l, j) => (
                    <li key={j} className="num">
                      <span className="live-ctx-sn">{j + 1}</span>
                      <b>{fmtLast(l) ?? ''}</b>
                      {l.rpe != null && (
                        <span className="live-ctx-rpe" data-rpe={rpeLevel(l.rpe) ?? undefined}>
                          {rpeLevel(l.rpe) && <span className="rpe-cue" aria-hidden="true" />}@{String(l.rpe).replace('.', ',')}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted small">Pierwszy raz.</p>
              )}
              {note && <p className="live-ctx-note">Notatka podopiecznego: {note.text}</p>}
            </section>
          );
        })}
        {(pains.length > 0 || painStop) && (
          <section className="live-ctx-sec">
            <h3>Zgłoszony ból</h3>
            <ul>
              {painStop && (
                <li>
                  <b className="num">{painStop.level}/10</b> <span className="muted">dziś, {painStop.exName}</span>
                  {painStop.spots.length ? <span className="live-ctx-note">{painSummary(painStop.spots)}</span> : null}
                </li>
              )}
              {pains.map((x) => (
                <li key={x.id}>
                  <b className="num">{x.pain}/10</b> <span className="muted">{fmtDay(x.date)}</span>
                  {x.painMap?.length ? <span className="live-ctx-note">{painSummary(x.painMap)}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        )}
        {client.notes && (
          <section className="live-ctx-sec">
            <h3>Notatki</h3>
            <p className="live-ctx-note">{client.notes}</p>
          </section>
        )}
      </aside>
    );
  };

  const pinnedNote = trainer ? db.trainer_notes.find((n) => n.clientId === client.id)?.pinned : undefined;
  cmdRef.current = (c) => {
    if (coachDone || finish) return;
    if (c.cmd === 'done' && run.ex[c.k]?.sets[c.i]) void onDone(c.k, c.i);
    else if (c.cmd === 'set' && run.ex[c.k]?.sets[c.i]) setSet(c.k, c.i, c.patch);
    else if (c.cmd === 'rest') setRest(c.rest);
    else if (c.cmd === 'add') quickAdd(c.pick, c.where);
    else if (c.cmd === 'idx' && run.ex[c.k] && run.idx !== c.k) {
      setHintNext(null);
      setNextSet(null);
      update((r) => void (r.idx = c.k));
    }
  };
  /** Szybkie dodanie spoza planu: serie jak ostatnio, na koniec albo zaraz po bieżącym ćwiczeniu; trener zostaje przy tym, co robi. */
  const quickAdd = (pick: { name: string; recent?: import('../lib/liveCoach').RecentEx }, where: 'end' | 'after') => {
    const lib = libOf(pick.name);
    const ex = { ...quickExercise(pick.name, pick.recent), video: lib?.video, ...(lib?.perSide ? { perSide: true } : {}) };
    const first = run.ex.length === 0;
    setRun(insertExercise(run, ex, insertIndex(blocks, run.idx, where, run.ex.length)));
    setAdding(false);
    toast(`Dodano: ${pick.name}${first ? '' : where === 'after' ? ' (po tym ćwiczeniu)' : ' (na koniec)'}.`);
  };
  /** Zamiana ćwiczenia w locie; „na stałe” zmienia też nazwę w tej jednostce planu. */
  const swapPick = async (k: number, name: string, scope: 'today' | 'plan') => {
    const from = run.ex[k];
    setSwapFor(null);
    if (!from || name.trim().toLowerCase() === from.name.trim().toLowerCase()) return;
    swapEx(k, name);
    if (scope !== 'plan') return void toast(`Dziś zamiast „${from.name}”: ${name}. Plan bez zmian.`);
    const plan = db.plans.find((p) => p.id === run.planId);
    const next = plan ? swapInPlan(plan, run.workoutId, { planExId: from.planExId, name: from.name }, name) : null;
    if (!next) return void toast('Zamienione na dziś. W planie nie znaleziono tego ćwiczenia, więc plan zostaje bez zmian.');
    await apply(savePlan(db, next), `W planie na stałe: ${name} zamiast „${from.name}”.`);
  };

  if (coachDone)
    return (
      <div className="player">
        <TrainerDone info={coachDone} onDone={onSaved} />
      </div>
    );
  if (doneInfo)
    return (
      <div className="player">
        <WorkoutDone info={doneInfo} onDone={onSaved} />
      </div>
    );

  if (run.unwell && !trainer)
    return (
      <div className="player">
        <UnwellScreen
          run={run}
          done={run.ex.filter(marksOf).length}
          total={run.ex.length}
          saving={saving}
          onBetter={() => update((r) => void (r.unwell = { ...r.unwell!, step: 'end' }))}
          onBack={() => update((r) => void delete r.unwell)}
          onSave={(note) => void saveUnwell(note)}
        />
      </div>
    );

  // podopieczny: „+ Dodaj ćwiczenie” na wierzchu tylko w treningu własnym; w treningu z planu — w menu „Więcej”
  const addInline = trainer || !run.planId;
  // podopieczny: jedno ćwiczenie na ekranie (poprawki zapisanego treningu i trener zostają przy tabeli serii)
  const focus = !trainer && !editing && view === 'focus' && block.length > 0;
  // cardio (czas, dystans, tętno) nie mieści się w dużych liczbach: dotychczasowe wiersze w ramie widoku
  const classicBlock = focus && block.some((k) => run.ex[k].cardio);
  const finishLabel = editing ? 'Zapisz zmiany' : workLeft > 0 ? `Zakończ trening (jeszcze ${workLeft} ${plural(workLeft, 'seria', 'serie', 'serii')})` : 'Zakończ trening';
  const cancelRun = async () => {
    const n = run.ex.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
    const msg = editing
      ? 'Anulować poprawki? Zapisany trening zostanie bez zmian.'
      : `Anulować ten trening? ${n ? `Zaliczone serie (${n}) i nagrania nie zostaną zapisane.` : 'Nic nie zostanie zapisane.'}`;
    if (await ask(msg, { confirm: editing ? 'Anuluj poprawki' : 'Anuluj trening', danger: true, cancel: editing ? 'Wróć do poprawek' : 'Wróć do treningu' })) {
      dropDrafts();
      onCancel?.();
    }
  };

  return (
    <div className={`player fade ${trainer ? 'player-live' : ''} ${focus ? 'player-focus' : ''} ${focus && !classicBlock ? 'pf-own-rest' : ''}`} onPointerDownCapture={primeRestAudio}>
      {trainer && liveRail()}
      <div className="live-center">
      {trainer && !onBack &&
        (() => {
          // telefon / tablet: kontekst (urazy, ostatni ból, ostatnie wyniki) pod przyciskiem — na komputerze w prawej kolumnie
          const n = (client.injuryLog ?? []).filter((x) => x.status !== 'wyleczony').length + (client.injuries ? 1 : 0);
          const lastPain = history().filter((x) => (x.pain ?? 0) > 0).sort((a, b) => b.date.localeCompare(a.date))[0];
          return (
            <button type="button" className={`btn btn-sm live-ctx-chip ${n || lastPain ? 'warn' : ''}`} onClick={() => setCtxOpen(true)}>
              {n ? `⚠ Urazy (${n})` : 'Kontekst'}
              {lastPain ? ` · ból ${lastPain.pain}/10` : ''} · ostatnio
            </button>
          );
        })()}
      {trainer &&
        (() => {
          // trener prowadzi trening: przeciwwskazania i ograniczenia z wywiadu (podopieczny tego nie widzi)
          const h = healthWithLimits(db.trainer_notes.find((n) => n.clientId === client.id));
          const txt = [h?.contraindications, h?.restrictions, h?.meds && `leki: ${h.meds}`].filter(Boolean).join(' · ');
          return txt ? (
            <div className="coach-note health-bar" role="note">
              <span className="eyebrow">Uwaga z wywiadu</span>
              <p>{txt}</p>
            </div>
          ) : null;
        })()}
      {trainer && <PinnedBar pinned={pinnedNote} />}
      <div className={`between ${onBack ? 'live-top' : ''}`}>
        {onBack ? (
          <button className="btn btn-ghost btn-sm live-top-back" onClick={onBack} aria-label="Wróć do panelu (trening trwa)" title="Wróć do panelu (trening trwa)">
            <Icon name="chevL" size={16} /> <span className="live-top-who">{client.name.split(' ')[0]}</span>
          </button>
        ) : (
          <button className="btn btn-ghost btn-sm" onClick={onHome}>
            <Icon name="chevL" size={16} /> {homeLabel}
          </button>
        )}
        <span className="actions">
          {onBack &&
            (() => {
              const n = (client.injuryLog ?? []).filter((x) => x.status !== 'wyleczony').length + (client.injuries ? 1 : 0);
              return (
                <button type="button" className={`btn btn-sm live-ctx-chip live-ctx-mini ${n ? 'warn' : ''}`} onClick={() => setCtxOpen(true)} aria-label={n ? `Kontekst podopiecznego, urazy: ${n}` : 'Kontekst podopiecznego'}>
                  {n ? `⚠ ${n}` : 'Kontekst'}
                </button>
              );
            })()}
          {trainer && run.ex.length > 0 && (
            <button className="btn btn-secondary btn-sm live-layout-btn" onClick={() => setLayoutOpen(true)} aria-label="Układ treningu">
              <Icon name="edit" size={14} /> <span className="btn-txt">Układ</span>
            </button>
          )}
          {trainer && (
            <button className="btn btn-ghost btn-sm live-timer-btn" aria-label="Stoper trybów: EMOM, AMRAP, tabata, tempo" onClick={() => setTimerOpen(true)}>
              <Icon name="timer" size={16} /> <span className="btn-txt">Stoper</span>
            </button>
          )}
          {trainer && !editing && run.ex.length > 0 && workLeft > 0 && (
            <button type="button" className="btn btn-ghost btn-sm a7-short-btn" aria-label="Mało czasu: skróć dzisiejszy trening" onClick={() => setShortOpen(true)}>
              <Icon name="watch" size={16} /> <span className="btn-txt">Mało czasu</span>
            </button>
          )}
          {!trainer && !editing && (
            <button type="button" className="btn btn-ghost btn-sm a7-unwell-btn" onClick={openUnwell}>
              Źle się czuję
            </button>
          )}
          {!trainer && !editing && view === 'table' && block.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={() => setView('focus')}>
              Jedno ćwiczenie
            </button>
          )}
          {tempoEx && !trainer && (
            <button className="btn btn-ghost btn-sm" onClick={() => setTempoOpen(true)}>
              ◷ Tempo
            </button>
          )}
          <button className="btn btn-ghost btn-sm more-btn" aria-haspopup="dialog" aria-label="Więcej" onClick={() => setMoreOpen(true)}>
            <Icon name="more" size={20} /> <span className="btn-txt">Więcej</span>
          </button>
        </span>
      </div>
      <header className="player-head">
        <h1>{run.name}</h1>
        <p className="muted small">
          {[editing ? `Poprawki treningu z ${fmtDay(run.date)}` : run.date < todayISO() ? `Zaległy trening z ${fmtDay(run.date)}` : '', run.planName, run.weekName, `${workDone}/${workTotal} serii roboczych`].filter(Boolean).join(' · ')}
        </p>
        {cb && !cb.full && !editing && !run.cut && (
          <div className="comeback-bar" role="status">
            <Icon name="alert" size={18} />
            <span className="comeback-text">{cb.ill ? `${illnessText(cb.ill)}.` : comebackText(cb.c)}</span>
            <button
              type="button"
              className="link small comeback-full"
              onClick={() => {
                setRun(cb.ill ? restoreIllness(run, cb.ex) : restoreFull(run, cb.orig));
                storeCb({ ...cb, full: true });
                toast(cb.ill ? 'Cały trening z planu.' : 'Pełne ciężary z planu.');
              }}
            >
              {cb.ill ? 'Zrób cały trening' : 'Użyj pełnych ciężarów'}
            </button>
          </div>
        )}
        {!editing && <CycleHint client={client} trainer={trainer} />}
        {/* instrukcja tylko przy pierwszych treningach — potem pod „?” w menu Więcej */}
        {!trainer && doneSets === 0 && showRunHelp(sessionsOf(db, client.id).filter((x) => x.id !== run.editSessionId).length) && <p className="muted small rpe-legend">{helpText}</p>}
      </header>
      {run.warm && <WarmupBlockCard warm={run.warm} onChange={(warm) => setRun({ ...run, warm })} />}
      {/* postęp: segmenty i „Ćwiczenie 1 z 5” w jednym rzędzie */}
      {!trainer && <RunProgressBar run={run} blocks={blocks} bi={bi} onGo={go} blockName={blockName} />}
      {trainer && (
      <div className="r7-progress">
      <div className="segs">
        {blocks.map((b, i) => (
          <button
            key={i}
            aria-label={`${i + 1}: ${blockName(b)}${b.every((k) => run.ex[k].sets.every((s) => s.done)) ? ', zaliczone' : ''}`}
            aria-current={i === bi ? 'step' : undefined}
            className={b.every((k) => run.ex[k].sets.every((s) => s.done)) ? 'on' : i === bi ? 'cur' : ''}
            onClick={() => go(i)}
          />
        ))}
      </div>
      {blocks.length > 0 && (
        <div className="muted small upper">
          {block.length > 1 ? 'Blok' : 'Ćwiczenie'} {bi + 1} z {blocks.length}
        </div>
      )}
      </div>
      )}
      {run.cut && !editing && (
        <div className="a7-note" role="status">
          <span>
            Skrócony do {run.cut.min} min, tylko dziś.
            {cutMark(run)!.dropped.length ? ` Odpadło: ${cutMark(run)!.dropped.join(', ')}.` : ''}
          </span>
          {trainer && (
            <button type="button" className="link small" onClick={() => { setNextSet(null); setHintNext(null); setRun(restoreCut(run)); }}>
              Cofnij
            </button>
          )}
        </div>
      )}
      {run.short && !editing && (
        <div className="a7-note">
          <span>Krótka wersja: {run.ex.filter((e) => e.planExId).length} z {run.short.of} ćwiczeń. Też się liczy do tygodnia.</span>
        </div>
      )}
      {trainer && !editing && bulkSets(run) > 0 && (
        <div className="a7-note" role="status">
          <span>
            Zapis zbiorczy: {bulkSets(run)} {plural(bulkSets(run), 'seria', 'serie', 'serii')}.
          </span>
          <button type="button" className="link small" onClick={() => setRun(undoBulk(run))}>
            Cofnij
          </button>
        </div>
      )}
      {blocks.length === 0 && <p className="muted">Dodaj pierwsze ćwiczenie przyciskiem poniżej.</p>}

      {focus && (
        <PlayerFocus
          run={run}
          blocks={blocks}
          bi={bi}
          block={block}
          nextSet={nextSet}
          rest={hold ? null : rest}
          setRest={setRest}
          lastOf={lastOf}
          noLoad={noLoad}
          setSet={setSet}
          onDone={onDone}
          go={go}
          onAll={() => setAllOpen(true)}
          onHelp={setHelpFor}
          onAsk={(k, i) => {
            // pytanie trafia do rozmowy z odnośnikiem do tego treningu (id zarezerwowane jak przy zgłoszeniu bólu)
            if (!run.editSessionId) painSidRef.current ??= uid();
            keepPain();
            setAskFor({ k, i });
          }}
          onCant={setCantFor}
          onPlates={(kg, title) => setPlates({ kg, title })}
          onHold={holdFor}
          onAddSet={() => addSet(block)}
          onFinish={() => void openFinish()}
          marks={!trainer && !editing}
          finishLabel={editing ? 'Zapisz zmiany' : 'Zakończ trening'}
          renderRpe={(k, i) => {
            const st = run.ex[k].sets[i];
            return <RpeField value={commaNum(st.rpe)} target={st.tRpe} placeholder={commaNum(st.tRpe) || (simple.on ? '1–10' : 'RPE')} onChange={(v) => setSet(k, i, { rpe: v })} label={`RPE, ${run.ex[k].name}`} />;
          }}
          simple={simple}
          covered={!!prBanner?.story}
          mayRecord={(k, i) => {
            const ex = run.ex[k];
            const s = ex.sets[i];
            if (s.warmup || s.unit || ex.timed || ex.cardio || !s.load.trim() || s.reps.includes('+')) return false;
            return !!checkRecord(history(), ex.name, ex.sets.slice(0, i).filter((x) => !x.warmup && !x.unit && !x.reps.includes('+')), s);
          }}
          classic={classicBlock ? (block.length === 1 ? single(block[0]) : superset(block)) : undefined}
        />
      )}
      {!focus && block.length > 0 && (
        <section className="acard">
          {block.length === 1 ? single(block[0]) : superset(block)}
          <div className="between">
            <button className="link small" onClick={() => addSet(block)}>
              {block.length > 1 ? '+ runda' : '+ seria'}
            </button>
            {trainer && block.some((k) => run.ex[k].sets.length > 1) && (
              <button className="link small muted" onClick={() => removeSet(block)}>
                − usuń ostatnią
              </button>
            )}
          </div>
          {!trainer && (
            <button type="button" className="link small pain-stop-link" onClick={() => setPainFor(painDefault())}>
              Coś boli? Daj znać
            </button>
          )}
        </section>
      )}

      {trainer && !last && blocks[bi + 1] && <NextUpBar block={blocks[bi + 1].map((k) => run.ex[k])} onGo={() => go(bi + 1)} />}

      {run.ex.length === 0 && !adding && <p className="muted">Ten trening nie ma jeszcze ćwiczeń.</p>}
      {adding && trainer && (
        <QuickAdd sessions={history()} library={db.library} inRun={run.ex.map((e) => e.name)} before={run.date} canAfter={run.ex.length > 0 && !last} onAdd={quickAdd} />
      )}
      {adding ? (
        <AddExercise
          onCancel={run.ex.length ? () => setAdding(false) : undefined}
          canLink={run.ex.length > 0}
          onAdd={(name, sets, reps, load, linked, timed) => {
            const next = appendExercise(run, adHocExercise(name, sets, reps, load, '2:00', !!timed));
            setRun(linked ? toggleLink(next, next.ex.length - 1) : next);
            setAdding(false);
            window.scrollTo(0, 0);
          }}
          profile={client.run}
          dob={client.dob}
          onTemplate={(e) => {
            setRun(appendExercise(run, buildRunExercise(e, sessionsOf(db, client.id), undefined, client.tests)));
            setAdding(false);
            window.scrollTo(0, 0);
          }}
          onCardio={(name, bouts, minutes, km) => {
            setRun(appendExercise(run, adHocCardio(name, bouts, minutes, km)));
            setAdding(false);
            window.scrollTo(0, 0);
          }}
        />
      ) : (
        addInline && !focus && (
          <button className="btn btn-ghost btn-block add-ex" onClick={() => setAdding(true)}>
            + Dodaj ćwiczenie
          </button>
        )
      )}

      {trainer && !editing && workLeft > 0 && !adding && (
        <div className="a7-foot-acts">
          <button type="button" className="btn btn-secondary a7-foot-short" onClick={() => setShortOpen(true)}>
            <Icon name="watch" size={16} /> Mało czasu
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setBulkOpen(true)}>
            <Icon name="check" size={16} /> Wszystko zgodnie z planem
          </button>
        </div>
      )}
      {!trainer && !focus && !last && blocks[bi + 1] && (
        <div className="acard nextup">
          <span className="muted small">Dalej</span> {blockName(blocks[bi + 1])}
        </div>
      )}
      {!trainer && !editing && !focus && doneSets > 0 && <SendMarkButton where="phone" sub={`${doneSets} ${plural(doneSets, 'seria', 'serie', 'serii')}, pójdą do trenera po zakończeniu`} />}
      {!focus && !last && (
        <button className="btn btn-ghost btn-block finish-early" onClick={() => void openFinish()}>
          {editing ? 'Zapisz zmiany' : workLeft > 0 ? `Zakończ trening (jeszcze ${workLeft} ${plural(workLeft, 'seria', 'serie', 'serii')})` : 'Zakończ trening'}
        </button>
      )}
      {!focus && onCancel && (
        // anulowanie: mały link z potwierdzeniem — nie konkuruje z „Zakończ”
        <button type="button" className="link small btn-danger-text cancel-run" onClick={() => void cancelRun()}>
          {editing ? 'Anuluj poprawki' : 'Anuluj trening'}
        </button>
      )}

      {/* przyklejone do dołu ekranu: poprzednie / następne ćwiczenie, na ostatnim — zakończenie */}
      {!focus && (
      <nav className="navrow pnav" aria-label="Ćwiczenia">
        <button className="btn btn-ghost pnav-prev" disabled={bi === 0} aria-label="Poprzednie ćwiczenie" onClick={() => go(bi - 1)}>
          <Icon name="chevL" size={20} />
        </button>
        {last ? (
          <button className="btn btn-primary btn-lg" onClick={() => void openFinish()}>
            {editing ? 'Zapisz zmiany' : 'Zakończ trening'}
          </button>
        ) : (
          <button className="btn btn-primary btn-lg" onClick={() => go(bi + 1)}>
            Następne ćwiczenie
          </button>
        )}
      </nav>
      )}
      {allOpen && (
        <WholeWorkoutSheet
          run={run}
          blocks={blocks}
          bi={bi}
          onGo={(j) => {
            setAllOpen(false);
            go(j);
          }}
          onClose={() => setAllOpen(false)}
          onTable={() => {
            setAllOpen(false);
            setView('table');
          }}
          onFinish={() => {
            setAllOpen(false);
            void openFinish();
          }}
          finishLabel={finishLabel}
          onCancel={
            onCancel
              ? () => {
                  setAllOpen(false);
                  void cancelRun();
                }
              : undefined
          }
          cancelLabel={editing ? 'Anuluj poprawki' : 'Anuluj trening'}
          onAdd={
            addInline
              ? () => {
                  setAllOpen(false);
                  setAdding(true);
                  setTimeout(() => document.querySelector('.add-form')?.scrollIntoView({ behavior: smoothScroll() }), 50);
                }
              : undefined
          }
        />
      )}
      {helpFor != null && run.ex[helpFor] && (
        <ExHelpSheet
          name={run.ex[helpFor].name}
          video={run.ex[helpFor].video ?? libOf(run.ex[helpFor].name)?.video}
          cues={libOf(run.ex[helpFor].name)?.cues}
          planNote={run.ex[helpFor].notes}
          myNote={exNoteFor(client.exNotes, run.ex[helpFor].name, akaOf(run.ex[helpFor].name))?.text}
          onClose={() => setHelpFor(null)}
          onEditNote={() => {
            const k = helpFor;
            setHelpFor(null);
            setNoteFor(k);
          }}
          onAsk={() => {
            const k = helpFor;
            setHelpFor(null);
            if (!run.editSessionId) painSidRef.current ??= uid();
            keepPain();
            setAskFor({ k, i: Math.max(0, run.ex[k].sets.findIndex((x) => !x.done)) });
          }}
        />
      )}
      {askFor && run.ex[askFor.k] && (
        <AskTrainerSheet
          client={client}
          msgRef={{ sessionId: run.editSessionId ?? painSidRef.current ?? undefined, exIndex: askFor.k, exName: run.ex[askFor.k].name, workout: run.name, date: run.date }}
          setInfo={(() => {
            const e = run.ex[askFor.k];
            const st = e.sets[askFor.i];
            if (!st) return '';
            const n = st.warmup ? 'rozgrzewka' : `seria ${e.sets.slice(0, askFor.i + 1).filter((x) => !x.warmup).length} z ${e.sets.filter((x) => !x.warmup).length}`;
            return [n, setTargetText(st, noLoad(askFor.k))].filter(Boolean).join(' · ');
          })()}
          onClose={() => setAskFor(null)}
        />
      )}
      {cantFor != null && run.ex[cantFor] && (
        <ExCantSheet
          name={run.ex[cantFor].name}
          lighter={lighterOf(cantFor)}
          alts={run.ex[cantFor].sets.some((x) => x.done) ? [] : (libOf(run.ex[cantFor].name)?.alts ?? [])}
          onLighter={() => {
            makeLighter(cantFor);
            setCantFor(null);
          }}
          onSwap={(a) => {
            swapEx(cantFor, a);
            setCantFor(null);
          }}
          onSkip={() => {
            const k = cantFor;
            setCantFor(null);
            skipEx(k, 'Nie dam rady');
          }}
          onPain={() => {
            const k = cantFor;
            setCantFor(null);
            setPainFor(k);
          }}
          onClose={() => setCantFor(null)}
        />
      )}

      {shortOpen && (
        <ShortTimeSheet
          name={client.name}
          run={run}
          visit={db.appointments.find((a) => a.id === appointmentId) ?? db.appointments.find((a) => a.clientId === client.id && a.date === run.date && !a.kind && a.status !== 'cancel')}
          stars={new Set((db.plans.find((p) => p.id === run.planId)?.weeks.flatMap((w) => w.workouts).find((k) => k.id === run.workoutId)?.exercises ?? []).filter((e) => e.star).map((e) => e.id))}
          onApply={(next) => {
            setShortOpen(false);
            setNextSet(null);
            setHintNext(null);
            setRun(next);
            window.scrollTo(0, 0);
            toast(next.cut ? `Skrócone do ${next.cut.min} min. Plan na kolejne tygodnie bez zmian.` : 'Pełny trening, bez skracania.');
          }}
          onClose={() => setShortOpen(false)}
        />
      )}
      {bulkOpen && (
        <BulkSaveSheet
          run={bulkBase()}
          title={[client.name, run.name].filter(Boolean).join(', ')}
          onSave={(next) => {
            setBulkOpen(false);
            setRest(null);
            setHold(null);
            setNextSet(null);
            setHintNext(null);
            setRun(next);
            showFinish();
          }}
          onClose={() => setBulkOpen(false)}
        />
      )}

      {moreOpen && (
        <Sheet label="Więcej" onClose={() => setMoreOpen(false)}>
          <h2>Więcej</h2>
          <div className="more-list">
            {onBack && (
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => {
                  setMoreOpen(false);
                  onHome();
                }}
              >
                {homeLabel}
              </button>
            )}
            {!addInline && !adding && (
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => {
                  setMoreOpen(false);
                  setAdding(true);
                  setTimeout(() => document.querySelector('.add-form')?.scrollIntoView({ behavior: smoothScroll() }), 50);
                }}
              >
                + Dodaj ćwiczenie
              </button>
            )}
            {trainer && (
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => {
                  setMoreOpen(false);
                  setTimerOpen(true);
                }}
              >
                <Icon name="timer" size={16} /> Stoper: EMOM, AMRAP, tabata, tempo
              </button>
            )}
            {trainer && !editing && workLeft > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => {
                  setMoreOpen(false);
                  setShortOpen(true);
                }}
              >
                <Icon name="watch" size={16} /> Mało czasu
              </button>
            )}
            <span className="eyebrow more-group">Podczas treningu</span>
            {(
              [
                ['Nie wygaszaj ekranu', 'Telefon nie blokuje się w trakcie treningu.', awake, (v: boolean) => (setKeepAwake(v), setAwake(v))],
                ['Wibracja i krótki dźwięk na koniec przerwy', 'Gdy aplikacja jest otwarta. Wibracja działa na telefonach z Androidem.', buzz, (v: boolean) => (setRestBuzz(v), setBuzz(v))],
                ['Odliczanie ostatnich 3 sekund', 'Krótki sygnał przy 3, 2 i 1 sekundzie przerwy.', count3, (v: boolean) => (setRestCount(v), setCount3(v))],
              ] as const
            ).map(([title, hint, on, set]) => (
              <button key={title} type="button" role="switch" aria-checked={on} className={`more-switch ${on ? 'on' : ''}`} onClick={() => set(!on)}>
                <span>
                  <b>{title}</b>
                  <span className="muted small">{hint}</span>
                </span>
                <span className="more-switch-state">{on ? 'wł.' : 'wył.'}</span>
              </button>
            ))}
            <button
              type="button"
              role="switch"
              aria-checked={sound}
              className={`more-switch ${sound ? 'on' : ''}`}
              onClick={() => {
                setRestSound(!sound);
                setSound(!sound);
              }}
            >
              <span>
                <b>Sygnał przy zablokowanym ekranie</b>
                <span className="muted small">Gdy włączony, sygnał końca przerwy słychać nawet przy zablokowanym telefonie, ale aplikacja zatrzymuje wtedy muzykę z innych aplikacji. Wyłączony: muzyka gra dalej, a przy otwartym ekranie sygnał i tak zabrzmi.</span>
              </span>
              <span className="more-switch-state">{sound ? 'wł.' : 'wył.'}</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={flashOn}
              className={`more-switch ${flashOn ? 'on' : ''}`}
              onClick={() => {
                setRestFlash(!flashOn);
                setFlashOn(!flashOn);
              }}
            >
              <span>
                <b>Koniec przerwy na cały ekran</b>
                <span className="muted small">Błysk i duży napis z następną serią, gdy aplikacja jest otwarta.</span>
              </span>
              <span className="more-switch-state">{flashOn ? 'wł.' : 'wył.'}</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={voice}
              className={`more-switch ${voice ? 'on' : ''}`}
              onClick={() => {
                const on = !voice;
                setVoice(on);
                setVoiceOn(on);
                if (on && !speak('Zapowiedzi głosowe włączone', true)) toast('Ta przeglądarka nie ma syntezy mowy. Zapowiedzi nie zabrzmią.');
              }}
            >
              <span>
                <b>Zapowiedzi głosowe</b>
                <span className="muted small">{canSpeak() ? 'Po przerwie i przy zmianie ćwiczenia: „Następna seria: przysiad, 60 kilogramów, 8 powtórzeń”. Może na chwilę ściszyć muzykę.' : 'Ta przeglądarka nie ma syntezy mowy.'}</span>
              </span>
              <span className="more-switch-state">{voice ? 'wł.' : 'wył.'}</span>
            </button>
            {!trainer && (
              <button
                type="button"
                className="btn btn-secondary btn-block pain-stop-btn"
                onClick={() => {
                  setMoreOpen(false);
                  setPainFor(painDefault());
                }}
              >
                Coś boli
              </button>
            )}
            {!trainer && !editing && (
              <button type="button" className="btn btn-secondary btn-block" onClick={openUnwell}>
                Źle się czuję
              </button>
            )}
            {!trainer && <RefComment clientId={client.id} sessionId={run.editSessionId} label="Komentarz do treningu" />}
            {!trainer && (
              <details className="more-help">
                <summary>
                  <span className="more-help-q" aria-hidden="true">?</span> Jak wpisywać wyniki
                </summary>
                <p className="muted small">{helpText}</p>
              </details>
            )}
          </div>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setMoreOpen(false)}>
            Zamknij
          </button>
        </Sheet>
      )}
      {rest && !hold && (
        <RestBar
          rest={rest}
          setRest={setRest}
          note={rest.note}
          onFinished={announceNext}
          next={(() => {
            const x = nextSetInfo(run, nextSet);
            return x ? flashText(x) : undefined;
          })()}
        />
      )}
      {flash && <RestFlash text={flash} onClose={() => setFlash(null)} />}
      {/* stały region „aria-live” — czytnik ekranu ogłasza rekord (sam nowo wstawiony baner bywa pomijany) */}
      <div className="sr-only" aria-live="polite">
        {prBanner ? `Nowy rekord: ${prBanner.name}, ${prBanner.main}` : ''}
      </div>
      {prBanner?.story && <RecordStamp name={prBanner.name} story={prBanner.story} restEnd={rest?.end} onClose={() => setPrBanner(null)} />}
      {prBanner && !prBanner.story && (
        <div className="pr-banner" aria-hidden="true" onPointerDown={() => setPrBanner(null)}>
          <span className="pr-banner-icon" aria-hidden="true">
            <Icon name="trophy" size={28} />
          </span>
          <span className="pr-banner-body">
            <span className="pr-banner-eyebrow">Nowy rekord</span>
            <strong className="pr-banner-main">{prBanner.main}</strong>
            <span className="pr-banner-sub">
              {prBanner.name} · {prBanner.sub}
            </span>
          </span>
        </div>
      )}
      {finishAsk &&
        (() => {
          const left = finishLeft(run);
          const leave = () => setFinishAsk(false);
          return left ? (
            <FinishHold
              left={left}
              where={blocks.length ? `${block.length > 1 ? 'Blok' : 'Ćwiczenie'} ${bi + 1} z ${blocks.length}` : run.name}
              startedAt={run.startedAt}
              planned={!!run.workoutId}
              onBack={leave}
              onFinish={() => {
                leave();
                showFinish();
              }}
            />
          ) : null;
        })()}
      {painFor != null && run.ex[painFor] && (
        <PainStopSheet
          run={run}
          initial={painFor}
          onClose={() => setPainFor(null)}
          onStop={(k, level, spots) => reportPain(k, level, spots, 'stop')}
          onSkip={(k, level, spots) => reportPain(k, level, spots, 'skip')}
          onGo={(k, level, spots) => reportPain(k, level, spots, 'go')}
        />
      )}
      {painAck && <PainAckSheet level={painAck.level} skipped={painAck.skipped} onClose={() => setPainAck(null)} />}
      {coachNoteFor != null && run.ex[coachNoteFor] && (
        <ExNoteSheet
          title="Notatka do ćwiczenia"
          hint={`${run.ex[coachNoteFor].name}: zapisze się razem z treningiem, podopieczny zobaczy ją w zapisie.`}
          name={run.ex[coachNoteFor].name}
          text={run.ex[coachNoteFor].notes ?? ''}
          onClose={() => setCoachNoteFor(null)}
          onSave={async (text) => {
            const k = coachNoteFor;
            update((r) => {
              r.ex[k].notes = text.trim();
            });
            setCoachNoteFor(null);
          }}
        />
      )}
      {noteFor != null && run.ex[noteFor] && (
        <ExNoteSheet
          name={run.ex[noteFor].name}
          text={exNoteFor(client.exNotes, run.ex[noteFor].name, akaOf(run.ex[noteFor].name))?.text ?? ''}
          onClose={() => setNoteFor(null)}
          onSave={async (text) => {
            if (await saveClientEntry(client.id, 'exNotes', exNoteEntry(run.ex[noteFor].name, text), text.trim() ? 'Notatka zapisana.' : 'Notatka usunięta.')) setNoteFor(null);
          }}
        />
      )}
      {hold?.big && (
        <BigHold
          hold={{ end: hold.end, total: hold.total, what: hold.what, side: hold.side, mainSec: hold.after?.total, last: hold.last }}
          onEnd={onHoldEnd}
          onCancel={() => setHold(null)}
          onStop={
            hold.at && !hold.side
              ? (elapsed) => {
                  // zatrzymane przed czasem: do serii trafia faktyczny czas
                  const { k, i } = hold.at!;
                  setHold(null);
                  if (elapsed > 0 && run.ex[k]?.sets[i] && !run.ex[k].sets[i].done) {
                    setSet(k, i, { reps: String(elapsed), entered: true });
                    toast(`Wpisano ${elapsed} s. Dotknij „Zrobione”.`);
                  }
                }
              : undefined
          }
          signal={(kind) => {
            if (kind === 'tick') {
              vibrate(40);
              beep(660, 0.1);
            } else {
              vibrate([120, 80, 120]);
              beep(784, 0.2);
              speak('Połowa');
            }
          }}
        />
      )}
      {hold && !hold.big && (
        <RestBar
          rest={hold}
          setRest={(h) => setHold(h && { ...hold, ...h })}
          label={
            hold.side === 'switch'
              ? 'Zmiana strony'
              : `${hold.side === 'L' ? 'Lewa strona' : hold.side === 'P' ? 'Prawa strona' : 'Trzymaj'}${hold.what ? ` · ${hold.what}` : ''}`
          }
          endText="Koniec. Zalicz serię ✓"
          onEnd={onHoldEnd}
        />
      )}
      {rowNote && run.ex[rowNote.k]?.sets[rowNote.i] && (
        <SetNoteSheet
          exName={run.ex[rowNote.k].name}
          setNo={rowNote.num}
          result={[run.ex[rowNote.k].sets[rowNote.i].load && `${commaNum(run.ex[rowNote.k].sets[rowNote.i].load)} kg`, run.ex[rowNote.k].sets[rowNote.i].reps && `× ${run.ex[rowNote.k].sets[rowNote.i].reps}`].filter(Boolean).join(' ')}
          note={run.ex[rowNote.k].sets[rowNote.i].note}
          onClose={() => setRowNote(null)}
          onSave={(note) => {
            setSet(rowNote.k, rowNote.i, { note: note || undefined });
            setRowNote(null);
          }}
        />
      )}
      {swapFor != null && run.ex[swapFor] && (
        <SwapSheet
          ex={run.ex[swapFor]}
          library={db.library}
          history={history()}
          before={run.date}
          inRun={run.ex.map((e) => e.name)}
          canPlan={!!run.planId && !run.extraOf && !!db.plans.find((p) => p.id === run.planId)?.weeks.some((w) => w.workouts.some((k) => k.id === run.workoutId))}
          onClose={() => setSwapFor(null)}
          onPick={(name, scope) => void swapPick(swapFor, name, scope)}
        />
      )}
      {timerOpen && (
        <ModeTimer
          what={block.length ? `${client.name.split(' ')[0]} · ${blockName(block)}` : undefined}
          tempo={tempoEx?.tempo}
          reps={tempoEx ? repsN(tempoEx.sets.find((s) => !s.done)?.reps) || undefined : undefined}
          onClose={() => setTimerOpen(false)}
        />
      )}
      {plates && <PlateCalc kg={plates.kg} title={plates.title} onClose={() => setPlates(null)} />}
      {camFor && run.ex[camFor.k] && (
        <Suspense fallback={null}>
          <CameraCoach
            exName={run.ex[camFor.k].name}
            hasLoad={!noLoad(camFor.k)}
            vbtDrop={client.vbtDrop}
            setLabel={`serii ${camFor.i + 1}`}
            onClose={() => setCamFor(null)}
            onFinish={({ reps, vel }) => {
              const { k, i } = camFor;
              setSet(k, i, { reps: String(reps), entered: true, ...(vel != null ? { vel: String(vel) } : {}) });
              setCamFor(null);
              toast(`Wpisano ${reps} ${plural(reps, 'powtórzenie', 'powtórzenia', 'powtórzeń')} do serii ${i + 1}${vel != null ? `, ${fmtVel(vel)}` : ''}. Sprawdź i zalicz serię.`);
            }}
          />
        </Suspense>
      )}
      {warmOpen && <WarmupSheet kg={warmOpen.kg} title={warmOpen.title} onClose={() => setWarmOpen(null)} />}
      {layoutOpen && (
        <LayoutSheet
          canSavePlan={trainer && !run.cut}
          run={run}
          setRun={setRun}
          onClose={() => setLayoutOpen(false)}
          onAdd={() => {
            setLayoutOpen(false);
            setAdding(true);
            setTimeout(() => document.querySelector('.add-form')?.scrollIntoView({ behavior: smoothScroll() }), 50);
          }}
        />
      )}
      {tempoOpen && tempoEx?.tempo && <Tempo name={tempoEx.name} phases={tempoEx.tempo} reps={repsN(tempoEx.sets.find((s) => !s.done)?.reps) || 5} onClose={() => setTempoOpen(false)} />}

      {finish && (
        <Sheet label="Podsumowanie treningu" onClose={closeFinish}>
            <h2>Podsumowanie</h2>
            {painStop?.stop && !editing && (
              <p className="pain-stop-note small" role="note">
                Trening przerwany z powodu bólu. Trener wie. Zrobione serie zostaną zapisane.
              </p>
            )}
            {(() => {
              const prs = sessionRecords(
                history(),
                run.ex.map((e) => ({ name: e.name, cardio: e.cardio, timed: e.timed, sets: e.sets.filter((x) => x.done).map((x) => ({ load: x.load, reps: x.reps, rpe: x.rpe, warmup: x.warmup, unit: x.unit })) })),
              );
              return prs.length ? (
                <div className="pr-summary">
                  <span className="eyebrow"><Icon name="trophy" size={14} /> Rekordy w tym treningu</span>
                  <ul>
                    {prs.map((p) => (
                      <li key={p.name}>
                        <span className="pr-name">{p.name}</span>
                        <span className="pr-val">
                          {p.hit.reps} × {fnum(p.hit.load)} kg
                        </span>
                        <span className="muted small">szac. max {Math.round(p.hit.e1)} kg</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null;
            })()}
            <div className="scale-h">
              <span>Jak ciężki był cały trening? (wymagane)<Term id="srpe" label="ocena całego treningu (sRPE)" /></span>
              <span className="muted small">0 = odpoczynek · 10 = maksimum{!trainer && !editing && finish.srpe !== '' && srpeHint === finish.srpe ? ' · podpowiedź ze średniego RPE serii' : ''}</span>
            </div>
            <div className={`scale scale-11 scale-fit ${missing === 'srpe' && finish.srpe === '' ? 'scale-missing' : ''}`}>
              {Array.from({ length: 11 }, (_, v) => String(v)).map((v) => (
                <button key={v} className={finish.srpe === v ? 'active' : ''} aria-label={`${v}: ${SRPE_WORDS[Number(v)]}`} onClick={() => setFinish({ ...finish, srpe: v })}>
                  {v}
                </button>
              ))}
            </div>
            {finish.srpe !== '' && <p className="srpe-word small">{finish.srpe}: {SRPE_WORDS[Number(finish.srpe)]}</p>}
            {!trainer && (
              <FinishDetail
                feel={finish.feel}
                onChange={(feel) => setFinish({ ...finish, feel })}
                exNames={[...new Set(run.ex.filter((e) => e.name.trim() && e.sets.some((x) => x.done)).map((e) => e.name.trim()))]}
              />
            )}
            <div className="scale-h">
              <span>Ból / dyskomfort</span>
              <span className="muted small">0 = brak · 10 = bardzo silny</span>
            </div>
            <div className="scale scale-11 scale-fit">
              {Array.from({ length: 11 }, (_, v) => String(v)).map((v) => (
                <button key={v} className={finish.pain === v ? 'active' : ''} onClick={() => setFinish({ ...finish, pain: v })}>
                  {v}
                </button>
              ))}
            </div>
            {Number(finish.pain) > 0 && (
              <div className={`field pain-where ${missing === 'where' && !finish.painMap?.length ? 'scale-missing' : ''}`}>
                <span>Gdzie boli?</span>
                <PainMap spots={finish.painMap} onChange={(painMap) => setFinish({ ...finish, painMap })} />
              </div>
            )}
            {(trainer || editing || db.appointments.some((a) => a.clientId === client.id && a.date === run.date && a.status !== 'cancel' && !a.kind)) && (
            <div className="field">
              <span>Z kim był trening?</span>
              <div className="seg" role="radiogroup" aria-label="Z kim był trening">
                {([true, false] as const).map((v) => (
                  <button key={String(v)} type="button" role="radio" aria-checked={finish.solo === v} className={finish.solo === v ? 'active' : ''} onClick={() => setFinish({ ...finish, solo: v, ...(trainer && !editing ? { charge: v ? 'brak' : defaultCharge(client, sessionsOf(db, client.id)) } : {}) })}>
                    {v ? 'Samodzielnie' : 'Z trenerem'}
                  </button>
                ))}
              </div>
            </div>
            )}
            <label className="field">
              <span>Czas treningu (min)</span>
              <input className="input" inputMode="numeric" value={finish.duration} placeholder="np. 60" onChange={(ev) => setFinish({ ...finish, duration: ev.target.value })} />
            </label>
            <label className="field">
              <span>{trainer ? 'Notatki z treningu' : 'Notatka dla trenera'}</span>
              <textarea className="input" rows={2} placeholder={trainer ? 'Obserwacje, technika, samopoczucie…' : 'Co poszło dobrze, co bolało?'} value={finish.notes} onChange={(ev) => setFinish({ ...finish, notes: ev.target.value })} />
            </label>
            {trainer && (
              <>
                <label className="field">
                  <span>Rozliczenie</span>
                  <ChargeSelect value={finish.charge} onChange={(charge) => setFinish({ ...finish, charge })} />
                </label>
                <label className="field">
                  <span>Miejsce</span>
                  <LocationSelect value={finish.locationId} onChange={(locationId) => setFinish({ ...finish, locationId })} />
                </label>
                {finish.charge === 'pakiet' && (
                  <p className="muted small">
                    {(() => {
                      return packageHint(packageStatus(client, sessionsOf(db, client.id))?.left ?? null, editing?.charge !== 'pakiet');
                    })()}
                  </p>
                )}
                {finish.charge === 'pojedyncza' && !editing && (
                  <div className="between">
                    <label className="field grow">
                      <span>Kwota (zł)</span>
                      <input className="input" inputMode="decimal" value={finish.amount} onChange={(ev) => setFinish({ ...finish, amount: ev.target.value })} />
                    </label>
                    <label className="check self-end">
                      <input type="checkbox" checked={finish.paidNow} onChange={(ev) => setFinish({ ...finish, paidNow: ev.target.checked })} /> zapłacone
                    </label>
                  </div>
                )}
              </>
            )}
            <button className="btn btn-primary btn-lg btn-block" onClick={save} disabled={saving} aria-busy={saving}>
              {saving ? 'Zapisywanie…' : editing ? 'Zapisz zmiany' : 'Zapisz trening'}
            </button>
            <button className="btn btn-ghost btn-block" onClick={closeFinish}>
              Wróć do ćwiczeń
            </button>
          </Sheet>
      )}
      </div>
      {trainer && liveCtx()}
    </div>
  );
}

/**
 * Pole RPE z kolorem kroku (paleta danych, tokens-data.css): pasek zawsze obok liczby, nigdy zamiast niej.
 * Kolor z wpisanego RPE, a przed wpisaniem z RPE zadanego w planie (wtedy liczba jest podpowiedzią w polu).
 */
function RpeField({ value, target, placeholder, onChange, label }: { value: string; target: string; placeholder?: string; onChange: (v: string) => void; label: string }) {
  const lvl = rpeLevel(value.trim() ? value : target);
  return (
    <span className={`rpe-field ${value.trim() ? 'has-val' : ''}`} data-rpe={lvl ?? undefined}>
      {lvl && <span className="rpe-cue" aria-hidden="true" />}
      <input inputMode="decimal" value={value} placeholder={placeholder} onChange={(ev) => onChange(ev.target.value)} aria-label={label} />
    </span>
  );
}

/** Nagłówek kolumny powtórzeń: „powt.”, „sek.”, „min”, z „/str.” dla ćwiczeń na stronę (L | P). */
/** Czas serii do odliczania (s): pierwsza strona przy „30/20”, „1:30”, „2 min”. */
/**
 * Pole z wartością podpowiedzianą (ciężar, powtórzenia z planu): dotknięcie zaznacza całość,
 * więc wpisana liczba zastępuje podpowiedź zamiast się do niej dopisać (42,5 + „42” ≠ „42,542”).
 * Opóźnienie — iOS po fokusie sam ustawia kursor i kasowałby zaznaczenie.
 */
function selectAll(ev: React.FocusEvent<HTMLInputElement>) {
  const el = ev.currentTarget;
  window.setTimeout(() => {
    if (document.activeElement === el && el.value) el.setSelectionRange(0, el.value.length);
  }, 0);
}

function holdSec(s: RunSet): number {
  const side = sidesOf(s.reps)?.[0];
  if (side != null) return Math.round(side * (s.unit === 'min' ? 60 : 1));
  if (s.unit === 'min') return Math.round((repsN(s.reps) ?? 0) * 60);
  return secOf(s.reps) ?? 0;
}

/** Kompleks („2+1”: 2 zarzuty + 1 podrzut) — klawiatura z „+”, bo numeryczna na telefonie go nie ma. */
const complexEx = (e: RunExercise) => e.sets.some((x) => x.reps.includes('+')) || /clean|jerk|snatch|zarzut|podrzut|rwanie|kompleks/i.test(e.name);

/** Nagłówek kolumny ciężaru: przy hantlach widać, czy wpisuje się 1 hantel, czy sumę. */
const kgHead = (e: RunExercise) => (loadPerOf(e) === 'one' ? 'kg / 1 hantel' : loadPerOf(e) === 'sum' ? 'kg (suma)' : 'kg');

/** Ćwiczenie na czas na stronę bez ciężaru (deska boczna): pola L i P zajmują miejsce kolumny kg. */
const sidesWide = (e: RunExercise) => !!e.perSide && e.sets.some((x) => x.unit) && e.sets.every((x) => !x.load.trim() && !x.sug);

function repsHead(e: RunExercise): string {
  const u = e.sets.find((x) => !x.warmup)?.unit;
  const base = u === 's' ? 'sek.' : u === 'min' ? 'min' : 'powt.';
  return e.perSide ? (u ? `${base} L|P` : 'L | P') : base;
}

function RestBar({
  rest,
  setRest,
  label = 'Przerwa',
  endText = 'Koniec przerwy. Następna seria.',
  note,
  next,
  onEnd,
  onFinished,
}: {
  rest: { end: number; total: number };
  setRest: (r: { end: number; total: number; note?: string } | null) => void;
  label?: string;
  endText?: string;
  /** Dopisek, np. „dalej runda 2 z 3”. */
  note?: string;
  /** Następna seria (na pełnym ekranie przerwy), np. „Seria 3 — przysiad 60 kg × 8”. */
  next?: string;
  /** Zamiast domyślnego końca (sygnał + komunikat + zamknięcie) — np. zmiana strony. */
  onEnd?: () => void;
  /** Po domyślnym końcu przerwy (np. pełnoekranowy napis i zapowiedź głosowa następnej serii). */
  onFinished?: () => void;
}) {
  const fired = useRef(0);
  const { toast } = useStore();
  const [, tick] = useState(0);
  // stuknięcie w licznik: przerwa na cały ekran (duże cyfry, następna seria)
  const [full, setFull] = useState(false);
  const left = Math.max(0, Math.round((rest.end - Date.now()) / 1000));
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (left > 0 || fired.current === rest.end) return;
    fired.current = rest.end;
    if (onEnd) return onEnd();
    // para z przerwą wspólną: liczniki obu osób kończą się razem, sygnał i komunikat idą raz
    const first = restGate.pass(restEndKey(rest.end));
    // „Wibracja i krótki dźwięk na koniec przerwy” (Więcej → Podczas treningu); sygnał z pliku przerwy gra niezależnie
    if (first && restBuzzOn()) {
      vibrate([200, 100, 200]);
      // sygnał z pliku przerwy już gra — bez drugiego piknięcia
      if (!restAudioPlaying(rest.end)) beep(880, 0.25);
    }
    if (first) toast(endText);
    setRest(null);
    onFinished?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, rest.end, setRest, toast, endText, onEnd]);
  const pct = Math.min(100, Math.max(0, 100 - (left / rest.total) * 100));
  // ostatnie 3 sekundy: kółko i cyfry pulsują, delikatna wibracja przy każdej (Android)
  const last = label === 'Przerwa' && left > 0 && left <= 3;
  useEffect(() => {
    if (!last || !restGate.pass(restCountKey(rest.end, left))) return;
    vibrate(18);
    // „Odliczanie ostatnich 3 sekund”: krótki sygnał przy 3, 2, 1
    if (restCountOn()) beep(660, 0.08);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last, left]);
  const minus = () => {
    const end = Math.max(Date.now() + 1000, rest.end - 15000);
    setRest({ ...rest, note, end, total: Math.max(Math.ceil((end - Date.now()) / 1000), rest.total - Math.round((rest.end - end) / 1000)) });
  };
  const plus = () => setRest({ ...rest, note, end: rest.end + 15000, total: rest.total + 15 });
  const skip = () => setRest(null);
  return (
    <>
      <div className={`restbar ${label !== 'Przerwa' ? 'holdbar' : ''} ${last ? 'is-last' : ''}`} role="timer" aria-label={label}>
        <div className="rb-fill" style={{ width: `${pct}%` }} />
        <button type="button" className="rb-time" aria-label={`${label}: ${fmtSec(left)}. Pokaż na cały ekran`} onClick={() => setFull(true)}>
          <RestRing pct={pct} />
          <span className="rb-label">
            {label}
            {note && <small className="rb-note"> · {note}</small>}
          </span>
          <b key={last ? left : 'run'}>{fmtSec(left)}</b>
        </button>
        <button type="button" className="rb-btn" aria-label="Skróć przerwę o 15 sekund" onClick={minus}>−15</button>
        <button type="button" className="rb-btn" aria-label="Wydłuż przerwę o 15 sekund" onClick={plus}>+15</button>
        <button type="button" className="rb-btn rb-skip" aria-label="Pomiń przerwę" onClick={skip}>Pomiń</button>
      </div>
      {full && <RestFull label={label} note={note} left={left} pct={pct} last={last} next={next} onMinus={minus} onPlus={plus} onSkip={skip} onClose={() => setFull(false)} />}
    </>
  );
}

/** Kółko odliczania przerwy (widoczne w wyglądach Nowoczesny / Sportowy; w Lookbooku zostaje pasek). */
function RestRing({ pct }: { pct: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  return (
    <svg className="rest-ring" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="rr-track" cx="50" cy="50" r={r} />
      <circle className="rr-arc" cx="50" cy="50" r={r} strokeDasharray={c} strokeDashoffset={c * (pct / 100)} transform="rotate(-90 50 50)" />
    </svg>
  );
}

/** Przerwa na cały ekran: cyfry ~120 px, następna seria, −15 / +15 / Pomiń, zamknięcie (wraca do paska). */
function RestFull({ label, note, left, pct, last, next, onMinus, onPlus, onSkip, onClose }: { label: string; note?: string; left: number; pct: number; last: boolean; next?: string; onMinus: () => void; onPlus: () => void; onSkip: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, onClose);
  return (
    <div ref={ref} className={`rest-full ${label !== 'Przerwa' ? 'is-hold' : ''} ${last ? 'is-last' : ''}`} role="dialog" aria-modal="true" aria-label={`${label} na cały ekran`} tabIndex={-1}>
      <div className="rf-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
      <div className="rf-top">
        <span className="rf-label">
          {label}
          {note && <span className="rf-note"> · {note}</span>}
        </span>
        <button type="button" className="btn btn-ghost btn-sm rf-close" onClick={onClose}>
          <Icon name="x" size={18} /> Zamknij
        </button>
      </div>
      <div className="rf-main" role="timer" aria-live="off">
        <div className="rf-clock">
          <RestRing pct={pct} />
          <b key={last ? left : 'run'} className="rf-time">
            {fmtSec(left)}
          </b>
        </div>
        {next && (
          <p className="rf-next">
            <span className="rf-next-k">Następna</span>
            {next}
          </p>
        )}
      </div>
      <div className="rf-actions">
        <button type="button" className="rf-btn" aria-label="Skróć przerwę o 15 sekund" onClick={onMinus}>
          −15
        </button>
        <button type="button" className="rf-btn" aria-label="Wydłuż przerwę o 15 sekund" onClick={onPlus}>
          +15
        </button>
        <button type="button" className="rf-btn rf-skip" aria-label="Pomiń przerwę" onClick={onSkip}>
          Pomiń
        </button>
      </div>
    </div>
  );
}

const PHASES = [
  ['opuszczanie', 'w dół'],
  ['pauza w dole', ''],
  ['podnoszenie', 'w górę'],
  ['pauza w górze', ''],
] as const;

/** Metronom tempa: fazy z zapisu „3-1-X-0”, licznik powtórzeń, sygnał dźwiękowy na każdą fazę. */
function Tempo({ name, phases, reps: reps0, onClose }: { name: string; phases: [number, number, number, number]; reps: number; onClose: () => void }) {
  const tempoRef = useRef<HTMLDivElement>(null);
  useDialog(tempoRef, onClose);
  const [ph, setPh] = useState<number[]>([...phases]);
  const [reps, setReps] = useState(reps0);
  const [state, setState] = useState({ running: false, rep: 0, phase: 0, t0: 0 });
  const [, tick] = useState(0);
  const ref = useRef(state);
  ref.current = state;

  useEffect(() => {
    if (!state.running) return;
    const t = setInterval(() => {
      const s = { ...ref.current };
      let changed = false;
      while (s.running && (Date.now() - s.t0) / 1000 >= ph[s.phase]) {
        s.t0 += ph[s.phase] * 1000;
        s.phase++;
        changed = true;
        if (s.phase > 3) {
          s.phase = 0;
          s.rep++;
          if (s.rep >= reps) {
            s.running = false;
            beep(660, 0.4);
            vibrate(300);
            break;
          }
        }
        if (ph[s.phase] > 0) beep(s.phase === 0 ? 520 : s.phase === 2 ? 780 : 440, 0.08);
      }
      if (changed) setState(s);
      tick((x) => x + 1);
    }, 50);
    return () => clearInterval(t);
  }, [state.running, ph, reps]);

  const cur = ph[state.phase];
  const fill = state.running ? (cur ? Math.min(1, (Date.now() - state.t0) / 1000 / cur) : 1) : 1;
  const pos = state.running ? (state.phase === 0 ? (1 - fill) * 85 : state.phase === 2 ? fill * 85 : state.phase === 1 ? 0 : 85) : 85;
  const finished = !state.running && state.rep >= reps;

  return (
    <div ref={tempoRef} className="tempo-ov" role="dialog" aria-modal="true" aria-label="Metronom tempa" tabIndex={-1}>
      <div className="between">
        <b>{name}</b>
        <button className="link" onClick={onClose}>
          Zamknij
        </button>
      </div>
      <div className="tempo-main">
        <div className="tbar">
          <span className="muted small">GÓRA</span>
          <div className="track">
            <i style={{ bottom: `${pos}%` }} />
          </div>
          <span className="muted small">DÓŁ</span>
        </div>
        <div className="tbig">
          <div className="n">{state.running ? state.rep + 1 : finished ? <Icon name="check" size={48} /> : '—'}</div>
          <div className="l">{state.running ? PHASES[state.phase][0] : finished ? 'seria zakończona' : 'gotowy?'}</div>
          <div className="muted">{state.running ? PHASES[state.phase][1] : ''}</div>
        </div>
      </div>
      <p className="muted small center">
        powtórzenie {Math.min(state.rep + (state.running ? 1 : 0), reps)} z {reps}
      </p>
      <button
        className="btn btn-primary btn-lg btn-block"
        onClick={() => {
          if (state.running) setState({ ...state, running: false });
          else {
            beep(520, 0.08);
            setState({ running: true, rep: 0, phase: 0, t0: Date.now() });
          }
        }}
      >
        {state.running ? 'Stop' : 'Start'}
      </button>
      <p className="muted small">Fazy z planu. Zmiana dotyczy tylko tej serii, plan zostaje.</p>
      {PHASES.map(([l], i) => (
        <label key={l} className="tempo-slider">
          <span className="between">
            <span>{l}</span>
            <b>{ph[i]} s</b>
          </span>
          <input type="range" min={0} max={6} step={1} value={ph[i]} disabled={state.running} onChange={(ev) => setPh(ph.map((v, j) => (j === i ? Number(ev.target.value) : v)))} />
        </label>
      ))}
      <label className="tempo-slider">
        <span className="between">
          <span>Powtórzenia</span>
          <b>{reps}</b>
        </span>
        <input type="range" min={1} max={20} value={reps} disabled={state.running} onChange={(ev) => setReps(Number(ev.target.value))} />
      </label>
    </div>
  );
}

const CARDIO_TYPES = ['Bieżnia', 'Rower stacjonarny', 'Wioślarz (ergometr)', 'Orbitrek', 'Bieg na zewnątrz', 'Marsz / nordic walking', 'Pływanie', 'Skakanka', 'Schody / stepper', 'Air bike', 'Ski erg'];

function AddExercise({
  onAdd,
  onCardio,
  onTemplate,
  onCancel,
  canLink,
  profile,
  dob,
}: {
  profile?: RunProfile;
  dob?: string;
  onAdd: (name: string, sets: number, reps: string, load: string, linked: boolean, timed?: boolean) => void;
  onCardio: (name: string, bouts: number, minutes: string, km: string) => void;
  onTemplate: (e: PlanExercise) => void;
  onCancel?: () => void;
  canLink?: boolean;
}) {
  const { db, toast } = useStore();
  const [kind, setKind] = useState<'sila' | 'cardio' | 'bieg'>('sila');
  const [runName, setRunName] = useState('Bieg');
  const [runGroups, setRunGroups] = useState<SetGroup[]>(() => emptyRunExercise().groups);
  const tabs = (
    <div className="seg seg-sm" role="tablist" aria-label="Rodzaj ćwiczenia">
      {(
        [
          ['sila', 'Siłowe'],
          ['bieg', <><Icon name="run" size={15} /> Bieg</>],
          ['cardio', <><Icon name="heart" size={15} /> Cardio</>],
        ] as const
      ).map(([k, l]) => (
        <button key={k} type="button" role="tab" className={kind === k ? 'active' : ''} aria-selected={kind === k} onClick={() => setKind(k)}>
          {l}
        </button>
      ))}
    </div>
  );
  const [name, setName] = useState('');
  const [sets, setSets] = useState('3');
  const [repsIn, setReps] = useState<string | null>(null);
  const [timedOverride, setTimed] = useState<boolean | null>(null);
  // „na czas” — z nazwy (deska, wall sit…), chyba że zmienione ręcznie
  const timedMode = timedOverride ?? timedByName(name);
  // dopóki nikt nic nie wpisał: 8 powtórzeń albo 30 s (też gdy „na czas” wynika z nazwy, np. „Plank”)
  const reps = repsIn ?? (timedMode ? '30' : '8');
  const [load, setLoad] = useState('');
  const [linked, setLinked] = useState(false);
  const [bouts, setBouts] = useState('1');
  const [mins, setMins] = useState('20');
  const [km, setKm] = useState('');
  if (kind === 'bieg')
    return (
      <form
        className="acard add-form"
        onSubmit={(ev) => {
          ev.preventDefault();
          const gs = runGroups.filter((x) => x.reps.trim() || x.load.trim() || (x.pace ?? '').trim());
          if (!gs.length) return toast('Wpisz czas albo dystans przynajmniej jednego odcinka.');
          const bad = gs.find((x) => (x.reps.trim() && parseDur(x.reps) == null) || (x.load.trim() && parseKm(x.load) == null));
          if (bad) return toast(`Odcinek „${bad.reps || bad.load}”: czas jako 40 albo 3:05, dystans jako 5 albo 800 m.`);
          onTemplate({ id: uid(), name: runName.trim() || 'Bieg', cardio: true, rest: '', notes: '', groups: gs });
        }}
      >
        {tabs}
        <h3>Dodaj bieg</h3>
        <label className="field">
          <span>Nazwa</span>
          <input className="input" value={runName} onChange={(ev) => setRunName(ev.target.value)} placeholder="np. Rozbieganie, Interwały, Długi bieg" />
        </label>
        <RunTargetList />
        <RunBuilder groups={runGroups} onChange={setRunGroups} profile={profile} dob={dob} />
        <div className="actions">
          <button type="submit" className="btn btn-primary">
            Dodaj bieg
          </button>
          {onCancel && (
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              Anuluj
            </button>
          )}
        </div>
      </form>
    );
  if (kind === 'cardio')
    return (
      <form
        className="acard add-form"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!name.trim()) return toast('Wybierz albo wpisz rodzaj cardio.');
          const n = numIn(bouts, 1, 20);
          if (n == null || !Number.isInteger(n)) return toast('Odcinki: od 1 do 20.');
          if (mins.trim() && parseDur(mins) == null) return toast('Czas: minuty (np. 20) albo minuty:sekundy (np. 1:30).');
          if (km.trim() && parseKm(km) == null) return toast('Dystans: km (np. 3,5) albo metry (np. 400 m).');
          onCardio(name.trim(), n, mins.trim(), km.trim());
        }}
      >
        {tabs}
        <h3>Dodaj cardio</h3>
        <div className="intake-opts">
          {CARDIO_TYPES.map((t) => (
            <button key={t} type="button" className={name === t ? 'active' : ''} aria-pressed={name === t} onClick={() => setName(t)}>
              {t}
            </button>
          ))}
        </div>
        <label className="field">
          <span>albo wpisz</span>
          <input className="input" value={name} onChange={(ev) => setName(ev.target.value)} placeholder="np. Interwały na rowerze" />
        </label>
        <div className="add-grid">
          <label className="field">
            <span>Odcinki</span>
            <input className="input" inputMode="numeric" value={bouts} onChange={(ev) => setBouts(ev.target.value)} />
          </label>
          <label className="field">
            <span>Czas (min)</span>
            <input className="input" inputMode="decimal" value={mins} onChange={(ev) => setMins(ev.target.value)} />
          </label>
          <label className="field">
            <span>Dystans (km)</span>
            <input className="input" inputMode="decimal" value={km} onChange={(ev) => setKm(ev.target.value)} placeholder="opcjonalnie" />
          </label>
        </div>
        <p className="muted small">Interwały: np. 8 odcinków po 1 min. Tętno i RPE wpiszesz przy każdym odcinku.</p>
        <div className="actions">
          <button type="submit" className="btn btn-primary">
            Dodaj
          </button>
          {onCancel && (
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              Anuluj
            </button>
          )}
        </div>
      </form>
    );
  return (
    <form
      className="acard add-form"
      onSubmit={(ev) => {
        ev.preventDefault();
        if (!name.trim()) return;
        const n = numIn(sets, 1, 20);
        if (n == null || !Number.isInteger(n)) return toast('Serie: od 1 do 20.');
        if (load.trim() && (num(load) == null || num(load)! < 0)) return toast('Ciężar: wpisz liczbę kg albo zostaw puste.');
        if (timedMode && reps.trim() && !secOf(reps)) return toast('Czas: sekundy (np. 45), minuty:sekundy (1:30) albo „2 min”.');
        onAdd(name.trim(), n, reps.trim() || (timedMode ? '30' : '8'), load.replace(',', '.'), linked, timedMode);
      }}
    >
      {tabs}
      <h3>Dodaj ćwiczenie</h3>
      <div className="seg seg-sm" role="radiogroup" aria-label="Powtórzenia czy czas">
        {([false, true] as const).map((v) => (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={timedMode === v}
            className={timedMode === v ? 'active' : ''}
            onClick={() => {
              setTimed(v);
            }}
          >
            {v ? <><Icon name="timer" size={15} /> Na czas</> : 'Powtórzenia'}
          </button>
        ))}
      </div>
      <datalist id="run-lib">
        {db.library.map((e) => (
          <option key={e.id} value={e.name} />
        ))}
      </datalist>
      <label className="field">
        <span>Ćwiczenie</span>
        <input className="input" list="run-lib" value={name} onChange={(ev) => setName(ev.target.value)} placeholder="np. Przysiad ze sztangą" required />
      </label>
      <div className="add-grid">
        <label className="field">
          <span>Serie</span>
          <input className="input" inputMode="numeric" value={sets} onChange={(ev) => setSets(ev.target.value)} />
        </label>
        <label className="field">
          <span>{timedMode ? 'Czas (s)' : 'Powt.'}</span>
          <input className="input" value={reps} placeholder={timedMode ? 'np. 45 / 1:30' : undefined} onChange={(ev) => setReps(ev.target.value)} />
        </label>
        <label className="field">
          <span>kg</span>
          <input className="input" inputMode="decimal" value={load} onChange={(ev) => setLoad(ev.target.value)} />
        </label>
      </div>
      {canLink && (
        <label className="check">
          <input type="checkbox" checked={linked} onChange={(ev) => setLinked(ev.target.checked)} /> w bloku z poprzednim (superseria / obwód)
        </label>
      )}
      <div className="actions">
        <button type="submit" className="btn btn-primary">
          Dodaj
        </button>
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Anuluj
          </button>
        )}
      </div>
    </form>
  );
}

/** Układ treningu w trakcie: kolejność, nazwy, przerwy, łączenie w bloki, usuwanie; opcjonalnie zapis do planu. */
function LayoutSheet({ run, setRun, onClose, onAdd, canSavePlan }: { run: Run; setRun: (r: Run) => void; onClose: () => void; onAdd: () => void; canSavePlan: boolean }) {
  const { db, apply, ask } = useStore();
  const plan = db.plans.find((p) => p.id === run.planId);
  const workout = plan?.weeks.flatMap((w) => w.workouts).find((k) => k.id === run.workoutId);

  const saveToPlan = async () => {
    if (!plan || !workout) return;
    if (!(await ask(`Zapisać ten układ w planie „${plan.name}” (${workout.name})? Następnym razem trening będzie wyglądał tak samo.`, { confirm: 'Zapisz w planie', danger: false }))) return;
    const updated = applyRunLayout(workout, run, uid);
    const next = { ...plan, weeks: plan.weeks.map((w) => ({ ...w, workouts: w.workouts.map((k) => (k.id === workout.id ? updated : k)) })) };
    await apply(savePlan(db, next), 'Układ zapisany w planie.');
  };

  return (
    <Sheet label="Układ treningu" onClose={onClose}>
        <div className="between">
          <h2>Układ treningu</h2>
          <button className="btn btn-primary btn-sm" onClick={onClose}>
            Gotowe
          </button>
        </div>
        <p className="muted small"><Icon name="link" size={14} /> łączy ćwiczenie z poprzednim w superserię lub obwód: na zmianę, przerwa po całej rundzie.</p>
        <ul className="layout-list">
          {run.ex.map((e, k) => (
            <li key={k} className={`layout-row ${e.linked ? 'linked' : ''}`}>
              <span className="ex-label">{e.label}</span>
              <input className="input" value={e.name} onChange={(ev) => setRun(renameExercise(run, k, { name: ev.target.value }))} aria-label={`Nazwa ćwiczenia ${e.label}`} />
              <input className="input layout-rest" value={e.rest} placeholder="Przerwa" onChange={(ev) => setRun(renameExercise(run, k, { rest: ev.target.value }))} aria-label={`Przerwa ${e.label}`} />
              <span className="layout-actions">
                {k > 0 && (
                  <button className={`chain ${e.linked ? 'on' : ''}`} aria-pressed={!!e.linked} aria-label={e.linked ? `Rozłącz ${e.name} z poprzednim` : `Połącz ${e.name} z poprzednim w superserię`} title={e.linked ? 'Rozłącz z poprzednim' : 'Połącz z poprzednim (superseria / obwód)'} onClick={() => setRun(toggleLink(run, k))}>
                    <Icon name="link" size={16} />
                  </button>
                )}
                <IconBtn icon="up" label={`W górę: ${e.name}`} onClick={() => setRun(moveExercise(run, k, -1))} />
                <IconBtn icon="chevD" label={`W dół: ${e.name}`} onClick={() => setRun(moveExercise(run, k, 1))} />
                <IconBtn
                  icon="trash"
                  label={`Usuń ćwiczenie ${e.name}`}
                  danger
                  onClick={async () => {
                    const done = e.sets.some((x) => x.done);
                    if (!done || (await ask(`Usunąć „${e.name}”? Zaliczone serie tego ćwiczenia nie zostaną zapisane.`))) setRun(removeExercise(run, k));
                  }}
                />
              </span>
            </li>
          ))}
        </ul>
        <button className="btn btn-secondary btn-block" onClick={onAdd}>
          + Dodaj ćwiczenie
        </button>
        {canSavePlan && plan && workout && (
          <button className="btn btn-ghost btn-block" onClick={saveToPlan}>
            Zapisz ten układ także w planie
          </button>
        )}
      </Sheet>
  );
}

/**
 * Koniec przerwy na cały ekran: 2–3 mignięcia odwróconych kolorów i duży napis z następną serią
 * przez 2 s albo do stuknięcia. Przy „ogranicz ruch” — statyczny baner bez migania (CSS).
 */
function RestFlash({ text, onClose }: { text: string; onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, 2000);
    return () => clearTimeout(t);
  }, [text, onClose]);
  return (
    <div className="rest-flash" role="alert" onPointerDown={onClose} onKeyDown={onClose}>
      <span className="rest-flash-eyebrow">Koniec przerwy</span>
      <strong className="rest-flash-text">{text}</strong>
      <span className="rest-flash-hint">stuknij, żeby zamknąć</span>
    </div>
  );
}

/** „Przerwij, bo boli”: które ćwiczenie, natężenie 0–10, mapa bólu; zakończ trening albo pomiń ćwiczenie. */
function PainStopSheet({
  run,
  initial,
  onClose,
  onStop,
  onSkip,
  onGo,
}: {
  run: Run;
  initial: number;
  onClose: () => void;
  onStop: (k: number, level: number, spots: PainSpot[]) => void;
  onSkip: (k: number, level: number, spots: PainSpot[]) => void;
  onGo: (k: number, level: number, spots: PainSpot[]) => void;
}) {
  const [k, setK] = useState(initial);
  const [level, setLevel] = useState<number | null>(null);
  const [spots, setSpots] = useState<PainSpot[]>([]);
  // ocena na sylwetce też się liczy (wcześniej przyciski zostawały zablokowane, gdy ktoś ocenił tylko miejsce)
  const spotMax = Math.max(0, ...spots.map((x) => x.level ?? 0));
  const lvl = Math.max(level ?? 0, spotMax);
  const ready = lvl > 0;
  // nowe miejsce dostaje wartość wybraną na skali (wcześniej zawsze 5, więc „3” zapisywało się jako 5)
  const key = (x: PainSpot) => `${x.area}|${x.side ?? ''}`;
  const changeSpots = (next: PainSpot[]) => setSpots(next.map((x) => (level != null && level > 0 && !spots.some((o) => key(o) === key(x)) ? { ...x, level } : x)));
  const pickLevel = (v: number) => {
    // miejsca, które miały wartość ze skali, idą za skalą
    setSpots((cur) => cur.map((x) => (level != null && x.level === level ? { ...x, level: v } : x)));
    setLevel(v);
  };
  return (
    <Sheet label="Coś boli" onClose={onClose}>
      <div className="between sheet-top">
        <h2>Coś boli</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <p className="muted small">Trener dostanie wiadomość od razu. Zrobione serie zostają.</p>
      {run.ex.length > 1 && (
        <label className="field">
          <span>Przy którym ćwiczeniu?</span>
          <select className="input" value={k} onChange={(ev) => setK(Number(ev.target.value))}>
            {run.ex.map((e, i) => (
              <option key={i} value={i}>
                {e.label ? `${e.label} · ` : ''}
                {e.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="scale-h">
        <span>Jak mocno boli?</span>
        <span className="muted small">0 = brak · 10 = bardzo silny</span>
      </div>
      <div className="scale scale-11 scale-fit" role="radiogroup" aria-label="Natężenie bólu">
        {Array.from({ length: 11 }, (_, v) => (
          <button key={v} type="button" role="radio" aria-checked={level === v} className={level === v ? 'active' : ''} onClick={() => pickLevel(v)}>
            {v}
          </button>
        ))}
      </div>
      <p className="muted small pain-thresholds">Do 2: w porządku. 3–5: można ćwiczyć, jeśli nie narasta. 6 i więcej: lepiej skończyć.</p>
      <div className="field pain-where">
        <span>Gdzie boli?</span>
        <PainMap spots={spots} onChange={changeSpots} />
      </div>
      {!ready && <p className="muted small">Zaznacz, jak mocno boli (od 1 do 10), na skali albo na sylwetce.</p>}
      <div className="pain-stop-actions pain-three">
        <button type="button" className="pain-opt" disabled={!ready || lvl >= 6} onClick={() => ready && onGo(k, lvl, spots)}>
          <Icon name="play" size={18} />
          <span>
            Ćwiczę dalej
            <small>{lvl >= 6 ? 'przy bólu 6 i więcej lepiej nie' : 'zapisz i wróć do serii'}</small>
          </span>
        </button>
        <button type="button" className="pain-opt" disabled={!ready} onClick={() => ready && onSkip(k, lvl, spots)}>
          <Icon name="chevR" size={18} />
          <span>
            Pomijam to ćwiczenie
            <small>przejdź do następnego</small>
          </span>
        </button>
        <button type="button" className="pain-opt" disabled={!ready} onClick={() => ready && onStop(k, lvl, spots)}>
          <Icon name="x" size={18} />
          <span>
            Kończę trening
            <small>zrobione serie zostaną zapisane</small>
          </span>
        </button>
      </div>
    </Sheet>
  );
}

/** Po zgłoszeniu bólu: uspokojenie, próg i kontakt z trenerem. */
function PainAckSheet({ level, skipped, onClose }: { level: number; skipped: boolean; onClose: () => void }) {
  const { profile } = useTrainerProfile();
  const tel = profile.phone?.replace(/[^\d+]/g, '');
  return (
    <Sheet label="Wysłano do trenera" onClose={onClose}>
      <div className="pain-ack">
        <h2>Dobrze, że dajesz znać</h2>
        <p>
          Trener dostał wiadomość: ból {level}/10. {skipped ? 'To ćwiczenie jest pominięte, reszta treningu zostaje.' : 'Ćwicz dalej spokojnie.'}
        </p>
        <p className="muted small">{level <= 2 ? 'Do 2 to zwykle nic groźnego.' : 'Przy 3–5 można ćwiczyć, jeśli ból nie narasta i rano wraca do normy. Jeśli rośnie, pomiń ćwiczenie albo zakończ trening.'}</p>
        {profile.replyHours && <p className="muted small">Trener: {profile.replyHours}</p>}
        <div className="pain-ack-actions">
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onClose}>
            Wracam do treningu
          </button>
          {tel && (
            <a className="btn btn-secondary btn-block" href={`tel:${tel}`}>
              Zadzwoń do trenera
            </a>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** Prywatna notatka do ćwiczenia (wraca przy każdym treningu z tym ćwiczeniem; trener też ją widzi). */
function ExNoteSheet({ name, text: initial, onClose, onSave, title, hint }: { name: string; text: string; onClose: () => void; onSave: (text: string) => Promise<void>; title?: string; hint?: string }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet label="Notatka do ćwiczenia" onClose={onClose}>
      <div className="between sheet-top">
        <h2>{title ?? 'Twoja notatka'}</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <p className="muted small">
        {hint ?? `${name}: np. „siedzisko na 4”, „lewy kabel”. Pokaże się przy każdym treningu z tym ćwiczeniem. Trener też ją widzi.`}
      </p>
      <label className="field">
        <span>Notatka</span>
        <textarea className="input" rows={3} maxLength={300} value={text} placeholder="Ustawienie maszyny, chwyt, na co uważać…" onChange={(ev) => setText(ev.target.value)} autoFocus />
      </label>
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={busy || text.trim() === initial.trim()}
        onClick={async () => {
          setBusy(true);
          await onSave(text);
          setBusy(false);
        }}
      >
        {busy ? 'Zapisuję…' : 'Zapisz notatkę'}
      </button>
      {initial.trim() && (
        <button
          type="button"
          className="btn btn-ghost btn-block"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onSave('');
            setBusy(false);
          }}
        >
          Usuń notatkę
        </button>
      )}
    </Sheet>
  );
}
