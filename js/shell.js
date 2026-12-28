'use strict';
import { State } from './workout.store.js';
import { haptic, listenerGroup } from './shared/utils.js';
import { ensureScreenCss } from './shared/lazy-css.js';

/* ════════════════════════════════════════════════════════
   shell.js — Athlete Pro  |  Nav + Toast as ES Module exports
   ════════════════════════════════════════════════════════ */

let _current = 's-home';
/** Хвост очереди переходов — последний запрошенный id, а не то, что уже в DOM. */
let _lastRequested = 's-home';
const _handlers = {};
let _transitionQueue = Promise.resolve();

/** Синхронизация атрибута активного экрана и бегунка плавающего Pill-Dock. */
function _syncShellUi(id) {
  if (typeof document === 'undefined') return;
  document.documentElement?.setAttribute('data-screen', id);
  const nav = document.getElementById('nav');
  if (!nav) return;
  const thumb = nav.querySelector('.nav-pill-thumb');
  if (!thumb) return;
  const btns = [...nav.querySelectorAll('.nav-btn')];
  const idx = btns.findIndex((b) => b.dataset?.s === id);
  if (idx >= 0) {
    thumb.style.transform = `translateX(${idx * 100}%)`;
    thumb.dataset.hidden = '0';
  } else {
    thumb.dataset.hidden = '1';
  }
}

/** Реджект пропущенной view-transition — не ошибка; всё остальное показываем. */
function _swallowSkippedTransition(err) {
  if (err?.name === 'InvalidStateError' || err?.name === 'AbortError') return;
  console.error('[nav] view transition failed', err);
}

/**
 * Register a screen init handler.
 * @param {string} id 
 * @param {Function} fn 
 */
function on(id, fn) {
  _handlers[id] = fn;
}

/**
 * Navigate to a screen by element ID, hiding the previous screen.
 * @param {string} id — screen element ID (e.g. 's-home', 's-train')
 * @param {{ force?: boolean, fromPop?: boolean }} [opts] — force:true re-runs the screen handler even if already on that screen (recovers blank UI / desync); fromPop:true = triggered by popstate, must not push a new history entry
 * @returns {Promise<void>}
 */
async function go(id, opts = {}) {
  if (id === _lastRequested && !opts.force) return;
  _lastRequested = id;
  haptic(10);
  if (!opts.fromPop && _selfPops > 0) {
    // UX-1f: свой back() оверлея в полёте — push сейчас он бы и снял.
    _deferredPush = { screen: id };
  } else if (!opts.fromPop && (history.state?.screen !== id || history.state?.overlay)) {
    history.pushState({ screen: id }, '');
  }

  // Стили экрана — запрос сразу (параллельно с очередью), ждём его ниже, ДО
  // показа (LOAD-1). Не await здесь: разные экраны резолвят ensureScreenCss за
  // разное число microtask-тиков (s-home — сразу, ленивые — через Promise.all),
  // и await перед постановкой в очередь переставлял бы порядок тапов местами
  // (NAV-1). Место в очереди бронируем синхронно, ниже.
  const cssReady = ensureScreenCss(id);

  const performNav = async () => {
    const prevId = _current;
    const isT4Intel = id === 's-intel' || prevId === 's-intel';
    const prev = document.getElementById(prevId);
    if (prev) {
      // is-t4-enter снимать при уходе: её анимация с fill:both держит opacity 1,
      // и ушедший Core остаётся виден поверх следующего экрана.
      prev.classList.remove('active', 'is-t4-enter');
      prev.classList.add('out');
      if (id === 's-intel') prev.classList.add('is-t4-recede');
      else prev.classList.remove('is-t4-recede');
    }
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    const next = document.getElementById(id);
    if (next) {
      next.classList.remove('out', 'is-t4-recede');
      next.classList.add('active');
      if (isT4Intel && id === 's-intel') {
        next.classList.add('is-t4-enter');
      } else {
        next.classList.remove('is-t4-enter');
      }
      next.scrollTop = 0;
    }
    document.querySelector(`.nav-btn[data-s="${id}"]`)?.classList.add('active');
    _current = id;
    _syncShellUi(id);
    window.dispatchEvent(new CustomEvent('ap-nav-change', { detail: { id, prevId } }));
    const fn = _handlers[id];
    if (fn) await fn();
  };

  // Serialize transitions: startViewTransition aborts if a previous one is
  // still running, which desyncs .out/.active classes across screens on
  // rapid/overlapping go() calls (e.g. boot-time navigation chains).
  const run = async () => {
    // ДО показа, иначе экран моргнёт нестилизованным (LOAD-1). Здесь, а не
    // внутри performNav: startViewTransition снимает снимок страницы сразу,
    // ждать загрузку внутри колбэка уже поздно.
    await cssReady;
    // T4 Quiet Focus Pull: на входе/выходе s-intel пропускаем глобальный root
    // cross-fade startViewTransition, чтобы браузер не замораживал живой
    // 2.5D WebGL-кадр на 300ms; Back/Escape и стек истории сохраняются целиком.
    if (!document.startViewTransition || id === 's-intel' || _current === 's-intel') {
      return performNav();
    }
    const transition = document.startViewTransition(() => performNav());
    // Браузер вправе пропустить анимацию (страница скрыта, предыдущая транзиция
    // ещё жива на boot-цепочке) — тогда ready/finished реджектятся
    // InvalidStateError/AbortError. DOM при этом обновляется, экран переключается,
    // так что это ожидаемый шум, а не ошибка навигации. Гасим только его; всё
    // прочее остаётся видимым в консоли. Настоящие падения performNav() приходят
    // из updateCallbackDone и пробрасываются вызывающему.
    transition.ready.catch(_swallowSkippedTransition);
    return Promise.all([
      transition.updateCallbackDone,
      transition.finished.catch(_swallowSkippedTransition)
    ]).then(() => {});
  };
  _transitionQueue = _transitionQueue.then(run, run);
  await _transitionQueue;
}

/**
 * Реестр полноэкранных оверлеев. Back/Escape закрывают верхний, который
 * реально перекрывает вьюпорт (elementFromPoint), а не листают экран под ним.
 * В этой карточке подключается только Athlete Room; остальные оверлеи — своими.
 * @typedef {{ id: string, el: Element, close: () => void }} OverlayEntry
 * @type {OverlayEntry[]}
 */
const _overlays = [];
let _popClosing = false;

function _coversViewport(el) {
  if (!el || el.isConnected === false) return false;
  const r = el.getBoundingClientRect?.();
  if (!r || r.width < 1 || r.height < 1) return false;
  const hit = document.elementFromPoint?.(r.left + r.width / 2, r.top + r.height / 2);
  if (!hit) return false;
  return hit === el || (typeof el.contains === 'function' && el.contains(hit));
}

function _topCovering() {
  for (let i = _overlays.length - 1; i >= 0; i--) {
    if (_coversViewport(_overlays[i].el)) return _overlays[i];
  }
  return null;
}

function _dismissCoveringOverlay() {
  const top = _topCovering();
  if (!top) return false;
  _popClosing = true;
  try {
    const i = _overlays.lastIndexOf(top);
    if (i >= 0) _overlays.splice(i, 1);
    top.close();
  } finally {
    _popClosing = false;
  }
  return true;
}

/**
 * UX-1f: одна запись history на ВСЮ стопку оверлеев (sentinel), а не по записи
 * на каждый. Закрытие кнопкой снимает её своим history.back(), и этот pop —
 * «свой»: popstate от него ничего не закрывает и экран не листает. Иначе
 * цепочка «меню -> замена» теряла второй лист: асинхронный back() меню
 * прилетал, когда замена уже открыта, и закрывал её как верхнюю.
 */
let _selfPops = 0;
/** Экран, на который просили перейти, пока свой back() ещё в полёте. */
let _deferredPush = null;

function _anyOverlayAlive() {
  return _overlays.some((o) => o.el?.isConnected !== false);
}

/** После своего pop или закрытия верхнего: стопка жива — вернуть запись. */
function _syncOverlayEntry() {
  if (_deferredPush) {
    const st = _deferredPush;
    _deferredPush = null;
    history.pushState(st, '');
  }
  if (_anyOverlayAlive() && !history.state?.overlay) {
    history.pushState({ screen: _current, overlay: _overlays[_overlays.length - 1].id }, '');
  }
}

/**
 * Зарегистрировать открытый оверлей: кладёт запись в history, чтобы Back на
 * корневом экране закрыл слой, а не приложение.
 * @param {OverlayEntry} entry
 */
function registerOverlay(entry) {
  if (!entry?.id || !entry.el || typeof entry.close !== 'function') return;
  if (_overlays.some((o) => o.id === entry.id)) return;
  _overlays.push(entry);
  // Свой back() в полёте — запись вернёт _syncOverlayEntry по его popstate.
  if (_selfPops > 0) return;
  if (!history.state?.overlay) {
    history.pushState({ screen: _current, overlay: entry.id }, '');
  }
}

/**
 * Снять оверлей из реестра. Закрыли не через popstate (кнопка внутри) и стопка
 * опустела — pop-аем запись, чтобы следующий Back ушёл на предыдущий экран.
 * @param {string} id
 */
function unregisterOverlay(id) {
  const i = _overlays.findLastIndex((o) => o.id === id);
  if (i < 0) return;
  _overlays.splice(i, 1);
  if (_popClosing || _selfPops > 0 || _anyOverlayAlive()) return;
  if (!history.state?.overlay) return;
  _selfPops++;
  history.back();
}

export const Nav = { on, go, current: () => _current, registerOverlay, unregisterOverlay };

_syncShellUi(_current);

/* Системная «назад» (Android back / iOS edge-swipe): каждый переход кладёт
   запись в history, popstate возвращает на предыдущий экран вместо выхода
   из PWA. Корневая запись — replaceState, поэтому «назад» на s-home
   закрывает приложение (ожидаемое поведение). Оверлей в history — отдельная
   запись: первый Back закрывает его, экран под ним не трогает. */
if (!history.state?.screen || history.state?.overlay) {
  // Перезагрузка с открытым листом: метка оверлея пережила бы его самого.
  history.replaceState({ screen: history.state?.screen || _current }, '');
}
window.addEventListener('popstate', (e) => {
  if (_selfPops > 0) {
    _selfPops--;
    _syncOverlayEntry();
    return;
  }
  if (_dismissCoveringOverlay()) {
    _syncOverlayEntry();
    return;
  }
  const screen = e.state?.screen;
  if (screen && document.getElementById(screen)) {
    go(screen, { fromPop: true });
  }
});

/* Escape = тот же первый Back: закрыть перекрывающий оверлей. listenerGroup,
   а не сырой window.addEventListener — иначе краснеет потолок LEAK-1. */
listenerGroup().add('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!_topCovering()) return;
  e.preventDefault();
  history.back();
});

/* ════════════════════════════════════════════════
   TOAST SYSTEM (Elite v2)
   ════════════════════════════════════════════════ */

const ICONS = {
  success: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
  error: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`,
  info: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`
};

const MAX_TOASTS = 3; // never stack more than this over the content (0-4)
const escHtml = (s) => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const _live = (wrap) => [...wrap.children].filter(el => !el._dismissing);

function _dismiss(t) {
  if (!t || t._dismissing) return;
  t._dismissing = true;
  clearTimeout(t._toastTimer);
  t.classList.add('out');
  setTimeout(() => t.remove(), 400);
}

/**
 * Show a premium toast notification. De-duplicates an identical message that is
 * still on screen (restarts its timer instead of stacking) and caps the visible
 * stack at MAX_TOASTS, dismissing the oldest beyond that.
 * @param {string} msg
 * @param {'success'|'error'|'info'} [type='info']
 * @param {number} [duration=3000]
 * @param {{action?: {label: string, onClick: Function}}} [opts]
 */
function show(msg, type = 'info', duration = 3000, opts = {}) {
  const text = String(msg);

  let wrap = document.getElementById('toast-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'toast-wrap';
    document.body.appendChild(wrap);
  }

  // Dedup: same type+message already up → just restart its dismissal timer.
  const key = `${type} ${text}`;
  const dup = _live(wrap).find(el => el._toastKey === key);
  if (dup) {
    if (!opts.action) {
      clearTimeout(dup._toastTimer);
      dup.classList.remove('out');
      dup._toastTimer = setTimeout(() => _dismiss(dup), duration);
    }
    haptic(5);
    return;
  }

  if (type === 'error') haptic([20, 50, 20]);
  else if (type === 'success') haptic(15);
  else haptic(5);

  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t._toastKey = key;
  t.innerHTML = `<span class="toast-chip">${ICONS[type] || ICONS.info}</span><span class="toast-msg">${escHtml(text)}</span>`;
  if (opts.action) {
    const btn = document.createElement('button');
    btn.className = 'toast-action';
    btn.textContent = opts.action.label;
    btn.addEventListener('click', () => {
      opts.action.onClick();
      _dismiss(t);
    });
    t.appendChild(btn);
  }
  wrap.appendChild(t);

  // Cap the visible stack — push out the oldest beyond the limit.
  const live = _live(wrap);
  for (let i = 0; i < live.length - MAX_TOASTS; i++) _dismiss(live[i]);

  // duration 0 = persists until tapped (update prompts must not vanish);
  // any positive duration auto-dismisses, action button or not — soft
  // nudges (backup reminder) should leave on their own.
  if (duration > 0) {
    t._toastTimer = setTimeout(() => _dismiss(t), duration);
  }
}

export const Toast = { show };
