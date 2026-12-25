// @ts-check
/**
 * mascot-host.js — единый хост рендера FAB-маскота P.A.N.D.A.
 *
 * Архитектурные контракты:
 *  1) Строго ленивый `import()` для `./panda-video.js`, `./panda-mood.js`,
 *     `./panda-atlas.js` и `./panda-rig.js` — нулевое влияние на boot-граф (`test/boot-graph.test.js`).
 *  2) Error Boundary (`try / catch`): любая ошибка инициализации видео/мимики/атласа/рига
 *     откатывает FAB на безопасный SVG и прячет кнопку звука, не ломая экран.
 *  3) Ни одного `innerHTML`: все SVG и `<video>` строятся через DOM API
 *     (`createElementNS` / `createElement` / `replaceChildren`), `preload`
 *     строго `'metadata'`.
 */
import { flag, variant } from '../flags.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

let _errorLogged = false;

/**
 * Единая точка вычисления активного рендера FAB-маскота.
 * При `'auto'` при включённом `panda-rig-fab` возвращает `'rig-25d'`,
 * иначе побитно повторяет прежнюю матрицу `fab-video` + `panda-moods`.
 * @param {{ renderer?: string, pandaRive?: boolean, pandaRig?: boolean, fabVideo?: boolean, pandaMoods?: boolean }} [opts]
 * @returns {'svg'|'video-linear'|'video-moods'|'video-atlas'|'rig-25d'|'rive'}
 */
export function resolvePandaRenderer(opts = {}) {
  const raw = opts.renderer ?? variant('panda-renderer');
  if (
    raw === 'svg' ||
    raw === 'video-linear' ||
    raw === 'video-moods' ||
    raw === 'video-atlas' ||
    raw === 'rig-25d' ||
    raw === 'rive'
  ) {
    return raw;
  }
  if (opts.pandaRive ?? flag('panda-rive')) return 'rive';
  const rigOn = opts.pandaRig ?? flag('panda-rig-fab');
  if (rigOn) return 'rig-25d';
  const videoOn = opts.fabVideo ?? flag('fab-video');
  if (!videoOn) return 'svg';
  const moodsOn = opts.pandaMoods ?? flag('panda-moods');
  return moodsOn ? 'video-moods' : 'video-linear';
}

/**
 * Безопасный DOM-узел SVG для статичного FAB или отката Error Boundary.
 * @param {string} [engine]
 * @returns {SVGSVGElement}
 */
export function buildFabSvgNode(engine) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  if (engine === 'gemini' || engine === 'anthropic' || engine === 'claude') {
    svg.setAttribute('width', '32');
    svg.setAttribute('height', '32');
    svg.setAttribute('viewBox', '0 0 32 32');
    const path = document.createElementNS(SVG_NS, 'path');
    if (engine === 'gemini') {
      path.setAttribute('d', 'M16 4L28 16L16 28L4 16L16 4Z');
      path.setAttribute('fill', 'var(--c-gemini)');
    } else {
      path.setAttribute('d', 'M16 4L22 16L16 28L10 16L16 4Z');
      path.setAttribute('fill', 'var(--c-accent)');
    }
    svg.appendChild(path);
    return svg;
  }

  svg.setAttribute('width', '24');
  svg.setAttribute('height', '24');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of [
    'M12 2a10 10 0 0 1 10 10c0 5.523-4.477 10-10 10S2 17.523 2 12A10 10 0 0 1 12 2z',
    'M12 8v4',
    'M12 16h.01',
  ]) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

/**
 * Создаёт `<video id="claude-fab-video">` строго с `preload="metadata"`.
 * @param {string} src
 * @param {string} poster
 * @returns {HTMLVideoElement}
 */
export function buildFabVideoNode(src, poster) {
  const video = document.createElement('video');
  video.id = 'claude-fab-video';
  video.className = 'fab-video';
  video.autoplay = true;
  video.loop = true;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.setAttribute('autoplay', '');
  video.setAttribute('loop', '');
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.setAttribute('preload', 'metadata');
  video.setAttribute('src', src);
  video.setAttribute('poster', poster);
  video.setAttribute('aria-hidden', 'true');
  return video;
}

/**
 * Корректно освобождает активный контроллер маскота (`attachMood` при
 * `prefers-reduced-motion`, `panda-atlas` rVFC/AudioContext и др.)
 * перед удалением или пересборкой контейнера FAB.
 * @param {Element|null} container
 */
export function destroyFabMascot(container) {
  const slot = /** @type {any} */ (container);
  if (!slot) return;
  if (typeof slot._mascotDestroy === 'function') {
    try {
      slot._mascotDestroy();
    } catch {
      /* ignore teardown errors */
    }
    slot._mascotDestroy = null;
  }
  slot._mascotCtrl = null;
  if (slot._pandaAtlasCtrl) {
    try {
      slot._pandaAtlasCtrl.destroy?.();
    } catch {
      /* ignore teardown errors */
    }
    slot._pandaAtlasCtrl = null;
  }
}

/**
 * Приостанавливает активный 2.5D-риг на контейнере FAB (останавливает rAF и
 * освобождает WebGL-контекст) — гарантия ≤ 1 активного WebGL-контекста при
 * открытом P.A.N.D.A. Core.
 * @param {Element|null} container
 */
export function pauseFabMascot(container) {
  if (container) /** @type {any} */ (container)._mascotPaused = true;
  const ctrl = /** @type {any} */ (container)?._mascotCtrl;
  if (typeof ctrl?.pause === 'function') {
    try {
      ctrl.pause();
    } catch {
      /* ignore pause errors */
    }
  }
}

/**
 * Возобновляет 2.5D-риг на контейнере FAB после закрытия P.A.N.D.A. Core.
 * @param {Element|null} container
 */
export function resumeFabMascot(container) {
  if (container) /** @type {any} */ (container)._mascotPaused = false;
  const ctrl = /** @type {any} */ (container)?._mascotCtrl;
  if (typeof ctrl?.resume === 'function') {
    try {
      ctrl.resume();
    } catch {
      /* ignore resume errors */
    }
  }
}

/**
 * Откат FAB на безопасный SVG (выключает `.video-mode` и прячет звук).
 * @param {Element|null} container
 * @param {Element|null} fab
 * @param {Element|null} contentEl
 * @param {string} [engine]
 */
function _fallbackToSvg(container, fab, contentEl, engine) {
  destroyFabMascot(container);
  if (contentEl) contentEl.replaceChildren(buildFabSvgNode(engine));
  fab?.classList?.remove('video-mode');
  const sndBtn = /** @type {HTMLElement|null} */ (container?.querySelector?.('.fab-sound-btn') ?? null);
  if (sndBtn) sndBtn.hidden = true;
}

/**
 * Монтирует выбранный рендер FAB внутри `try / catch` Error Boundary.
 * @param {Element|null} container
 * @param {Element|null} fab
 * @param {Element|null} contentEl
 * @param {{
 *   mode?: 'svg'|'video-linear'|'video-moods'|'video-atlas'|'rig-25d'|'rive',
 *   engine?: string,
 *   loadVideo?: () => Promise<{ PANDA_VIDEO_SRC: string, PANDA_POSTER_SRC: string, initPandaVideo: Function }>,
 *   loadMood?: () => Promise<{ attachMood: Function }>,
 *   loadAtlas?: () => Promise<{ attachPandaAtlas: Function, loadPandaAtlasManifest: Function }>,
 *   loadManifest?: () => Promise<any>,
 *   loadRig?: () => Promise<{ attachPandaRig: Function, loadRigAssets: Function }>,
 *   loadRigAssets?: () => Promise<any>,
 *   loadRive?: () => Promise<{ attachPandaRive: Function }>,
 *   startPaused?: boolean,
 * }} [opts]
 * @returns {Promise<{ mode: 'svg'|'video-linear'|'video-moods'|'video-atlas'|'rig-25d'|'rive', fallback: boolean, error?: unknown }>}
 */
export async function mountFabMascot(container, fab, contentEl, opts = {}) {
  const mode = opts.mode ?? resolvePandaRenderer();
  const engine = opts.engine;

  destroyFabMascot(container);
  // Rive грузится секундами: новый mount и пауза за это время должны победить старый.
  const slot = /** @type {any} */ (container || {});
  const gen = (slot._mascotGen = (slot._mascotGen || 0) + 1);

  if (mode === 'rive') {
    slot._mascotPaused = Boolean(opts.startPaused);
    try {
      const mod = await (opts.loadRive ?? (() => import('./panda-rive.js')))();
      if (slot._mascotGen !== gen) return { mode: 'svg', fallback: false };
      if (contentEl) contentEl.replaceChildren();
      fab?.classList?.add('video-mode');
      const snd = /** @type {HTMLElement|null} */ (container?.querySelector?.('.fab-sound-btn') ?? null);
      if (snd) snd.hidden = true;
      const ctrl = await mod.attachPandaRive(/** @type {HTMLElement} */ (container || contentEl), {
        stageContainer: /** @type {HTMLElement} */ (contentEl || container),
        startPaused: Boolean(opts.startPaused),
      });
      if (slot._mascotGen !== gen || container?.isConnected === false) {
        ctrl.destroy();
        return { mode: 'svg', fallback: false };
      }
      slot._mascotCtrl = ctrl;
      slot._mascotDestroy = () => ctrl.destroy();
      if (slot._mascotPaused) ctrl.pause();
      else ctrl.resume();
      return { mode: 'rive', fallback: false };
    } catch (err) {
      if (slot._mascotGen !== gen) return { mode: 'svg', fallback: false };
      console.warn('[MascotHost] Rive failed, falling back:', err);
      const res = await mountFabMascot(container, fab, contentEl, {
        ...opts,
        mode: resolvePandaRenderer({ renderer: 'auto', pandaRive: false }),
        startPaused: Boolean(slot._mascotPaused),
      });
      return { ...res, fallback: true, error: err };
    }
  }

  if (mode === 'svg') {
    _fallbackToSvg(container, fab, contentEl, engine);
    return { mode: 'svg', fallback: false };
  }

  try {
    if (mode === 'rig-25d') {
      const loadRig = opts.loadRig ?? (() => import('./panda-rig.js'));
      const rigMod = await loadRig();
      const assets = opts.loadRigAssets
        ? await opts.loadRigAssets()
        : await rigMod.loadRigAssets();
      if (container && container.isConnected === false) {
        return { mode: 'svg', fallback: false };
      }
      if (contentEl) contentEl.replaceChildren();
      fab?.classList?.add('video-mode');
      const sndBtn = /** @type {HTMLElement|null} */ (container?.querySelector?.('.fab-sound-btn') ?? null);
      if (sndBtn) sndBtn.hidden = true;

      const ctrl = rigMod.attachPandaRig(/** @type {HTMLElement} */ (container || contentEl), assets, {
        stageContainer: /** @type {HTMLElement} */ (contentEl || container),
        startPaused: Boolean(opts.startPaused),
      });
      if (container) {
        /** @type {any} */ (container)._mascotCtrl = ctrl;
        if (typeof ctrl?.destroy === 'function') {
          /** @type {any} */ (container)._mascotDestroy = () => ctrl.destroy();
        }
      }
      return { mode: 'rig-25d', fallback: false, ctrl };
    }

    if (mode === 'video-atlas') {
      const loadAtlas = opts.loadAtlas ?? (() => import('./panda-atlas.js'));
      const atlasMod = await loadAtlas();
      const manifest = opts.loadManifest
        ? await opts.loadManifest()
        : await atlasMod.loadPandaAtlasManifest();
      if (container && container.isConnected === false) {
        return { mode: 'svg', fallback: false };
      }
      if (contentEl) contentEl.replaceChildren();
      fab?.classList?.add('video-mode');
      const sndBtn = /** @type {HTMLElement|null} */ (container?.querySelector?.('.fab-sound-btn') ?? null);
      if (sndBtn) sndBtn.hidden = false;

      const ctrl = atlasMod.attachPandaAtlas(/** @type {HTMLElement} */ (container), manifest, {
        stageContainer: /** @type {HTMLElement} */ (contentEl || container),
        videoId: 'claude-fab-video',
        preload: 'metadata',
      });
      if (container) /** @type {any} */ (container)._pandaAtlasCtrl = ctrl;
      return { mode: 'video-atlas', fallback: false };
    }

    const loadVideo = opts.loadVideo ?? (() => import('./panda-video.js'));
    const videoMod = await loadVideo();
    if (container && container.isConnected === false) {
      return { mode: 'svg', fallback: false };
    }
    const video = buildFabVideoNode(videoMod.PANDA_VIDEO_SRC, videoMod.PANDA_POSTER_SRC);
    if (contentEl) contentEl.replaceChildren(video);
    fab?.classList?.add('video-mode');
    const sndBtn = /** @type {HTMLElement|null} */ (container?.querySelector?.('.fab-sound-btn') ?? null);
    if (sndBtn) sndBtn.hidden = false;

    if (mode === 'video-moods') {
      const loadMood = opts.loadMood ?? (() => import('./panda-mood.js'));
      const moodMod = await loadMood();
      if (container && container.isConnected === false) {
        return { mode: 'svg', fallback: false };
      }
      const ctrl = moodMod.attachMood(container, video);
      if (container && typeof ctrl?.destroy === 'function') {
        /** @type {any} */ (container)._mascotDestroy = () => ctrl.destroy();
      }
    } else {
      videoMod.initPandaVideo(container, video);
    }
    return { mode, fallback: false };
  } catch (err) {
    if (!_errorLogged) {
      _errorLogged = true;
      console.warn('[MascotHost] FAB renderer failed, falling back to SVG:', err);
    }
    _fallbackToSvg(container, fab, contentEl, engine);
    return { mode: 'svg', fallback: true, error: err };
  }
}

/**
 * Синхронизирует визуал FAB при смене ИИ-движка (Anthropic / Gemini).
 * В видео-режиме (или при смонтированном `<video id="claude-fab-video">`)
 * обновляет только класс `.gemini-mode`, не стирая видео-маскот.
 * @param {Element|null} fab
 * @param {string} engine
 * @returns {'video-preserved'|'svg-updated'|'noop'}
 */
export function syncFabEngineVisual(fab, engine) {
  if (!fab) return 'noop';
  fab.classList.toggle('gemini-mode', engine === 'gemini');
  const hasVideo = Boolean(fab.querySelector('#claude-fab-video'));
  const hasRig = Boolean(fab.querySelector('.panda-rig-canvas, .panda-rive-canvas'));
  if (hasVideo || hasRig || resolvePandaRenderer() !== 'svg') {
    return 'video-preserved';
  }
  const content = fab.querySelector('.fab-content');
  if (content) {
    content.replaceChildren(buildFabSvgNode(engine));
    return 'svg-updated';
  }
  return 'noop';
}
