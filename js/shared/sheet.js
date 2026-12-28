'use strict';
/* ════════════════════════════════════════════════════════
   sheet.js — общий нижний лист (.modal-overlay > .modal-sheet)

   UX-1f: лист регистрируется в реестре оверлеев shell, и системная «назад»
   (Android back, Escape) закрывает его, а не листает экран под ним.
   Листы подключаются по одному; первым — меню упражнения.

   Снятие листа чужим кодом (`overlay.remove()`, массовая чистка
   `.modal-overlay`) ловит MutationObserver: запись в реестре без узла
   оставила бы в history лишнюю запись — «мёртвую» «назад».
   Лист со своим уходом (анимация, resolve диалога) передаёт `dismiss`; если
   закрывается сам, мимо close(), — снимает запись через `release()`.

   UX-2f (флаг `sheet-gestures`, default ON): свайп вниз за ручку и шапку
   (`.modal-handle`, `[data-sheet-drag]`) и тап по фону закрывают лист тем же
   close(), что и «назад», — одна запись history, один history.back().
   touch-action:none — только на зонах жеста: сам лист скроллер, и `none` на
   нём (или на предке) в WebKit убил бы прокрутку содержимого.

   SHEET-DRAG: палец тянет лист и за содержимое, пока всё под ним прокручено
   в самый верх, а движение идёт вниз. Иначе это обычная прокрутка. Здесь
   touch-события (не pointer): решение принимается на первом touchmove, и
   preventDefault отнимает жест у прокрутки только в этом случае.
   ════════════════════════════════════════════════════════ */

import { flag } from '../flags.js';

/** @type {WeakMap<Element, { close: () => void }>} */
const _sheets = new WeakMap();
/** @type {Map<Element, () => void>} */
const _watched = new Map();
let _observer = null;
/** Номер листа: два листа с одним id подряд не должны делить запись реестра. */
let _seq = 0;

function _watchRemoval(overlay, onGone) {
  _watched.set(overlay, onGone);
  if (_observer || typeof MutationObserver === 'undefined') return;
  _observer = new MutationObserver(() => {
    for (const [el, gone] of _watched) {
      if (!el.isConnected) {
        _watched.delete(el);
        gone();
      }
    }
    if (_watched.size === 0) {
      _observer.disconnect();
      _observer = null;
    }
  });
  _observer.observe(document.body, { childList: true });
}

/**
 * Подключить лист к «назад»; не в DOM — вставить в body.
 * @param {HTMLElement} overlay — `.modal-overlay`
 * @param {{ id: string, onClose?: () => void, dismiss?: () => void, gestures?: boolean }} opts
 *   dismiss — как убрать узел (по умолчанию overlay.remove()); gestures:false —
 *   без свайпа и тапа по фону даже при флаге `sheet-gestures`
 * @returns {{ close: () => void, release: () => void }} release — снять запись
 *   «назад», узел не трогать
 */
export function attachSheet(
  overlay,
  { id, onClose, dismiss = () => overlay.remove(), gestures = true } = { id: 'sheet' }
) {
  if (!overlay.isConnected) document.body.appendChild(overlay);
  const key = `${id}#${_seq++}`;
  overlay.dataset.sheet = id; // app.js _trapFocus: Escape таких листов ведёт shell
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    _watched.delete(overlay);
    window.Nav?.unregisterOverlay(key);
    onClose?.();
  };
  const close = () => {
    if (done) return;
    finish();
    dismiss();
  };
  window.Nav?.registerOverlay({ id: key, el: overlay, close });
  _watchRemoval(overlay, finish);
  if (gestures && flag('sheet-gestures')) _initGestures(overlay, close);
  const ctl = { close, release: finish };
  _sheets.set(overlay, ctl);
  return ctl;
}

/**
 * Закрыть лист, в котором лежит узел: подключённый — через свой close
 * (снимает запись history), прочий — прежним remove().
 * @param {Element|null|undefined} el
 */
export function closeSheet(el) {
  const overlay = el?.closest?.('.modal-overlay');
  if (!overlay) return;
  const ctl = _sheets.get(overlay);
  if (ctl) ctl.close();
  else overlay.remove();
}

/** Порог свайпа, px: дальше — закрыть, ближе — вернуть на место. */
export const SWIPE_CLOSE_PX = 80;
/** Порог броска, px/мс: короткий быстрый свайп тоже закрывает. */
const FLING_PX_MS = 0.5;
const FLING_MIN_PX = 24;

/** Откуда лист за содержимое не тянется: ручные зоны (у них свой жест) и ввод. */
const NO_DRAG = '.modal-handle, [data-sheet-drag], [data-sheet-nodrag], input, textarea, select';

/**
 * Жесты листа: свайп вниз за ручку/шапку и за содержимое, тап по фону.
 * Pointer-события с захватом: палец, ушедший с зоны, держит жест.
 * @param {HTMLElement} overlay
 * @param {() => void} close
 */
function _initGestures(overlay, close) {
  const sheet = overlay.querySelector('.modal-sheet');
  if (!(sheet instanceof HTMLElement)) return;
  // Тап по фону: click, а не pointerup — click не долетит из «призрачного»
  // тапа, открывшего лист, и не придёт после свайпа по листу.
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  let dy = 0;
  /** @type {{ t: number, y: number }[]} */
  let trail = [];
  const begin = (/** @type {number} */ t, /** @type {number} */ y) => {
    dy = 0;
    trail = [{ t, y }];
    // Заливка анимации входа (forwards) перебила бы инлайн transform.
    sheet.style.animation = 'none';
    sheet.style.transition = 'none';
  };
  const move = (/** @type {number} */ t, /** @type {number} */ y, /** @type {number} */ next) => {
    dy = Math.max(0, next);
    trail.push({ t, y });
    while (trail.length > 2 && t - trail[0].t > 100) trail.shift();
    sheet.style.transform = dy ? `translateY(${dy}px)` : '';
  };
  /** allowed=false — жест отменён системой: только вернуть лист на место. */
  const end = (/** @type {number} */ t, /** @type {number} */ y, /** @type {boolean} */ allowed) => {
    const first = trail[0];
    const dt = t - first.t;
    const v = dt > 0 ? (y - first.y) / dt : 0;
    const fling = dy >= FLING_MIN_PX && v >= FLING_PX_MS;
    if (allowed && (dy >= SWIPE_CLOSE_PX || fling)) {
      sheet.style.transition = 'transform var(--t-exit)';
      sheet.style.transform = 'translateY(100%)';
      overlay.style.pointerEvents = 'none';
      setTimeout(close, 140);
    } else {
      sheet.style.transition = 'transform var(--t-enter)';
      sheet.style.transform = '';
    }
  };

  // Ручка и шапка: pointer-события (работают и мышью).
  let id = -1;
  let y0 = 0;
  const onDown = (/** @type {PointerEvent} */ e) => {
    if (id !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    id = e.pointerId;
    y0 = e.clientY;
    try {
      /** @type {HTMLElement} */ (e.currentTarget).setPointerCapture(id);
    } catch { /* указатель уже снят — жест доживёт на зоне */ }
    begin(e.timeStamp, e.clientY);
  };
  const onMove = (/** @type {PointerEvent} */ e) => {
    if (e.pointerId !== id) return;
    move(e.timeStamp, e.clientY, e.clientY - y0);
  };
  const onUp = (/** @type {PointerEvent} */ e) => {
    if (e.pointerId !== id) return;
    id = -1;
    end(e.timeStamp, e.clientY, e.type === 'pointerup');
  };
  for (const z of sheet.querySelectorAll('.modal-handle, [data-sheet-drag]')) {
    if (!(z instanceof HTMLElement)) continue;
    z.style.touchAction = 'none';
    z.addEventListener('pointerdown', onDown);
    z.addEventListener('pointermove', onMove);
    z.addEventListener('pointerup', onUp);
    z.addEventListener('pointercancel', onUp);
  }

  // Содержимое листа: touch-события, только от верха прокрутки и только вниз.
  /** @type {{ x: number, y: number, t: number, claimed: boolean } | null} */
  let touch = null;
  sheet.addEventListener('touchstart', (e) => {
    // Второй палец: уже взятый жест отменяем, новый не начинаем.
    if (touch?.claimed) end(e.timeStamp, touch.y, false);
    touch = null;
    const el = e.target;
    if (e.touches.length !== 1 || id !== -1 || !(el instanceof Element) || el.closest(NO_DRAG)) return;
    for (let n = el; n && n !== overlay; n = n.parentElement) if (n.scrollTop > 0) return;
    touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp, claimed: false };
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!touch) return;
    const p = e.touches[0];
    const dx = p.clientX - touch.x;
    const down = p.clientY - touch.y;
    if (!touch.claimed) {
      if (!dx && !down) return;
      // Вверх, вбок или прокрутка уже началась — жест не наш.
      if (down <= 0 || Math.abs(dx) > down || !e.cancelable) {
        touch = null;
        return;
      }
      touch.claimed = true;
      // Скорость меряем от касания, как у ручки: быстрый бросок может прийти
      // одним touchmove, и от него самого до touchend пути уже нет.
      begin(touch.t, touch.y);
    }
    if (e.cancelable) e.preventDefault();
    move(e.timeStamp, p.clientY, down);
  }, { passive: false });
  const onTouchEnd = (/** @type {TouchEvent} */ e) => {
    if (touch?.claimed) end(e.timeStamp, e.changedTouches[0].clientY, e.type === 'touchend');
    touch = null;
  };
  sheet.addEventListener('touchend', onTouchEnd);
  sheet.addEventListener('touchcancel', onTouchEnd);
}
