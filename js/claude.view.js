// @ts-check
import { getPandaHidden, hideMascot } from './claude.store.js';
import { esc, haptic, listenerGroup } from './shared/utils.js';
import { Toast } from './shell.js';
import { on } from './events.js';
import { t } from './locale.store.js';
import { probeAiStatus } from './shared/ai-status.js';
import { onPrivacyChange } from './privacy.store.js';
import { fabGlowClass, fabKeyState, getEngine, hasLocalKey } from './ai-settings.store.js';
import {
  destroyFabMascot,
  mountFabMascot,
  pauseFabMascot,
  resolvePandaRenderer,
  resumeFabMascot,
} from './shared/mascot-host.js';

const FAB_HOLD_MS = 380;
const FAB_MOVE_THRESHOLD_PX = 9;
const SVG_NS = 'http://www.w3.org/2000/svg';

function _buildHoldRingNode() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'fab-hold-ring');
  svg.setAttribute('viewBox', '0 0 76 76');
  svg.setAttribute('aria-hidden', 'true');
  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('class', 'fab-hold-track');
  track.setAttribute('cx', '38');
  track.setAttribute('cy', '38');
  track.setAttribute('r', '35');
  track.setAttribute('pathLength', '100');
  const prog = document.createElementNS(SVG_NS, 'circle');
  prog.setAttribute('class', 'fab-hold-progress');
  prog.setAttribute('cx', '38');
  prog.setAttribute('cy', '38');
  prog.setAttribute('r', '35');
  prog.setAttribute('pathLength', '100');
  svg.append(track, prog);
  return svg;
}

on('claude:dismissFAB', (el, e) => {
  e.stopPropagation();
  window.Claude?.dismissFAB();
});

const ICON_SND_ON = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`;
const ICON_SND_OFF = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><line x1="16" y1="9" x2="22" y2="15"/><line x1="22" y1="9" x2="16" y2="15"/></svg>`;

on('claude:toggleSound', async (el, e) => {
  e.stopPropagation();
  const container = /** @type {any} */ (document.getElementById('claude-fab-container'));
  const atlasCtrl = container?._pandaAtlasCtrl;
  let muted;
  if (atlasCtrl) {
    haptic(10);
    const nextOn = !atlasCtrl.isSoundEnabled();
    atlasCtrl.setSoundEnabled(nextOn);
    if (nextOn) atlasCtrl.set('chew', { force: true, playSfx: true });
    muted = !nextOn;
  } else {
    const v = document.getElementById('claude-fab-video');
    if (!(v instanceof HTMLVideoElement)) return;
    haptic(10);
    const { togglePandaSound } = await import('./shared/panda-video.js');
    muted = togglePandaSound(v);
  }
  el.innerHTML = muted ? ICON_SND_OFF : ICON_SND_ON;
  el.classList.toggle('on', !muted);
  el.setAttribute('aria-pressed', muted ? 'false' : 'true');
});

/**
 * AI Assistant view layer.
 * Handles the floating assistant (FAB) and the entry into the coach screen.
 */
export const Claude = (() => {
  const ClaudeState = {
    isOpen: false,
  };

  /* ══════════════════════════════════════════════
     FLOATING ACTION BUTTON (FAB)
     ══════════════════════════════════════════════ */

  /**
   * Слушатели FAB на `window` (LEAK-1): живут ровно столько, сколько живёт
   * контейнер, и снимаются вместе с ним.
   * @type {ReturnType<typeof listenerGroup>|null}
   */
  let _fabOn = null;

  /** Last /api/ai-status verdict — renderFAB is called from four places. */
  let _statusCache = /** @type {import('./shared/ai-status.js').AiStatus | null} */ (null);
  let _fabReactive = false;

  async function _probedStatus() {
    if (_statusCache) return _statusCache;
    _statusCache = await probeAiStatus();
    return _statusCache;
  }

  async function _fabVisual() {
    const engine = await getEngine();
    const state = fabKeyState(await _probedStatus(), await hasLocalKey(engine), engine);
    return { engine, state, glow: fabGlowClass(state, engine) };
  }

  function _applyFabVisual({ engine, state, glow }) {
    const fab = document.getElementById('claude-fab');
    const dot = fab?.querySelector('.ai-indicator');
    if (!fab || !dot) return;
    dot.className = `ai-indicator ${state}`;
    fab.classList.toggle('gemini-mode', engine === 'gemini');
    fab.classList.remove('ai-glow-error', 'ai-glow-selection', 'ai-glow-gemini');
    if (glow) fab.classList.add(glow);
  }

  async function patchFabKeyState() {
    const vis = await _fabVisual();
    _applyFabVisual(vis);
    return vis;
  }

  function _bindFabReactivity() {
    if (_fabReactive) return;
    _fabReactive = true;
    onPrivacyChange(() => {
      _statusCache = null;
      patchFabKeyState();
    });
  }

  /**
   * Render the persistent AI Panda assistant button.
   */
  async function renderFAB() {
    const isHidden = await getPandaHidden();
    if (isHidden) return;
    _bindFabReactivity();
    if (document.getElementById('claude-fab-container')) {
      await patchFabKeyState();
      return;
    }

    const { engine, state, glow: glowClass } = await _fabVisual();
    if (document.getElementById('claude-fab-container')) {
      await patchFabKeyState();
      return;
    }
    const isGemini = engine === 'gemini';

    // ── Create Container ──
    const container = document.createElement('div');
    container.id = 'claude-fab-container';
    container.style.position = 'fixed';
    container.style.zIndex = '500';
    container.style.pointerEvents = 'none'; // Only children have pointers

    const renderer = resolvePandaRenderer();
    const videoMode = renderer !== 'svg';

    container.innerHTML = `
      <div style="position:relative; pointer-events:auto">
        <div class="fab-close-btn" data-action="claude:dismissFAB" title="${esc(t('claude.hide'))}" style="opacity:1; transform:scale(1); top:-10px; right:-10px; pointer-events:auto">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="12" height="12"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </div>
        ${videoMode ? `<button type="button" class="fab-sound-btn" data-action="claude:toggleSound" title="${esc(t('dash.sound'))}" aria-label="${esc(t('dash.sound'))}" aria-pressed="false" style="top:-10px; left:-10px">${ICON_SND_OFF}</button>` : ''}
        <button id="claude-fab" class="claude-fab ${isGemini ? 'gemini-mode' : ''} ${glowClass} ${videoMode ? 'video-mode' : ''}" aria-label="${esc(t('dash.open_coach'))}" style="margin:0">
          <div class="ai-status-wrap">
            <span class="ai-indicator ${state}"></span>
          </div>
          <div class="fab-content">
          </div>
        </button>
      </div>
    `;

    const fab = container.querySelector('#claude-fab');
    const content = container.querySelector('.fab-content');
    fab.appendChild(_buildHoldRingNode());

    let screenId = document.querySelector('.screen.active')?.id || 's-home';
    const shouldHide = () => {
      screenId = document.querySelector('.screen.active')?.id || screenId;
      const mascotAlive = !!document.querySelector('.empty-dash-mascot :is(video, .panda-rive-canvas)');
      return screenId === 's-intel' || screenId === 's-train' || (screenId === 's-home' && mascotAlive);
    };
    const initialHide = shouldHide();
    if (initialHide) container.style.display = 'none';

    fab.addEventListener('click', open);
    _bindFabHover(container, fab);
    document.body.appendChild(container);
    // Единый хост рендера с Error Boundary: при сбое видео/мимики FAB откатывается к SVG.
    await mountFabMascot(container, fab, content, { mode: renderer, engine, startPaused: initialHide });
    if (!container.isConnected) return;

    _initDraggable(container);
    _snapFAB(container);

    // Гард в шапке функции пропускает только тот случай, когда контейнер уже
    // на месте; после dismissFAB() он удалён, и renderFAB() зовётся заново из
    // четырёх мест profile.js. Слушатели ниже сидят на window и замыкают
    // container — без снятия каждый цикл «скрыл / показал панду» оставлял
    // +3 слушателя и один отсоединённый узел (LEAK-1).
    _fabOn?.release();
    _fabOn = listenerGroup();

    _fabOn.add('resize', () => _snapFAB(container));
    _fabOn.add('ap-ai-engine', () => {
      patchFabKeyState();
    });

    // Скрыт на s-intel и на s-home, пока там живёт большой маскот-видео
    // (иначе две панды на экране); дашборд шлёт 'ap-mascot-video' при
    // рендере/уходе маскота.
    //
    // PANDA-4: и на s-train. FAB висит над правым нижним углом карточки
    // упражнения — то есть ровно над барабаном веса, по которому в этот
    // момент ведут пальцем (полевой скриншот Gio, 2026-07-31). Пока маскот
    // был декорацией, глаз его отфильтровывал; с PANDA-1 он дёргается на
    // каждом закрытом подходе и на переборе отдыха, то есть специально
    // тянет взгляд туда, где идёт ввод. Цена решения названа честно: во
    // время тренировки входа в P.A.N.D.A. Core нет вовсе — чат тренировки
    // был недостижим с рождения и снесён (CORE-10). Мимика при этом не
    // теряется: панда доигрывает осуждение и ты видишь его, как только
    // уходишь с экрана.
    const applyVis = () => {
      const hide = shouldHide();
      container.style.display = hide ? 'none' : '';
      if (hide) {
        pauseFabMascot(container);
      } else {
        // Defer resume by a microtask so s-intel teardown releases its WebGL context first (<= 1 ctx).
        queueMicrotask(() => {
          if (container.isConnected && container.style.display !== 'none') {
            resumeFabMascot(container);
          }
        });
      }
    };
    _fabOn.add('ap-nav-change', (e) => {
      // @ts-ignore
      if (e.detail && e.detail.id) screenId = e.detail.id;
      applyVis();
    });
    _fabOn.add('ap-mascot-video', applyVis);
    applyVis();
  }

  function _snapFAB(el) {
    const nav = document.getElementById('nav');
    const app = document.getElementById('app');
    if (!nav || !el) return;
    // DOM Reads
    const navH = nav.offsetHeight;
    const isAppWide = app && window.innerWidth > app.offsetWidth + 8;
    const rectRight = isAppWide ? app.getBoundingClientRect().right : 0;
    // DOM Writes
    el.style.bottom = navH + 14 + 'px';
    if (isAppWide) {
      el.style.right = window.innerWidth - rectRight + 14 + 'px';
    } else {
      el.style.right = '14px';
    }
  }

  /** Mouse-only shy eye aversion on FAB hover (hoverLock protects gaze from idle saccades). */
  function _bindFabHover(container, fab) {
    fab.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (fab.classList.contains('is-holding')) return;
      const r = fab.getBoundingClientRect();
      const relX = r.width > 0 ? (e.clientX - (r.left + r.width / 2)) / (r.width / 2) : 0;
      const awaySide = relX <= 0 ? 1 : -1;
      fab.classList.add('is-averting');
      const ctrl = /** @type {any} */ (container)._mascotCtrl;
      ctrl?.setHoverLook?.(awaySide, 0.24);
      ctrl?.triggerSniff?.(false, 0.24);
    });
    fab.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      fab.classList.remove('is-averting');
      if (!fab.classList.contains('is-holding')) {
        const ctrl = /** @type {any} */ (container)._mascotCtrl;
        ctrl?.clearHoverLook?.();
        ctrl?.triggerBlink?.();
      }
    });
  }

  function _initDraggable(el) {
    let startX = 0,
      startY = 0;
    let moved = false;
    let held = false;
    let suppressClickUntil = 0;
    let activePointerId = /** @type {number|null} */ (null);
    let holdTimer = 0;
    /** @type {ReturnType<typeof listenerGroup> | null} */
    let dragGroup = null;
    const fab = el.querySelector('#claude-fab');

    const cancelHold = () => {
      clearTimeout(holdTimer);
      holdTimer = 0;
      fab?.classList.remove('is-holding');
    };

    const cleanupDrag = () => {
      cancelHold();
      activePointerId = null;
      dragGroup?.release();
      dragGroup = null;
    };

    el.onpointerdown = (e) => {
      if (e.target.closest('.fab-close-btn') || e.target.closest('.fab-sound-btn')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      cleanupDrag();
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      const style = window.getComputedStyle(el);
      const initialTransform =
        style.transform !== 'none' ? style.transform : 'matrix(1, 0, 0, 1, 0, 0)';
      const matrix = new DOMMatrix(initialTransform);
      const baseOffsetX = matrix.m41;
      const baseOffsetY = matrix.m42;

      moved = false;
      held = false;
      suppressClickUntil = 0;
      fab?.classList.add('is-holding');
      /** @type {any} */ (el)._mascotCtrl?.setHoverLook?.(0, 0.36);

      holdTimer = window.setTimeout(() => {
        holdTimer = 0;
        if (moved) return;
        held = false;
        suppressClickUntil = performance.now() + 450;
        fab?.classList.remove('is-holding');
        activePointerId = null;
        dragGroup?.release();
        dragGroup = null;
        haptic(12);
        import('./claude.peek.js')
          .then(({ openFabPeek }) => openFabPeek(el))
          .catch((err) => console.warn('[fab-peek]', err));
      }, FAB_HOLD_MS);

      dragGroup = listenerGroup(document);
      dragGroup.add('pointermove', (ev) => {
        const pe = /** @type {PointerEvent} */ (ev);
        if (activePointerId !== null && pe.pointerId !== activePointerId) return;
        const dx = pe.clientX - startX;
        const dy = pe.clientY - startY;

        // 9px threshold separates drag from 380ms long-press and mobile finger jitter
        if (!moved && Math.hypot(dx, dy) > FAB_MOVE_THRESHOLD_PX) {
          moved = true;
          cancelHold();
          /** @type {any} */ (el)._mascotCtrl?.clearHoverLook?.();
        }

        if (moved) {
          el.style.transform = `translate(${baseOffsetX + dx}px, ${baseOffsetY + dy}px)`;
        }
      });
      dragGroup.add('pointerup', (ev) => {
        const pe = /** @type {PointerEvent} */ (ev);
        if (activePointerId !== null && pe.pointerId !== activePointerId) return;
        if (!held) /** @type {any} */ (el)._mascotCtrl?.clearHoverLook?.();
        cleanupDrag();
      });
      dragGroup.add('pointercancel', (ev) => {
        const pe = /** @type {PointerEvent} */ (ev);
        if (activePointerId !== null && pe.pointerId !== activePointerId) return;
        moved = false;
        held = false;
        suppressClickUntil = 0;
        /** @type {any} */ (el)._mascotCtrl?.clearHoverLook?.();
        cleanupDrag();
      });
    };

    el.addEventListener('contextmenu', (e) => {
      if (e.target.closest?.('#claude-fab')) e.preventDefault();
    });

    el.addEventListener(
      'click',
      (e) => {
        if (e.target.closest?.('.fab-close-btn') || e.target.closest?.('.fab-sound-btn')) return;
        if (moved || held || performance.now() < suppressClickUntil) {
          e.stopImmediatePropagation();
          e.preventDefault();
          moved = false;
          held = false;
          suppressClickUntil = 0;
        }
      },
      true
    );
  }

  function destroyFAB() {
    _fabOn?.release();
    _fabOn = null;
    const el = document.getElementById('claude-fab-container');
    if (el) {
      destroyFabMascot(el);
      el.remove();
    }
  }

  async function dismissFAB() {
    haptic(15);
    // Контейнер уезжает — слушатели на window, которые его замыкают, уезжают
    // вместе с ним. Иначе они доживают до следующего renderFAB(), держа
    // отсоединённый узел (LEAK-1).
    _fabOn?.release();
    _fabOn = null;
    const el = document.getElementById('claude-fab-container');
    if (el) {
      destroyFabMascot(el);
      el.style.transition = 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)';
      el.style.transform = 'scale(0) rotate(-90deg)';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 400);
    }
    await hideMascot();
    Toast.show(t('claude.hidden'), 'info');
  }

  /**
   * Открыть коуча. Коуч один — экран P.A.N.D.A. Core (CORE-5): вопрос с
   * другой двери уходит туда же и отправляется, как только экран встанет.
   * @param {string} [question]
   */
  async function open(question) {
    const fabContainer = /** @type {any} */ (document.getElementById('claude-fab-container'));
    fabContainer?._mascotCtrl?.triggerSniff?.(false, 0.26);
    if (typeof question === 'string' && question.trim()) {
      const { IntelView } = await import('./intel.view.js');
      IntelView.ask(question);
    }
    window.Nav.go('s-intel');
  }

  function close() {
    const overlay = document.getElementById('claude-overlay');
    if (overlay) {
      overlay.classList.remove('visible');
      setTimeout(() => overlay.remove(), 350);
    }
    ClaudeState.isOpen = false;
  }

  function _claudeIcon(size = 32) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none"><path d="M16 4L22 16L16 28L10 16L16 4Z" fill="var(--c-accent)"/></svg>`;
  }
  function _geminiIcon(size = 32) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none"><path d="M16 4L28 16L16 28L4 16L16 4Z" fill="var(--c-gemini)"/></svg>`;
  }

  return {
    renderFAB,
    destroyFAB,
    patchFabKeyState,
    open,
    close,
    _claudeIcon,
    _geminiIcon,
    dismissFAB,
    _snapFAB,
  };
})();

window.Claude = Claude;
