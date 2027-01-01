/**
 * Wykrywanie sylwetki w przeglądarce (MediaPipe Pose Landmarker). Ładowane dopiero po „Licz kamerą”:
 * - kod i silnik WASM są w paczce aplikacji (osobny plik, ok. 0,5 MB JS + 14 MB WASM, pobierany tylko tu),
 * - model „pose_landmarker_lite” (ok. 5,8 MB) z oficjalnego serwera Google (storage.googleapis.com).
 * Obraz z kamery jest analizowany na telefonie. Nic nie jest wysyłane ani nagrywane.
 */
import type { Pt } from '../lib/repCounter';

export const POSE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export interface PoseEngine {
  detect(video: HTMLVideoElement, ms: number): Pt[] | null;
  close(): void;
}

let pending: Promise<PoseEngine> | null = null;

/** Model z pamięci podręcznej przeglądarki (pobierany raz); bez Cache API — zwykłe pobranie. */
async function modelBytes(): Promise<Uint8Array> {
  const get = async () => {
    const r = await fetch(POSE_MODEL_URL);
    if (!r.ok) throw new Error(`model ${r.status}`);
    return r;
  };
  try {
    const c = await caches.open('fitowa-pose-v1');
    let r = await c.match(POSE_MODEL_URL);
    if (!r) {
      r = await get();
      await c.put(POSE_MODEL_URL, r.clone()).catch(() => undefined);
    }
    return new Uint8Array(await r.arrayBuffer());
  } catch {
    return new Uint8Array(await (await get()).arrayBuffer());
  }
}

/** Tryb pokazowy (tylko w wersji deweloperskiej): sztuczna sylwetka robiąca przysiady, do zrzutów i testów bez kamery. */
export function simMode(): boolean {
  try {
    return import.meta.env.DEV && localStorage.getItem('fitowa-cam-sim') === '1';
  } catch {
    return false;
  }
}

/** Sztuczna sylwetka z boku: przysiad co ~2,4 s (co trzecie powtórzenie płytkie). */
export function simPose(ms: number): Pt[] {
  const t = ms / 1000;
  const cyc = Math.floor(t / 2.4);
  const ph = (t % 2.4) / 2.4;
  const depth = cyc % 3 === 2 ? 0.45 : 1;
  const k = Math.sin(Math.PI * Math.min(1, ph / 0.8)) ** 2 * depth; // 0 stoi … 1 pełny przysiad
  const knee = 172 - 85 * k;
  const lm: Pt[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.2 }));
  const an = { x: 0.55, y: 0.86, visibility: 0.95 };
  // podudzie lekko pochylone do przodu, udo obrócone o kąt kolana (biodro z tyłu)
  const shin = (-8 - 22 * k) * (Math.PI / 180);
  const kn = { x: an.x - 0.2 * Math.sin(shin), y: an.y - 0.2 * Math.cos(shin), visibility: 0.95 };
  const down = Math.atan2(an.x - kn.x, an.y - kn.y);
  const th = down - (knee * Math.PI) / 180;
  const hip = { x: kn.x + 0.21 * Math.sin(th), y: kn.y + 0.21 * Math.cos(th), visibility: 0.95 };
  const lean = (15 + 30 * k) * (Math.PI / 180);
  const sh = { x: hip.x + 0.27 * Math.sin(lean), y: hip.y - 0.27 * Math.cos(lean), visibility: 0.95 };
  lm[0] = { x: sh.x + 0.03, y: sh.y - 0.08, visibility: 0.95 };
  lm[11] = sh;
  lm[13] = { x: sh.x + 0.09, y: sh.y + 0.05, visibility: 0.9 };
  lm[15] = { x: sh.x + 0.17, y: sh.y + 0.02, visibility: 0.9 };
  lm[23] = hip;
  lm[25] = kn;
  lm[27] = an;
  lm[31] = { x: an.x + 0.08, y: an.y + 0.01, visibility: 0.9 };
  return lm;
}

export function loadPose(): Promise<PoseEngine> {
  if (simMode()) return Promise.resolve({ detect: (_v, ms) => simPose(ms), close: () => undefined });
  if (pending) return pending;
  pending = (async () => {
    const [{ PoseLandmarker }, loader, binary, model] = await Promise.all([
      import('@mediapipe/tasks-vision'),
      import('@mediapipe/tasks-vision/vision_wasm_internal.js?url'),
      import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'),
      modelBytes(),
    ]);
    const fileset = { wasmLoaderPath: loader.default, wasmBinaryPath: binary.default };
    const make = (delegate: 'GPU' | 'CPU') =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: model, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    let lm;
    try {
      lm = await make('GPU');
    } catch {
      lm = await make('CPU');
    }
    let last = -1;
    return {
      detect(video: HTMLVideoElement, ms: number) {
        if (video.readyState < 2) return null;
        const ts = ms <= last ? last + 1 : ms; // znaczniki czasu muszą rosnąć
        last = ts;
        const r = lm.detectForVideo(video, ts);
        const p = r.landmarks?.[0];
        return p && p.length ? p.map((q) => ({ x: q.x, y: q.y, z: q.z, visibility: q.visibility })) : null;
      },
      close() {
        // silnik zostaje w pamięci na kolejne serie tego treningu
      },
    };
  })();
  pending.catch(() => (pending = null));
  return pending;
}

/** Jedno zdjęcie (198): punkty ciała i maska sylwetki. Silnik zwalnia się od razu po użyciu. Zdjęcie nie opuszcza telefonu. */
export async function poseOfImage(img: HTMLCanvasElement): Promise<{ pts: Pt[] | null; mask: { data: Float32Array; w: number; h: number } | null }> {
  const [{ PoseLandmarker }, loader, binary, model] = await Promise.all([
    import('@mediapipe/tasks-vision'),
    import('@mediapipe/tasks-vision/vision_wasm_internal.js?url'),
    import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'),
    modelBytes(),
  ]);
  const lm = await PoseLandmarker.createFromOptions({ wasmLoaderPath: loader.default, wasmBinaryPath: binary.default }, { baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 1, outputSegmentationMasks: true });
  try {
    const r = lm.detect(img);
    const p = r.landmarks?.[0];
    const m = r.segmentationMasks?.[0];
    const mask = m ? { data: m.getAsFloat32Array().slice(), w: m.width, h: m.height } : null;
    m?.close();
    return { pts: p?.length ? p.map((q) => ({ x: q.x, y: q.y, z: q.z, visibility: q.visibility })) : null, mask };
  } finally {
    lm.close();
  }
}

/** Odcinki szkieletu do rysowania (indeksy MediaPipe Pose). */
export const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32],
];
