// @ts-check
/* ════════════════════════════════════════════════════════
   analytics.calendar.js — календарь Stats в нижнем листе (флаг `cal-sheet`)
   Грузится лениво по тапу на иконку в шапке Stats.
   ════════════════════════════════════════════════════════ */

import { haptic } from './shared/utils.js';
import { attachSheet } from './shared/sheet.js';
import { tri } from './locale.store.js';
import { pplColor, isPplType } from './shared/ppl-color.js';
import { openCalendarPicker } from './analytics.cal-picker.js';
import {
  CalState,
  calPrev,
  calNext,
  calendarDayMarkers,
  calendarStubTimestamp,
  isCalendarToday,
} from './analytics.store.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const ICON = (points) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="18" height="18">${points}</svg>`;

/** @type {HTMLElement|null} */
let _overlay = null;

function _draw() {
  if (!_overlay) return;
  const { year, month } = CalState;
  const marks = calendarDayMarkers(CalState.workouts, year, month);
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const total = new Date(year, month + 1, 0).getDate();
  let cells = '<div class="cal-cell empty"></div>'.repeat(offset);
  for (let d = 1; d <= total; d++) {
    const entry = marks[d];
    const type = entry?.type || '';
    const cls = `${type ? 'has-workout' : ''} ${isCalendarToday(year, month, d) ? 'cal-today' : ''}`;
    const dot = isPplType(type) ? `<div class="cal-dot" style="background:${pplColor(type)}"></div>` : '';
    cells += `<div class="cal-cell ${cls}" data-day="${d}" data-type="${type}" data-wid="${entry?.id ?? ''}" data-sets="${entry?.hasSets ? '1' : ''}"><span class="cal-num">${d}</span>${dot}</div>`;
  }
  _overlay.querySelector('.modal-title').textContent = `${MONTHS[month]} ${year}`;
  _overlay.querySelector('.cal-sheet-body').innerHTML =
    `<div class="cal-day-headers">${DAYS.map((d) => `<div class="cal-day-hdr">${d}</div>`).join('')}</div><div class="cal-grid">${cells}</div>`;
}

/** Перерисовать открытый лист (после правки дня). Закрыт — ничего не делает. */
export function redrawCalendarSheet() {
  _draw();
}

/** @param {() => unknown} reload перерисовать лист и экран под ним */
export function openCalendarSheet(reload) {
  if (_overlay) return;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay sd-overlay';
  overlay.style.zIndex = '4000';
  overlay.innerHTML = `
    <div class="modal-sheet cal-sheet">
      <div class="modal-handle"></div>
      <div class="modal-header" data-sheet-drag>
        <div class="modal-title"></div>
        <div class="cal-sheet-actions">
          <button class="btn-icon-sm" data-cal="prev" aria-label="${tri('Предыдущий месяц', 'Previous month', 'Προηγούμενος μήνας')}">${ICON('<polyline points="15 18 9 12 15 6"/>')}</button>
          <button class="btn-icon-sm" data-cal="next" aria-label="${tri('Следующий месяц', 'Next month', 'Επόμενος μήνας')}">${ICON('<polyline points="9 18 15 12 9 6"/>')}</button>
          <button class="btn-icon-sm" data-cal="close" aria-label="Close">${ICON('<path d="M18 6 6 18M6 6l12 12"/>')}</button>
        </div>
      </div>
      <div class="cal-sheet-body"></div>
    </div>`;
  _overlay = overlay;
  const sheet = attachSheet(overlay, { id: 'cal-sheet', onClose: () => (_overlay = null) });

  overlay.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target === overlay) return sheet.close();
    const act = /** @type {HTMLElement|null} */ (target.closest('[data-cal]'))?.dataset.cal;
    if (act === 'close') return sheet.close();
    if (act) {
      if (act === 'prev') calPrev();
      else calNext();
      haptic(6);
      return _draw();
    }
    const cell = /** @type {HTMLElement|null} */ (target.closest('.cal-cell:not(.empty)'));
    if (!cell) return;
    // Ключи IDB типизированы: старые id — числа, CRDT — строки UUID.
    const wid = cell.dataset.wid || '';
    const id = wid === '' ? null : /^\d+$/.test(wid) ? parseInt(wid, 10) : wid;
    const day = Number(cell.dataset.day);
    // ANL-A1: пустой будущий день — не кнопка.
    if (id === null && calendarStubTimestamp(CalState.year, CalState.month, day) === null) return;
    openCalendarPicker(CalState.year, CalState.month, day, cell.dataset.type, id, cell.dataset.sets === '1', reload, {
      stacked: true,
      beforeLeave: sheet.close,
    });
  });

  _draw();
}
