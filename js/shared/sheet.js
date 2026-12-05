'use strict';
/* ════════════════════════════════════════════════════════
   sheet.js — общий нижний лист (.modal-overlay > .modal-sheet)

   UX-1f: лист регистрируется в реестре оверлеев shell, и системная «назад»
   (Android back, Escape) закрывает его, а не листает экран под ним.
   Листы подключаются по одному; первым — меню упражнения.

   Снятие листа чужим кодом (`overlay.remove()`, массовая чистка
   `.modal-overlay`) ловит MutationObserver: запись в реестре без узла
   оставила бы в history лишнюю запись — «мёртвую» «назад».
   Confirm-диалоги (shared/confirm.js) сюда не подключаются: их снимает свой
   resolve, а не overlay.remove().
   ════════════════════════════════════════════════════════ */

/** @type {WeakMap<Element, { close: () => void }>} */
const _sheets = new WeakMap();
/** @type {Map<Element, () => void>} */
const _watched = new Map();
let _observer = null;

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
 * @param {{ id: string, onClose?: () => void }} opts
 * @returns {{ close: () => void }}
 */
export function attachSheet(overlay, { id, onClose } = { id: 'sheet' }) {
  if (!overlay.isConnected) document.body.appendChild(overlay);
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    _watched.delete(overlay);
    window.Nav?.unregisterOverlay(id);
    onClose?.();
  };
  const close = () => {
    if (done) return;
    overlay.remove();
    finish();
  };
  window.Nav?.registerOverlay({ id, el: overlay, close });
  _watchRemoval(overlay, finish);
  const ctl = { close };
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
