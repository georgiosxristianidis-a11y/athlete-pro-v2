// @ts-check
/**
 * panda-rive.js — Rive-панда (флаг `panda-rive`, OFF). Контракт контроллера как у
 * `attachPandaRig`. Физика взгляда и настроений общая с ригом, Rive только рисует.
 * Рантайм и .riv грузятся с того же origin, лениво и вне прекеша.
 */
import {
  MOOD_EVENT, applyRigMood, clearRigHoverLook, createRigPhysics, setRigHoverLook,
  stepRigPhysics, triggerBlinkState, triggerBreathPulseState, triggerSniffState,
} from './panda-rig-physics.js';
import { listenerGroup } from './utils.js';

export const RUNTIME_VERSION = '2.61.0';
export const PANDA_RIVE_DIR = 'assets/panda-rive/';
const LOAD_TIMEOUT_MS = 15000;
const POSTER_SRC = 'assets/panda-rig/face-1x1-rest.webp';
/** Настроение физики -> булев вход PandaCoachVM. `chew` в физике = покой, а в файле Rive
 * это жевание с качанием головы: вход держим в false, тогда скрипт сам уходит в `idle`. */
const VM_MOODS = Object.freeze({ cheer: 'cheer', watch: 'watch', squint: 'squint_watch', judge: 'judge' });
/** Полный взгляд вбок тянет за собой голову: наклон и сдвиг читаются как качание. */
const LOOK_X_GAIN = 0.5;

/** @type {Promise<any>|null} */
let _runtimeP = null;

/** Рантайм — UMD, поэтому тегом `<script>`; при ошибке промис сбрасывается. */
export function loadRiveRuntime() {
  _runtimeP ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${PANDA_RIVE_DIR}rive-${RUNTIME_VERSION}.js`;
    s.onload = () => {
      const rive = /** @type {any} */ (window).rive;
      if (!rive) return reject(new Error('Rive runtime: no global'));
      // Оба адреса: без запасного Rive уходит на внешний CDN.
      const abs = (f) => new URL(PANDA_RIVE_DIR + f, document.baseURI).href;
      rive.RuntimeLoader.setWasmUrl(abs(`rive-${RUNTIME_VERSION}.wasm`));
      rive.RuntimeLoader.setWasmFallbackUrl(abs(`rive_fallback-${RUNTIME_VERSION}.wasm`));
      resolve(rive);
    };
    s.onerror = () => { s.remove(); reject(new Error('Rive runtime failed to load')); };
    document.head.appendChild(s);
  }).catch((err) => { _runtimeP = null; throw err; });
  return _runtimeP;
}

/**
 * @param {HTMLElement} host
 * @param {{ stageContainer?: HTMLElement, mirrorCanvas?: HTMLCanvasElement|null, fallbackSize?: number,
 *   listenGlobalBus?: boolean, startPaused?: boolean, reducedMotion?: boolean, timeoutMs?: number,
 *   loadRuntime?: () => Promise<any>, onDestroy?: () => void }} [opts]
 * @returns {Promise<any>} контроллер после загрузки; ошибка или таймаут = reject
 */
export async function attachPandaRive(host, opts = {}) {
  const stage = opts.stageContainer || host;
  const mql = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
  const physics = createRigPhysics(0, 0);
  physics.reduceMotion = opts.reducedMotion ?? Boolean(mql?.matches);

  const canvas = document.createElement('canvas');
  canvas.className = 'panda-rive-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.visibility = 'hidden';
  canvas.width = canvas.height = Math.round((opts.fallbackSize || 64) * Math.min(window.devicePixelRatio || 1, 2.5));
  const poster = document.createElement('img');
  poster.className = 'panda-rive-poster';
  poster.src = POSTER_SRC;
  poster.alt = '';
  stage.append(poster, canvas);

  const talkEl = document.createElement('div');
  talkEl.className = 'talk panda-rig-talk';
  talkEl.setAttribute('aria-hidden', 'true');
  const wave = document.createElement('span');
  wave.className = 'talk-wave';
  for (let i = 0; i < 5; i++) wave.appendChild(document.createElement('i'));
  talkEl.appendChild(wave);
  host.appendChild(talkEl);

  let dead = false, ready = false, visible = true;
  let externalPaused = Boolean(opts.startPaused);
  let mirror = opts.mirrorCanvas || null;
  let nudgeY = 0, talkTimer = 0;
  /** @type {any} */ let r = null;
  /** @type {any} */ let vm = null;
  /** @type {ResizeObserver|null} */ let ro = null;
  /** @type {IntersectionObserver|null} */ let io = null;
  const dpr = () => Math.min(window.devicePixelRatio || 1, 2.5);
  const isPaused = () => dead || !ready || externalPaused || physics.reduceMotion || !visible || document.hidden;

  function pushInputs() {
    const put = (kind, name, value) => { const p = vm?.[kind](name); if (p && p.value !== value) p.value = value; };
    put('boolean', 'chew', false);
    for (const [mood, input] of Object.entries(VM_MOODS)) put('boolean', input, physics.activeMood === mood);
    put('number', 'lookX', physics.gaze * LOOK_X_GAIN);
    put('number', 'lookY', Math.max(-1, Math.min(1, physics.smoothPtrY + nudgeY)));
  }

  function copyMirror() {
    if (dead || !mirror || mirror.isConnected === false) return;
    const box = mirror.getBoundingClientRect();
    const w = Math.round(Math.max(24, box.width || 44) * dpr());
    const h = Math.round(Math.max(24, box.height || 44) * dpr());
    if (mirror.width !== w || mirror.height !== h) { mirror.width = w; mirror.height = h; }
    const ctx = mirror.getContext('2d');
    if (!ctx || !canvas.width) return;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(canvas, 0, 0, w, h);
  }

  let settling = false, lastTs = 0;
  function onAdvance() {
    if (dead || settling) return;
    const now = performance.now();
    const dt = lastTs ? Math.min(0.1, (now - lastTs) / 1000) : 0;
    lastTs = now;
    copyMirror(); // прошлый кадр: текущий ещё не нарисован
    stepRigPhysics(physics, dt);
    nudgeY *= Math.exp(-dt * 5);
    pushInputs();
  }

  /** Неподвижный кадр в итоговой позе: пружины внутри Rive доводим шагами по 33 мс. */
  function settle() {
    if (dead || !ready) return;
    settling = true;
    pushInputs();
    for (let i = 0; i < 24; i++) {
      r.lastRenderTime = Math.max(1, Number(document.timeline?.currentTime ?? performance.now()) - 33);
      r.drawFrame();
    }
    settling = false;
    requestAnimationFrame(copyMirror);
  }

  function sync() {
    if (dead || !ready) return;
    r.stopRendering();
    if (isPaused()) return;
    r.lastRenderTime = 0; // иначе первый кадр получит всю паузу одним шагом
    lastTs = 0;
    r.startRendering();
  }

  function set(mood, req = {}) {
    if (dead) return { accepted: false, mood: physics.activeMood, talkMs: 0 };
    const res = applyRigMood(physics, mood, req);
    if (!res.accepted) return res;
    clearTimeout(talkTimer);
    talkEl.classList.toggle('live', res.talkMs > 0);
    if (res.talkMs > 0) talkTimer = window.setTimeout(() => talkEl.classList.remove('live'), res.talkMs);
    if (physics.reduceMotion) settle();
    return res;
  }

  function setReduceMotion(on) {
    physics.reduceMotion = Boolean(on);
    sync();
    if (physics.reduceMotion) { stepRigPhysics(physics, 0.016); settle(); }
  }

  const winOn = listenerGroup(window);
  const docOn = listenerGroup(document);
  const mqlOn = listenerGroup(mql);

  function destroy() {
    if (dead) return;
    dead = true;
    clearTimeout(talkTimer);
    for (const g of [winOn, docOn, mqlOn]) g.release();
    ro?.disconnect();
    io?.disconnect();
    try { r?.cleanup(); } catch { /* рантайм мог не догрузиться */ }
    for (const el of [canvas, poster, talkEl]) el.remove();
    opts.onDestroy?.();
  }

  docOn.add('visibilitychange', sync);
  mqlOn.add('change', (e) => setReduceMotion(/** @type {MediaQueryListEvent} */ (e).matches));
  // Шину слушаем до загрузки: приветствие пустого экрана приходит раньше рантайма.
  if (opts.listenGlobalBus !== false) {
    winOn.add(MOOD_EVENT, (e) => {
      const d = /** @type {CustomEvent} */ (e).detail;
      if (d?.mood) set(d.mood, { hold: d.hold, say: d.say });
    });
  }

  let timer = 0;
  try {
    await Promise.race([
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Rive load timeout')), opts.timeoutMs ?? LOAD_TIMEOUT_MS);
      }),
      (opts.loadRuntime ?? loadRiveRuntime)().then((rive) => new Promise((resolve, reject) => {
        if (dead) return;
        r = new rive.Rive({
          src: `${PANDA_RIVE_DIR}panda-coach.riv`,
          canvas,
          artboard: 'PandaCoach',
          stateMachine: 'State Machine 1',
          autoplay: true,
          autoBind: true,
          shouldDisableRiveListeners: true,
          enableRiveAssetCDN: false,
          onLoad: () => resolve(undefined),
          onLoadError: (e) => reject(new Error(`Rive load error: ${e?.data ?? 'unknown'}`)),
          onAdvance,
        });
      })),
    ]);
    vm = r.viewModelInstance;
    if (!vm) throw new Error('Rive: view model is not bound');
  } catch (err) {
    destroy();
    throw err;
  } finally {
    clearTimeout(timer);
  }

  ready = true;
  const showDock = vm.boolean('showDock');
  if (showDock) showDock.value = false;
  r.resizeDrawingSurfaceToCanvas(dpr());
  sync();
  if (isPaused()) settle();
  canvas.style.visibility = '';
  poster.remove();

  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => {
      if (dead || !canvas.clientWidth) return;
      r.resizeDrawingSurfaceToCanvas(dpr());
      if (isPaused()) settle();
    });
    ro.observe(canvas);
  }
  if (typeof IntersectionObserver === 'function') {
    io = new IntersectionObserver((entries) => {
      if (!host.isConnected) return destroy();
      const next = Boolean(entries.at(-1)?.isIntersecting);
      if (next !== visible) { visible = next; sync(); }
    });
    io.observe(host);
  }

  const still = () => { if (physics.reduceMotion) settle(); };
  return {
    set,
    setReduceMotion,
    pause: () => { if (!dead && !externalPaused) { externalPaused = true; sync(); } },
    resume: () => { if (!dead && externalPaused) { externalPaused = false; sync(); } },
    isPaused: () => externalPaused,
    setHoverLook: (gaze, squint = 0.24) => { if (!dead) { setRigHoverLook(physics, gaze, squint); still(); } },
    clearHoverLook: () => { if (!dead) { clearRigHoverLook(physics); still(); } },
    // Входов моргания и вдоха в файле нет: короткий кивок взглядом.
    triggerBlink: () => { triggerBlinkState(physics); nudgeY = 0.35; },
    triggerSniff: (dbl = false, k = 0.26) => { triggerSniffState(physics, dbl, k); nudgeY = -0.4; },
    triggerBreathPulse: (k = 0.26) => { triggerBreathPulseState(physics, k); nudgeY = 0.25; },
    setMirrorCanvas: (cv) => { mirror = cv || null; copyMirror(); },
    setPointer: (x, y) => {
      physics.pointerX = Math.max(-1, Math.min(1, Number(x) || 0));
      physics.pointerY = Math.max(-1, Math.min(1, Number(y) || 0));
    },
    getState: () => ({ ...physics, webglReady: false, paused: externalPaused }),
    canvas,
    lifeWarp: null,
    destroy,
  };
}
