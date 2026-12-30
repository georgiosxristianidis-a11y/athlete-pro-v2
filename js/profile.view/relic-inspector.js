// @ts-check
/* ════════════════════════════════════════════════════════
   relic-inspector.js — Interactive PR Relic Inspector (PR 3)
   ────────────────────────────────────────────────────────
   Lazily imported when the user taps any trophy card on
   «Серия и кубки». Features:
   · Memory-cached signed Rive 1.16 `.riv` ArrayBuffer
   · Gate-0 verified same-origin `@rive-app/canvas@2.61.0`
     via loadRiveRuntime() (zero duplicate WASM bloat, 0 CSP errors)
   · Live PRRelicVM Data Binding (Dark OLED + Light Paper)
   · Procedural Web Audio API foley (relic-audio.js)
   · Automatic pure SVG/CSS 2.5D fallback (prefers-reduced-motion,
     missing canvas, runtime error/timeout, or forceFallback)
   · Native Athlete Pro AIR / Cool Steel modal (.modal-overlay.sd-overlay)

   Zero DB.* calls (A15), zero raw innerHTML (AUD-1), zero emojis.
   ════════════════════════════════════════════════════════ */

import { getLang, tri } from '../locale.store.js';
import { dismissOverlay, esc, haptic, listenerGroup } from '../shared/utils.js';
import { attachSheet } from '../shared/sheet.js';
import { loadRiveRuntime } from '../shared/panda-rive.js';
import {
  isRelicAudioMuted,
  playRelicFlip,
  playRelicStamp,
  setRelicAudioMuted,
} from '../shared/relic-audio.js';
import { buildRelicCardData } from './passport-c.calc.js';
import { renderArtifactSvg } from './passport-c.js';

export const RELIC_RIV_URL = 'assets/relic-rive/pr-relic.riv';
const LOAD_TIMEOUT_MS = 8000;
const MAX_RIVE_DPR = 2;
const FAST_FRAME_MS = 16;
const SLOW_DPR_DROP_MS = 32;

/**
 * Compute next Canvas2D DPR and cooperative main-thread yield after a Rive draw.
 * Fast devices (<=16 ms/frame) run unthrottled 60 fps rAF at up to 2x DPR;
 * slow software rasterizers step down to 1x DPR and yield so UI taps stay instant.
 * @param {number} drawMs
 * @param {number} currentDpr
 * @returns {{ nextDpr: number, cooldownMs: number }}
 */
export function computeRelicFramePlan(drawMs, currentDpr) {
  const safeDpr = Number.isFinite(currentDpr) && currentDpr > 0 ? Math.min(currentDpr, MAX_RIVE_DPR) : 1;
  const ms = Number.isFinite(drawMs) && drawMs > 0 ? drawMs : 0;
  if (ms <= FAST_FRAME_MS) {
    return { nextDpr: safeDpr, cooldownMs: 0 };
  }
  const nextDpr = ms > SLOW_DPR_DROP_MS ? Math.min(safeDpr, 1) : safeDpr;
  const cooldownMs = Math.min(160, Math.max(24, Math.round(ms * 1.5)));
  return { nextDpr, cooldownMs };
}

/** @type {Promise<ArrayBuffer> | null} */
let _rivBufferP = null;

/** @type {{ close: () => void } | null} */
let _activeModal = null;

/**
 * Fetch and cache the signed `.riv` ArrayBuffer once per session.
 * Returns a fresh copy (`slice(0)`) so Rive instantiation never detaches cache.
 * @param {string} [url]
 * @param {(input: string) => Promise<{ ok: boolean, status?: number, arrayBuffer: () => Promise<ArrayBuffer> }>} [fetchImpl]
 * @returns {Promise<ArrayBuffer>}
 */
export async function fetchRelicRivBuffer(url = RELIC_RIV_URL, fetchImpl = fetch) {
  if (!_rivBufferP) {
    _rivBufferP = Promise.resolve()
      .then(() => fetchImpl(url))
      .then((res) => {
        if (!res || !res.ok) throw new Error(`Relic .riv HTTP ${res?.status ?? 'error'}`);
        return res.arrayBuffer();
      })
      .catch((err) => {
        _rivBufferP = null;
        throw err;
      });
  }
  const buf = await _rivBufferP;
  return buf.slice(0);
}

/** Reset cached `.riv` ArrayBuffer (for unit tests). */
export function clearRelicBufferCache() {
  _rivBufferP = null;
}

/**
 * Decide whether to use the lightweight pure SVG/CSS 2.5D fallback.
 * @param {{ reducedMotion?: boolean, forceFallback?: boolean, hasCanvas?: boolean }} [opts]
 * @returns {boolean}
 */
export function shouldUseRelicFallback(opts = {}) {
  if (opts.forceFallback) return true;
  if (opts.reducedMotion) return true;
  if (opts.hasCanvas === false) return true;
  return false;
}

/** @param {boolean} muted */
function _soundIconSvg(muted) {
  if (muted) {
    return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
      <line x1="23" y1="9" x2="17" y2="15"></line>
      <line x1="17" y1="9" x2="23" y2="15"></line>
    </svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
  </svg>`;
}

/** Carved geometric Panda Paw SVG for the 2.5D fallback Hanko seal. */
function _pawSealSvg() {
  return `<svg class="pc-fb-seal-svg" viewBox="0 0 64 64" width="52" height="52" aria-hidden="true">
    <circle class="pc-art-fill" cx="32" cy="32" r="28"/>
    <circle class="pc-art-rim-c" cx="32" cy="32" r="28" fill="none" stroke-width="2.2"/>
    <circle class="pc-art-rim-c" cx="32" cy="32" r="23" fill="none" stroke-width="1"/>
    <path class="pc-art-rim" d="M32 30c8 0 10 8 6 12-3 2-5 0-6 0s-3 2-6 0c-4-4-2-12 6-12z"/>
    <ellipse class="pc-art-rim" cx="21" cy="27" rx="3.2" ry="4.4" transform="rotate(-24 21 27)"/>
    <ellipse class="pc-art-rim" cx="28" cy="21" rx="3.4" ry="4.8" transform="rotate(-8 28 21)"/>
    <ellipse class="pc-art-rim" cx="36" cy="21" rx="3.4" ry="4.8" transform="rotate(8 36 21)"/>
    <ellipse class="pc-art-rim" cx="43" cy="27" rx="3.2" ry="4.4" transform="rotate(24 43 27)"/>
  </svg>`;
}

/**
 * Build pure SVG/CSS 2.5D two-sided fallback card markup (zero raw innerHTML).
 * @param {import('./passport-c.calc.js').RelicCardData} data
 * @returns {string}
 */
export function buildFallbackRelicMarkup(data) {
  const curve = data.curve;
  const lastPt = curve.points[curve.points.length - 1] || { x: 270, y: 38 };
  return `<div class="pc-relic-fb-scene" data-relic-fallback>
  <div class="pc-relic-fb-card" data-metal="${esc(data.metal)}">
    <div class="pc-relic-fb-face pc-relic-fb-front">
      <div class="pc-fb-corners">
        <span>${esc(data.cornerLeft)}</span>
        <span class="pc-fb-corner-accent">${esc(data.cornerRight)}</span>
      </div>
      <div class="pc-fb-vitrine" data-metal="${esc(data.metal)}">
        ${renderArtifactSvg(data.artifactKind, `fb-${data.ladderId}`, 72)}
      </div>
      <div class="pc-fb-title">${esc(data.title)}</div>
      <div class="pc-fb-hero">
        <span>${esc(data.heroValue)}</span><span class="pc-kpi-u">${esc(data.heroUnit)}</span>
      </div>
      <div class="pc-fb-sub">${esc(data.subtitle)}</div>
      <div class="pc-fb-badge">${esc(data.badgeText)}</div>
    </div>

    <div class="pc-relic-fb-face pc-relic-fb-back">
      <div class="pc-fb-proto-hdr">${esc(data.protocolHeader)}</div>
      <div class="pc-fb-proto-date">${esc(data.protocolDate)}</div>
      <div class="pc-eyebrow pc-fb-proto-eye">${esc(data.protocolEyebrow)}</div>
      <div class="pc-fb-proto-main">${esc(data.protocolMain)}</div>
      <div class="pc-fb-proto-line">${esc(data.protocolLine1)}</div>
      <div class="pc-fb-proto-sub">${esc(data.protocolLine2)}</div>
      ${
        curve.hasData
          ? `<svg class="pc-curve-svg pc-fb-curve" viewBox="0 0 280 76" aria-hidden="true">
              <rect class="pc-curve-band" x="10" y="${curve.bandTopY}" width="260" height="${curve.bandHeight}" rx="4"/>
              <line class="pc-curve-med" x1="10" y1="${curve.medianY}" x2="270" y2="${curve.medianY}"/>
              <polyline class="pc-curve-line" points="${curve.polyline}"/>
              <circle class="pc-curve-dot" cx="${lastPt.x}" cy="${lastPt.y}" r="3.4"/>
            </svg>`
          : ''
      }
      <div class="pc-fb-footer">
        <div>
          <div class="pc-fb-myth">${esc(data.mythTitle.replace('\n', ' '))}</div>
          <div class="pc-fb-myth-sub">${esc(data.mythSub)}</div>
        </div>
        <div class="pc-fb-seal" data-metal="${esc(data.metal)}" data-fb-seal>
          ${_pawSealSvg()}
        </div>
      </div>
    </div>
  </div>
</div>`;
}

/** @param {HTMLElement} parent @param {string} markup */
function _replaceMarkup(parent, markup) {
  const frag = document.createRange().createContextualFragment(markup);
  parent.replaceChildren(frag);
}

/**
 * Push all live PRRelicVM properties into a loaded Rive viewModelInstance.
 * @param {any} vm
 * @param {import('./passport-c.calc.js').RelicCardData} data
 * @param {boolean} isLight
 */
export function applyRelicViewModel(vm, data, isLight) {
  if (!vm) return;
  const setNum = (k, v) => { const p = vm.number?.(k); if (p) p.value = v; };
  const setBool = (k, v) => { const p = vm.boolean?.(k); if (p) p.value = v; };
  const setStr = (k, v) => { const p = vm.string?.(k); if (p) p.value = String(v ?? ''); };

  setBool('showSandboxControls', false);
  setBool('isLightTheme', Boolean(isLight));
  setNum('artifactType', data.artifactType);
  setNum('metalIndex', data.metalIndex);
  setStr('title', data.title);
  setStr('heroValue', data.heroValue);
  setStr('heroUnit', data.heroUnit);
  setStr('subtitle', data.subtitle);
  setStr('badgeText', data.badgeText);
  setStr('cornerLeft', data.cornerLeft);
  setStr('cornerRight', data.cornerRight);
  setStr('protocolHeader', data.protocolHeader);
  setStr('protocolDate', data.protocolDate);
  setStr('protocolEyebrow', data.protocolEyebrow);
  setStr('protocolMain', data.protocolMain);
  setStr('protocolLine1', data.protocolLine1);
  setStr('protocolLine2', data.protocolLine2);
  setStr('chartTitle', data.chartTitle);
  setStr('mythTitle', data.mythTitle);
  setStr('mythSub', data.mythSub);
  setStr('stampCta', data.stampCta);
  setStr('plateWeightLabel', data.plateWeightLabel);
}

/**
 * Open the interactive PR Relic Inspector modal for the selected trophy ladder.
 * @param {string} ladderId
 * @param {{
 *   workouts: ReadonlyArray<any>,
 *   oneRMs?: { bench?: number },
 *   profile?: { sex?: 'm'|'f' },
 *   metrics?: { weight?: number } | null,
 *   age?: number | null,
 *   now?: number
 * }} ctx
 * @param {{
 *   lang?: string,
 *   forceFallback?: boolean,
 *   reducedMotion?: boolean,
 *   loadRuntime?: () => Promise<any>,
 *   fetchBuffer?: () => Promise<ArrayBuffer>,
 *   timeoutMs?: number
 * }} [opts]
 * @returns {Promise<{ mode: 'rive'|'fallback', close: () => void, flip: () => void, stamp: () => void }>}
 */
export async function openRelicInspector(ladderId, ctx, opts = {}) {
  if (_activeModal) _activeModal.close();

  const lang = opts.lang || getLang() || 'ru';
  const data = buildRelicCardData(ladderId, ctx, lang);
  const isLight = typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'light';
  const mql = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null : null;
  const reducedMotion = opts.reducedMotion ?? Boolean(mql?.matches);
  const mutedInit = isRelicAudioMuted();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay sd-overlay pc-relic-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', data.title);
  overlay.dataset.relicModal = data.ladderId;

  const flipFrontLbl = tri('Оборот', 'Flip', 'Αναστροφή');
  const flipBackLbl = tri('Лицевая', 'Front', 'Μπροστά');
  const stampLbl = tri('Штамп лапы', 'Paw stamp', 'Σφραγίδα');

  _replaceMarkup(
    overlay,
    `<div class="modal-sheet pc-relic-sheet">
      <div class="modal-handle" aria-hidden="true"></div>
      <div class="pc-relic-head">
        <div class="pc-relic-head-copy">
          <div class="pc-eyebrow">${esc(data.rankLabel)}</div>
          <div class="pc-relic-title">${esc(data.title)}</div>
        </div>
        <div class="pc-relic-head-btns">
          <button type="button" class="btn-icon-sm pc-relic-icon-btn" data-relic-action="mute"
                  aria-pressed="${mutedInit ? 'true' : 'false'}"
                  aria-label="${esc(tri('Звук артефакта', 'Relic sound', 'Ήχος τεχνουργήματος'))}">
            ${_soundIconSvg(mutedInit)}
          </button>
          <button type="button" class="btn-icon-sm pc-relic-icon-btn" data-relic-action="close"
                  aria-label="${esc(tri('Закрыть', 'Close', 'Κλείσιμο'))}">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
      </div>

      <div class="pc-relic-stage" data-relic-stage data-relic-mode="loading"></div>

      <div class="pc-relic-actions">
        <button type="button" class="pc-relic-btn pc-relic-btn-secondary" data-relic-action="flip">
          <span data-relic-flip-lbl>${esc(flipFrontLbl)}</span>
        </button>
        <button type="button" class="pc-relic-btn pc-relic-btn-primary" data-relic-action="stamp">
          <span>${esc(stampLbl)}</span>
        </button>
      </div>
    </div>`
  );

  document.body.appendChild(overlay);

  const stage = /** @type {HTMLElement} */ (overlay.querySelector('[data-relic-stage]'));
  const flipLblEl = overlay.querySelector('[data-relic-flip-lbl]');
  const muteBtn = overlay.querySelector('[data-relic-action="mute"]');

  let dead = false;
  let isBack = false;
  /** @type {'rive'|'fallback'} */
  let mode = 'fallback';
  /** @type {any} */
  let riveInst = null;
  /** @type {any} */
  let vm = null;
  /** @type {ResizeObserver | null} */
  let ro = null;
  let rafId = 0;
  let coolTimer = 0;
  let activeDpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, MAX_RIVE_DPR);

  const docOn = listenerGroup(document);

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (coolTimer) {
      clearTimeout(coolTimer);
      coolTimer = 0;
    }
  }

  function drawAndSchedule() {
    rafId = 0;
    if (dead || !riveInst || document.hidden) return;
    const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let t0 = nowMs();
    riveInst.drawFrame?.();
    let drawMs = nowMs() - t0;
    let plan = computeRelicFramePlan(drawMs, activeDpr);
    if (plan.nextDpr < activeDpr) {
      activeDpr = plan.nextDpr;
      riveInst.resizeDrawingSurfaceToCanvas?.(activeDpr);
      t0 = nowMs();
      riveInst.drawFrame?.();
      drawMs = nowMs() - t0;
      plan = computeRelicFramePlan(drawMs, activeDpr);
    }
    if (dead || document.hidden) return;
    if (plan.cooldownMs <= 0) {
      rafId = requestAnimationFrame(drawAndSchedule);
    } else {
      coolTimer = window.setTimeout(() => {
        coolTimer = 0;
        if (!dead && riveInst && !document.hidden && !rafId) {
          rafId = requestAnimationFrame(drawAndSchedule);
        }
      }, plan.cooldownMs);
    }
  }

  function nudgeRender() {
    if (dead || !riveInst || mode !== 'rive' || document.hidden) return;
    if (coolTimer) {
      clearTimeout(coolTimer);
      coolTimer = 0;
    }
    if (!rafId) rafId = requestAnimationFrame(drawAndSchedule);
  }

  function syncFlipLabel() {
    if (flipLblEl) flipLblEl.textContent = isBack ? flipBackLbl : flipFrontLbl;
  }

  function mountFallback() {
    mode = 'fallback';
    stopLoop();
    if (riveInst) {
      try { riveInst.stopRendering?.(); } catch { /* ignore */ }
      try { riveInst.cleanup(); } catch { /* ignore */ }
      riveInst = null;
      vm = null;
    }
    stage.dataset.relicMode = 'fallback';
    _replaceMarkup(stage, buildFallbackRelicMarkup(data));
    const card = stage.querySelector('.pc-relic-fb-card');
    if (card) card.classList.toggle('is-flipped', isBack);
  }

  function flip() {
    if (dead) return;
    isBack = !isBack;
    syncFlipLabel();
    haptic(8);
    playRelicFlip();
    if (mode === 'rive' && vm) {
      vm.trigger?.('triggerFlip')?.trigger?.();
      nudgeRender();
    } else {
      const card = stage.querySelector('.pc-relic-fb-card');
      if (card) card.classList.toggle('is-flipped', isBack);
    }
  }

  function stamp() {
    if (dead) return;
    isBack = true;
    syncFlipLabel();
    haptic([10, 20, 14]);
    playRelicStamp();
    if (mode === 'rive' && vm) {
      vm.trigger?.('triggerStamp')?.trigger?.();
      nudgeRender();
    } else {
      const card = stage.querySelector('.pc-relic-fb-card');
      if (card) card.classList.add('is-flipped');
      const seal = stage.querySelector('[data-fb-seal]');
      if (seal) {
        seal.classList.remove('is-stamped');
        seal.getAnimations?.().forEach((a) => { a.cancel(); a.play(); });
        seal.classList.add('is-stamped');
      }
    }
  }

  function cleanup() {
    if (dead) return;
    dead = true;
    if (_activeModal === handle) _activeModal = null;
    stopLoop();
    docOn.release();
    ro?.disconnect();
    if (riveInst) {
      try { riveInst.stopRendering?.(); } catch { /* ignore */ }
      try { riveInst.cleanup?.(); } catch { /* ignore */ }
      riveInst = null;
      vm = null;
    }
  }

  // BACK-1: register modal sheet with hardware Back / Escape stack; gestures:false
  // preserves swipe-to-flip inside the Rive card while backdrop tap closes cleanly.
  const sheet = attachSheet(overlay, {
    id: 'relic-inspector',
    onClose: cleanup,
    dismiss: () => dismissOverlay(overlay),
    gestures: false,
  });

  function close() {
    sheet.close();
  }

  const handle = {
    get mode() { return mode; },
    close,
    flip,
    stamp,
  };
  _activeModal = handle;

  // Delegated clicks inside overlay (backdrop tap, close, flip, stamp, mute, fallback card tap)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) return close();
    const target = /** @type {HTMLElement | null} */ (e.target instanceof Element ? e.target.closest('[data-relic-action]') : null);
    const action = target?.dataset.relicAction;
    if (action === 'close') return close();
    if (action === 'flip') return flip();
    if (action === 'stamp') return stamp();
    if (action === 'mute') {
      const next = !isRelicAudioMuted();
      setRelicAudioMuted(next);
      haptic(4);
      if (muteBtn instanceof HTMLElement) {
        muteBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
        _replaceMarkup(muteBtn, _soundIconSvg(next));
      }
      return;
    }
    if (mode === 'fallback' && e.target instanceof Element && e.target.closest('.pc-relic-fb-card')) {
      if (!isBack) flip();
      else stamp();
    }
  });

  docOn.add('keydown', (e) => {
    if (/** @type {KeyboardEvent} */ (e).key === 'Escape') close();
  });
  docOn.add('visibilitychange', () => {
    if (dead || !riveInst) return;
    if (document.hidden) {
      stopLoop();
      riveInst.stopRendering?.();
    } else {
      riveInst.lastRenderTime = 0;
      nudgeRender();
    }
  });

  const testCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const hasCanvas = Boolean(testCanvas && typeof testCanvas.getContext === 'function');

  if (shouldUseRelicFallback({ reducedMotion, forceFallback: opts.forceFallback, hasCanvas })) {
    mountFallback();
    return handle;
  }

  // Attempt Gate-0 verified Rive Canvas runtime with cached ArrayBuffer; fail safely to 2.5D fallback
  const canvas = document.createElement('canvas');
  canvas.className = 'pc-relic-canvas';
  canvas.setAttribute('aria-label', data.title);
  const initBox = stage.getBoundingClientRect?.();
  canvas.width = Math.round(Math.max(300, initBox?.width || 340) * activeDpr);
  canvas.height = Math.round(Math.max(400, initBox?.height || 450) * activeDpr);
  stage.replaceChildren(canvas);

  let timer = 0;
  try {
    const [rive, buffer] = await Promise.race([
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Relic Rive timeout')), opts.timeoutMs ?? LOAD_TIMEOUT_MS);
      }),
      Promise.all([
        (opts.loadRuntime ?? loadRiveRuntime)(),
        (opts.fetchBuffer ?? fetchRelicRivBuffer)(),
      ]),
    ]);
    if (dead) return handle;

    await Promise.race([
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Relic Rive mount timeout')), opts.timeoutMs ?? LOAD_TIMEOUT_MS);
      }),
      new Promise((resolve, reject) => {
        const layout =
          typeof rive.Layout === 'function' && rive.Fit && rive.Alignment
            ? new rive.Layout({ fit: rive.Fit.FitWidth, alignment: rive.Alignment.Center })
            : undefined;
        riveInst = new rive.Rive({
          buffer,
          canvas,
          artboard: 'PR Relic',
          stateMachine: 'State Machine 1',
          layout,
          autoplay: true,
          autoBind: true,
          enableRiveAssetCDN: false,
          onLoad: () => {
            riveInst?.stopRendering?.();
            resolve(undefined);
          },
          onLoadError: (e) => reject(new Error(`Relic Rive error: ${e?.data ?? 'unknown'}`)),
        });
      }),
    ]);
    if (dead) {
      try { riveInst?.stopRendering?.(); } catch { /* ignore */ }
      try { riveInst?.cleanup?.(); } catch { /* ignore */ }
      return handle;
    }

    riveInst.stopRendering?.();
    vm = riveInst.viewModelInstance;
    if (!vm) throw new Error('Relic Rive: missing viewModelInstance');
    applyRelicViewModel(vm, data, isLight);

    const syncSurface = () => {
      if (dead || !riveInst) return;
      const cw = Math.round((canvas.clientWidth || 340) * activeDpr);
      const ch = Math.round((canvas.clientHeight || 450) * activeDpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        riveInst.resizeDrawingSurfaceToCanvas?.(activeDpr);
        riveInst.drawFrame?.();
      }
    };
    canvas.addEventListener('pointerdown', nudgeRender, { passive: true });
    canvas.addEventListener('pointerup', nudgeRender, { passive: true });
    riveInst.resizeDrawingSurfaceToCanvas?.(activeDpr);
    mode = 'rive';
    stage.dataset.relicMode = 'rive';
    drawAndSchedule();

    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => {
        if (dead || !riveInst || !canvas.clientWidth) return;
        syncSurface();
      });
      ro.observe(canvas);
    }
  } catch {
    if (!dead) mountFallback();
  } finally {
    clearTimeout(timer);
  }

  return handle;
}
