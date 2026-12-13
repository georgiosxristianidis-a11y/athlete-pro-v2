// @ts-check
/* ═══════════════════════════════════════════════════════════════════════════
   panda-atlas.js — Hybrid Video Atlas + WebP Stills + Priority FSM
   (вариант 'video-atlas' в VARIANT_DEFAULTS['panda-renderer'] / MascotHost)
   ───────────────────────────────────────────────────────────────────────────
   ЗАКОН ПЕРСОНАЖА:
     Панда никогда не тренируется. Ты потеешь — он ест.
     Он не хвалит с пустым ртом. Молчание сильнее реплики.
     Максимум 5 слов на реплику. Эмодзи запрещены — только SVG.

   Контракты Athlete Pro:
     1. Чистая логика (resolveMoodId, validateManifest, selectRenderMode,
        createMoodFSM, talkDurationMs) отделена от DOM и тестируется в Node.
     2. Все слушатели на window/document/video идут строго через listenerGroup
        из ./utils.js (0 сырых долгоживущих слушателей, 0 утечек).
     3. Неразрушающий монтаж в stageContainer (соседние кнопки FAB не трогает),
        0 innerHTML, истинная ленивая гидрация (requestIdleCallback) +
        preload="metadata" + Pre-decoded WebP Poster Bridge + video.seeking guard.
     4. Web Audio SFX через GainNode: 20ms fade-out при silent-мимике (judge)
        или выключении звука, защита от наложения.
   ═══════════════════════════════════════════════════════════════════════════ */

import { listenerGroup } from './utils.js';

export const SUPPORTED_SCHEMA_VERSION = 1;
export const MOOD_EVENT = 'ap-panda-mood';
export const TALK_MAX_WORDS = 5;
export const PANDA_ATLAS_MANIFEST_SRC = 'assets/panda-v2/atlas/panda-atlas.manifest.json';
export const PANDA_ATLAS_BASE_DIR = 'assets/panda-v2/';

const TALK_MS_PER_WORD = 420;
const TALK_MIN_MS = 700;
const EDGE_EPS = 0.02;

/**
 * Resolve legacy mood aliases (e.g. 'squint' -> 'squint_watch') cleanly.
 * @param {any} manifest
 * @param {string} moodId
 * @returns {string}
 */
export function resolveMoodId(manifest, moodId) {
  if (typeof moodId !== 'string' || !moodId) return '';
  if (manifest?.moods?.[moodId]) return moodId;
  const alias = manifest?.aliases?.[moodId];
  if (typeof alias === 'string' && manifest?.moods?.[alias]) return alias;
  return moodId;
}

/**
 * Strict manifest validation (rejects unknown future versions per GIO rule).
 * @param {any} manifest
 * @returns {{ ok: true, manifest: any } | { ok: false, error: string }}
 */
export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, error: 'Manifest must be an object' };
  }
  if (manifest.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported schemaVersion: ${String(manifest.schemaVersion)} (expected ${SUPPORTED_SCHEMA_VERSION})`,
    };
  }
  if (!manifest.moods || typeof manifest.moods !== 'object') {
    return { ok: false, error: 'Manifest missing moods table' };
  }
  const base = manifest.baseMood;
  if (!base || !manifest.moods[base]) {
    return { ok: false, error: `Invalid baseMood: ${String(base)}` };
  }
  const totalSec = Number(manifest.grid?.totalSec || manifest.atlas?.mp4?.durationSec || 0);
  if (!(totalSec > 0)) {
    return { ok: false, error: 'Invalid atlas duration' };
  }
  for (const [id, seg] of Object.entries(manifest.moods)) {
    if (typeof seg.in !== 'number' || typeof seg.out !== 'number') {
      return { ok: false, error: `${id}: in/out must be numbers` };
    }
    if (!(seg.in >= 0 && seg.in < seg.out && seg.out <= totalSec)) {
      return { ok: false, error: `${id}: segment [${seg.in}, ${seg.out}] out of [0, ${totalSec}]` };
    }
    if (typeof seg.still !== 'string' || !seg.still) {
      return { ok: false, error: `${id}: missing still path` };
    }
  }
  if (manifest.aliases && typeof manifest.aliases === 'object') {
    for (const [from, to] of Object.entries(manifest.aliases)) {
      if (typeof to !== 'string' || !manifest.moods[to]) {
        return { ok: false, error: `Invalid alias ${from} -> ${String(to)}` };
      }
    }
  }
  return { ok: true, manifest };
}

/**
 * Decide optimal rendering mode for current device constraints.
 * @param {{ reducedMotion?: boolean, saveData?: boolean, videoFailed?: boolean, forceMode?: 'auto'|'video-atlas'|'webp-stills' }} env
 * @returns {'video-atlas' | 'webp-stills'}
 */
export function selectRenderMode(env = {}) {
  if (env.forceMode === 'webp-stills') return 'webp-stills';
  if (env.videoFailed) return 'webp-stills';
  if (env.forceMode === 'video-atlas') return 'video-atlas';
  if (env.reducedMotion || env.saveData) return 'webp-stills';
  return 'video-atlas';
}

/**
 * Pure talk-wave duration calculator obeying the 5-word character law.
 * @param {any} manifest
 * @param {string} mood
 * @param {string} [text]
 * @returns {number}
 */
export function talkDurationMs(manifest, mood, text) {
  const id = resolveMoodId(manifest, mood);
  const seg = manifest?.moods?.[id];
  if (!seg || seg.silent) return 0;
  if (typeof text !== 'string') return 0;
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const capped = Math.min(words.length, TALK_MAX_WORDS);
  return Math.max(TALK_MIN_MS, capped * TALK_MS_PER_WORD);
}

/**
 * Pure Priority Finite State Machine with minDwellMs hysteresis.
 * @param {any} manifest
 * @param {{ minDwellMs?: number, now?: () => number }} [opts]
 */
export function createMoodFSM(manifest, opts = {}) {
  const check = validateManifest(manifest);
  if (!check.ok) throw new Error(check.error);

  const minDwellMs = typeof opts.minDwellMs === 'number' ? opts.minDwellMs : 700;
  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const baseMood = manifest.baseMood;

  let current = baseMood;
  let enteredAt = nowFn();
  let holdUntil = 0;
  let transitions = 0;
  let suppressed = 0;

  /**
   * @param {string} rawMood
   * @param {{ hold?: number, say?: string, force?: boolean, playSfx?: boolean }} [req]
   */
  function request(rawMood, req = {}) {
    const nextMood = resolveMoodId(manifest, rawMood);
    const seg = manifest.moods[nextMood];
    const tNow = nowFn();
    if (!seg) {
      return {
        accepted: false,
        reason: 'unknown_mood',
        mood: current,
        previous: current,
        talkMs: 0,
        holdMs: 0,
      };
    }

    const curSeg = manifest.moods[current];
    const elapsed = tNow - enteredAt;
    const holdActive = holdUntil > 0 && tNow < holdUntil;
    const dwellActive = elapsed < minDwellMs;
    const strictlyHigher = (seg.priority ?? 0) > (curSeg.priority ?? 0);
    const allowed = Boolean(req.force) || strictlyHigher || (!holdActive && !dwellActive);

    if (!allowed) {
      suppressed++;
      return {
        accepted: false,
        reason: holdActive ? 'hold_active' : 'min_dwell_active',
        mood: current,
        previous: current,
        talkMs: 0,
        holdMs: 0,
      };
    }

    const previous = current;
    current = nextMood;
    enteredAt = tNow;
    const holdMs = req.hold && req.hold > 0 && nextMood !== baseMood ? req.hold : 0;
    holdUntil = holdMs > 0 ? tNow + holdMs : 0;
    if (previous !== nextMood) transitions++;

    return {
      accepted: true,
      reason: previous === nextMood ? 'retriggered' : 'transitioned',
      mood: current,
      previous,
      talkMs: talkDurationMs(manifest, nextMood, req.say),
      holdMs,
    };
  }

  function expireHold() {
    const tNow = nowFn();
    if (holdUntil > 0 && tNow >= holdUntil && current !== baseMood) {
      holdUntil = 0;
      return request(baseMood, { force: true });
    }
    return null;
  }

  function getState() {
    return {
      mood: current,
      baseMood,
      enteredAt,
      holdUntil,
      minDwellMs,
      transitions,
      suppressed,
    };
  }

  return { request, expireHold, getState };
}

/** @param {string} baseUrl */
function createSfxPlayer(baseUrl) {
  /** @type {AudioContext | null} */
  let ctx = null;
  /** @type {AudioBufferSourceNode | null} */
  let activeSource = null;
  /** @type {GainNode | null} */
  let activeGain = null;
  /** @type {Map<string, AudioBuffer>} */
  const cache = new Map();
  let enabled = false;
  let playSeq = 0;

  function stop(fadeMs = 20) {
    playSeq++;
    const src = activeSource;
    const gain = activeGain;
    activeSource = null;
    activeGain = null;
    if (!src || !ctx) return;
    try {
      const now = ctx.currentTime;
      const fadeSec = Math.max(0.005, fadeMs / 1000);
      if (gain) {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value || 1), now);
        gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      }
      src.stop(now + fadeSec + 0.005);
    } catch {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    }
  }

  async function loadBuffer(relPath) {
    if (!ctx) {
      const AC = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (cache.has(relPath)) return cache.get(relPath);
    const url = new URL(relPath, baseUrl).href;
    const res = await fetch(url);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    const buf = await ctx.decodeAudioData(arr);
    cache.set(relPath, buf);
    return buf;
  }

  return {
    setEnabled(next) {
      enabled = Boolean(next);
      if (!enabled) stop(20);
      else if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    isEnabled() {
      return enabled;
    },
    stop,
    async play(relPath) {
      if (!enabled || !relPath) return;
      stop(15);
      const token = playSeq;
      try {
        const buf = await loadBuffer(relPath);
        if (!buf || !ctx || !enabled || token !== playSeq) return;
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        const now = ctx.currentTime;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.85, now + 0.015);
        src.buffer = buf;
        src.connect(gain);
        gain.connect(ctx.destination);
        activeSource = src;
        activeGain = gain;
        src.onended = () => {
          if (activeSource === src) {
            activeSource = null;
            activeGain = null;
          }
        };
        src.start(now);
      } catch {
        /* Autoplay or decode failure stays silent */
      }
    },
    destroy() {
      stop(10);
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
      cache.clear();
    },
  };
}

/** @type {Promise<any> | null} */
let _manifestPromise = null;

/**
 * Fetch and validate the production PANDA v2 manifest (cached in memory).
 * @param {string} [manifestUrl]
 */
export async function loadPandaAtlasManifest(manifestUrl = PANDA_ATLAS_MANIFEST_SRC) {
  if (!_manifestPromise) {
    _manifestPromise = fetch(manifestUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`Manifest HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        const check = validateManifest(data);
        if (!check.ok) throw new Error(check.error);
        return check.manifest;
      })
      .catch((err) => {
        _manifestPromise = null;
        throw err;
      });
  }
  return _manifestPromise;
}

/**
 * Attach the Hybrid Keyframe-Aligned Video Atlas + WebP Stills controller.
 * @param {HTMLElement} host
 * @param {any} manifest
 * @param {{
 *   baseUrl?: string,
 *   stageContainer?: HTMLElement,
 *   videoId?: string,
 *   preload?: 'none'|'metadata'|'auto',
 *   forceMode?: 'auto'|'video-atlas'|'webp-stills',
 *   reducedMotion?: boolean,
 *   saveData?: boolean,
 *   minDwellMs?: number,
 *   listenGlobalBus?: boolean,
 * }} [options]
 */
export function attachPandaAtlas(host, manifest, options = {}) {
  const check = validateManifest(manifest);
  if (!check.ok) throw new Error(check.error);

  const defaultBase =
    typeof location !== 'undefined' ? new URL(PANDA_ATLAS_BASE_DIR, location.href).href : PANDA_ATLAS_BASE_DIR;
  const baseUrl = options.baseUrl || defaultBase;
  const stageContainer = options.stageContainer || host;
  const videoPreload = options.preload || 'metadata';
  const fsm = createMoodFSM(manifest, { minDwellMs: options.minDwellMs ?? 700 });
  const sfx = createSfxPlayer(baseUrl);

  const forceMode = options.forceMode || 'auto';
  const reducedMotion =
    typeof options.reducedMotion === 'boolean'
      ? options.reducedMotion
      : typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData =
    typeof options.saveData === 'boolean'
      ? options.saveData
      : typeof navigator !== 'undefined' && Boolean(/** @type {any} */ (navigator).connection?.saveData);

  let videoFailed = false;
  let renderMode = selectRenderMode({ reducedMotion, saveData, videoFailed, forceMode });

  let dead = false;
  let isVisible = true;
  let holdTimer = 0;
  let talkTimer = 0;
  let seekBridgeTimer = 0;
  let idleHydrateTimer = 0;
  let idleHydrateIsRic = false;
  let vfcHandle = 0;
  let rafHandle = 0;
  let videoHydrated = false;

  stageContainer.querySelector?.(':scope > .panda-atlas-stage')?.remove?.();
  host.querySelector?.(':scope > .panda-atlas-talk')?.remove?.();

  const stage = document.createElement('div');
  stage.className = 'panda-atlas-stage';

  const stillImg = document.createElement('img');
  stillImg.className = 'panda-atlas-still';
  stillImg.alt = '';
  stillImg.setAttribute('aria-hidden', 'true');
  stillImg.decoding = 'async';

  const video = document.createElement('video');
  if (options.videoId) video.id = options.videoId;
  video.className = 'fab-video panda-atlas-video';
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.loop = false;
  video.preload = 'none';
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.setAttribute('aria-hidden', 'true');

  const talkEl = document.createElement('div');
  talkEl.className = 'talk panda-atlas-talk';
  talkEl.setAttribute('aria-hidden', 'true');
  const wave = document.createElement('span');
  wave.className = 'talk-wave';
  for (let i = 0; i < 5; i++) wave.appendChild(document.createElement('i'));
  talkEl.appendChild(wave);

  stage.appendChild(stillImg);
  stage.appendChild(video);
  stageContainer.appendChild(stage);
  host.appendChild(talkEl);

  const supportsRVFC = typeof video.requestVideoFrameCallback === 'function';
  /** @type {Set<string>} */
  const predecodedStills = new Set();

  function resolveAsset(relPath) {
    try {
      return new URL(relPath, baseUrl).href;
    } catch {
      return relPath;
    }
  }

  function predecodeAllStills() {
    if (dead || saveData || typeof Image === 'undefined') return;
    for (const seg of Object.values(manifest.moods)) {
      const url = resolveAsset(seg.still);
      if (predecodedStills.has(url)) continue;
      predecodedStills.add(url);
      const im = new Image();
      im.decoding = 'async';
      im.src = url;
      if (typeof im.decode === 'function') im.decode().catch(() => {});
    }
  }

  function updateStill(moodId) {
    const seg = manifest.moods[moodId];
    if (!seg) return;
    const url = resolveAsset(seg.still);
    if (stillImg.src !== url) stillImg.src = url;
    video.poster = url;
  }

  // Цель перемотки, пришедшая посреди video.seeking: новая запись currentTime
  // рвёт идущий декод (на слабом Android — рывок), а ранний return молча
  // терял бы смену мимики. Последняя цель побеждает и уходит на 'seeked'.
  /** @type {number|null} */
  let pendingSeekSec = null;

  function clearSeekBridge() {
    clearTimeout(seekBridgeTimer);
    seekBridgeTimer = 0;
    video.classList.remove('is-seeking');
  }

  function triggerTalk(ms) {
    clearTimeout(talkTimer);
    talkTimer = 0;
    talkEl.classList.remove('live');
    if (!(ms > 0)) return;
    void talkEl.offsetWidth;
    talkEl.classList.add('live');
    talkTimer = setTimeout(() => talkEl.classList.remove('live'), ms);
  }

  function seekTo(sec, bridgeWithStill = false) {
    if (video.readyState < 1) return;
    if (bridgeWithStill && Math.abs(video.currentTime - sec) > 0.05) {
      video.classList.add('is-seeking');
      clearTimeout(seekBridgeTimer);
      seekBridgeTimer = setTimeout(clearSeekBridge, 260);
    }
    if (video.seeking) {
      pendingSeekSec = sec;
      return;
    }
    pendingSeekSec = null;
    try {
      video.currentTime = sec;
    } catch {
      clearSeekBridge();
    }
  }

  function onSeeked() {
    if (dead) return;
    const next = pendingSeekSec;
    pendingSeekSec = null;
    if (next !== null && Math.abs(video.currentTime - next) > 0.01) {
      try {
        video.currentTime = next;
        return;
      } catch {
        /* откат ниже: снять мост */
      }
    }
    clearSeekBridge();
  }

  function stopLoop() {
    if (supportsRVFC && vfcHandle) {
      video.cancelVideoFrameCallback(vfcHandle);
      vfcHandle = 0;
    }
    if (rafHandle) {
      cancelAnimationFrame(rafHandle);
      rafHandle = 0;
    }
  }

  function clampTime(mediaTime) {
    if (dead || renderMode !== 'video-atlas' || video.readyState < 2 || video.seeking) return;
    const seg = manifest.moods[fsm.getState().mood];
    if (!seg) return;
    if (mediaTime >= seg.out - EDGE_EPS || mediaTime < seg.in - EDGE_EPS) {
      seekTo(seg.in, false);
    }
  }

  function startLoop() {
    if (dead || renderMode !== 'video-atlas' || document.hidden || !isVisible) return;
    stopLoop();
    if (supportsRVFC) {
      const onFrame = (_now, meta) => {
        vfcHandle = 0;
        if (dead || renderMode !== 'video-atlas' || video.paused || document.hidden || !isVisible) return;
        clampTime(meta.mediaTime);
        vfcHandle = video.requestVideoFrameCallback(onFrame);
      };
      vfcHandle = video.requestVideoFrameCallback(onFrame);
    } else {
      const onRaf = () => {
        rafHandle = 0;
        if (dead || renderMode !== 'video-atlas' || video.paused || document.hidden || !isVisible) return;
        clampTime(video.currentTime);
        rafHandle = requestAnimationFrame(onRaf);
      };
      rafHandle = requestAnimationFrame(onRaf);
    }
  }

  function hydrateVideo() {
    if (videoHydrated || dead || renderMode !== 'video-atlas') return;
    videoHydrated = true;
    video.preload = videoPreload;
    video.setAttribute('preload', videoPreload);
    video.src = resolveAsset(manifest.atlas.mp4.path);
    video.load?.();
    predecodeAllStills();
  }

  function cancelIdleHydration() {
    if (!idleHydrateTimer) return;
    if (idleHydrateIsRic && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleHydrateTimer);
    } else {
      clearTimeout(idleHydrateTimer);
    }
    idleHydrateTimer = 0;
    idleHydrateIsRic = false;
  }

  function scheduleIdleHydration() {
    if (videoHydrated || dead || renderMode !== 'video-atlas') return;
    cancelIdleHydration();
    const run = () => {
      idleHydrateTimer = 0;
      idleHydrateIsRic = false;
      if (dead || renderMode !== 'video-atlas') return;
      hydrateVideo();
      if (!document.hidden && isVisible) video.play?.().catch(() => {});
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleHydrateIsRic = true;
      idleHydrateTimer = window.requestIdleCallback(run, { timeout: 450 });
    } else {
      idleHydrateIsRic = false;
      idleHydrateTimer = setTimeout(run, 0);
    }
  }

  function applyRenderMode(deferHydration = false) {
    renderMode = selectRenderMode({ reducedMotion, saveData, videoFailed, forceMode });
    if (host.dataset) host.dataset.renderMode = renderMode;
    if (renderMode === 'webp-stills') {
      cancelIdleHydration();
      clearSeekBridge();
      stopLoop();
      video.pause?.();
      video.classList.remove('is-ready');
      updateStill(fsm.getState().mood);
      return;
    }
    if (deferHydration && !videoHydrated) {
      scheduleIdleHydration();
      return;
    }
    hydrateVideo();
    if (!document.hidden && isVisible) {
      const seg = manifest.moods[fsm.getState().mood];
      if (video.readyState >= 1) seekTo(seg.in, true);
      video.play?.().catch(() => {});
    }
  }

  function applyActiveMoodVisual(moodId) {
    const seg = manifest.moods[moodId];
    if (!seg) return;
    if (host.dataset) host.dataset.mood = moodId;
    updateStill(moodId);
    if (seg.silent || !seg.sfx) sfx.stop(20);
    if (renderMode === 'video-atlas' && video.readyState >= 1) seekTo(seg.in, true);
  }

  /** @param {string} moodId @param {{ hold?: number, say?: string, force?: boolean, playSfx?: boolean }} [req] */
  function set(moodId, req = {}) {
    if (dead) return { accepted: false, reason: 'destroyed' };
    const result = fsm.request(moodId, req);
    if (!result.accepted) return result;

    clearTimeout(holdTimer);
    holdTimer = 0;
    const seg = manifest.moods[result.mood];
    const changed = result.previous !== result.mood;
    if (host.dataset) host.dataset.mood = result.mood;
    updateStill(result.mood);
    triggerTalk(result.talkMs);

    if (renderMode === 'video-atlas') {
      hydrateVideo();
      if (video.readyState >= 1) seekTo(seg.in, changed);
      if (video.paused && !document.hidden && isVisible) video.play?.().catch(() => {});
    }

    if (seg.silent || !seg.sfx) sfx.stop(20);
    else if (changed || req.playSfx) sfx.play(seg.sfx);

    if (result.holdMs > 0) {
      holdTimer = setTimeout(() => {
        const back = fsm.expireHold();
        if (back && back.accepted) applyActiveMoodVisual(back.mood);
      }, result.holdMs + 10);
    }
    return result;
  }

  // Strictly listenerGroup — 0 raw window/document listeners (LEAK-1 ratchet compliant)
  const vidOn = listenerGroup(video);
  const docOn = listenerGroup(typeof document !== 'undefined' ? document : null);
  const winOn = listenerGroup(typeof window !== 'undefined' ? window : null);

  vidOn.add('loadedmetadata', () => {
    if (dead) return;
    const seg = manifest.moods[fsm.getState().mood];
    if (seg) seekTo(seg.in, false);
    if (renderMode === 'video-atlas' && !document.hidden && isVisible) video.play?.().catch(() => {});
  });
  vidOn.add('canplay', () => {
    if (!dead && renderMode === 'video-atlas') video.classList.add('is-ready');
  });
  vidOn.add('seeked', onSeeked);
  vidOn.add('play', () => {
    if (!dead && renderMode === 'video-atlas') {
      video.classList.add('is-ready');
      startLoop();
    }
  });
  vidOn.add('pause', stopLoop);
  vidOn.add('timeupdate', () => clampTime(video.currentTime));
  vidOn.add('ended', () => {
    if (dead || renderMode !== 'video-atlas') return;
    const seg = manifest.moods[fsm.getState().mood];
    if (seg) seekTo(seg.in, false);
    if (!document.hidden && isVisible) video.play?.().catch(() => {});
  });
  vidOn.add('error', () => {
    clearSeekBridge();
    videoFailed = true;
    applyRenderMode(false);
  });

  docOn.add('visibilitychange', () => {
    if (dead) return;
    if (document.hidden) {
      video.pause?.();
      sfx.stop(15);
      stopLoop();
    } else if (renderMode === 'video-atlas' && isVisible) {
      video.play?.().catch(() => {});
    }
  });
  docOn.add(
    'pointerdown',
    () => {
      if (!dead && renderMode === 'video-atlas' && video.paused && !document.hidden && isVisible) {
        video.play?.().catch(() => {});
      }
    },
    { once: true, passive: true }
  );

  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          isVisible = Boolean(entries[0]?.isIntersecting);
          if (dead || renderMode !== 'video-atlas') return;
          if (isVisible && !document.hidden) video.play?.().catch(() => {});
          else {
            video.pause?.();
            stopLoop();
          }
        })
      : null;
  io?.observe(host);

  if (options.listenGlobalBus !== false) {
    winOn.add(MOOD_EVENT, (e) => {
      const d = /** @type {CustomEvent} */ (e)?.detail;
      if (!d || !d.mood) return;
      set(d.mood, { hold: d.hold, say: d.say, force: d.force, playSfx: d.playSfx });
    });
  }

  const initialMood = fsm.getState().mood;
  if (host.dataset) host.dataset.mood = initialMood;
  updateStill(initialMood);
  applyRenderMode(true);

  function destroy() {
    if (dead) return;
    dead = true;
    pendingSeekSec = null;
    cancelIdleHydration();
    clearSeekBridge();
    stopLoop();
    clearTimeout(holdTimer);
    clearTimeout(talkTimer);
    video.pause?.();
    video.removeAttribute?.('src');
    video.load?.();
    vidOn.release();
    docOn.release();
    winOn.release();
    io?.disconnect();
    sfx.destroy();
    stage.remove?.();
    talkEl.remove?.();
  }

  return {
    set,
    setSoundEnabled: (v) => sfx.setEnabled(v),
    isSoundEnabled: () => sfx.isEnabled(),
    getState: () => fsm.getState(),
    videoEl: video,
    destroy,
  };
}
