// @ts-check
/* ════════════════════════════════════════════════════════
   analytics.range.js — UX-2h: окно графиков Stats 1/3/6/12 мес
   Сегмент над «Прогрессом объёма» и в листе индекса силы,
   состояние общее (флаг `stats-range`). Вью держит только вызовы.
   ════════════════════════════════════════════════════════ */

import { esc, haptic } from './shared/utils.js';
import { flag } from './flags.js';
import { RANGE_MONTHS, loadRangePref, saveRangePref, rangeStep, rangeSince } from './analytics.store.js';
import { t, tri } from './locale.store.js';
import { wireScrub, strengthIndexPlot } from './analytics.strength-curves.js';
import { renderWeeklyCalendar } from './analytics.weekly-chart.js';
import { renderGymTime } from './analytics.gym-time.js';

/** Окно графиков объёма и индекса, месяцы. */
let _rangeMonths = 3;

/** @returns {number} текущее окно, месяцы */
export const rangeMonths = () => _rangeMonths;

/** Поднять окно из localStorage — на каждый заход на экран. */
export function loadRange() {
  _rangeMonths = loadRangePref();
}

/** Сегмент 1/3/6/12 мес — тот же контрол, что 7/30/90 на Главной (`.dash-vol-seg`). */
export function rangeSegHtml() {
  const label = tri('Окно графика', 'Chart range', 'Εύρος γραφήματος');
  const unit = tri('мес', 'mo', 'μήν');
  const short = tri('М', 'M', 'Μ');
  return `<div class="dash-vol-seg an-range-seg" role="group" aria-label="${esc(label)}">${RANGE_MONTHS.map(
    (m) => `<button type="button" class="dash-vol-btn${m === _rangeMonths ? ' active' : ''}" data-action="analytics:setRange"
      data-months="${m}" aria-pressed="${m === _rangeMonths}" aria-label="${m} ${esc(unit)}">${m}${esc(short)}</button>`
  ).join('')}</div>`;
}

/**
 * Окно общее для графика объёма и листа индекса (решение Gio 3A): правим оба на месте.
 * @param {number} months
 * @param {any[]} workouts кеш тренировок вью
 */
export function setRange(months, workouts) {
  if (!RANGE_MONTHS.includes(months) || months === _rangeMonths) return;
  _rangeMonths = months;
  saveRangePref(months);
  haptic(6);
  document.querySelectorAll('.an-range-seg .dash-vol-btn').forEach((b) => {
    const on = Number(/** @type {HTMLElement} */ (b).dataset.months) === months;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  // UX-2i: сегмент живёт и в карточке «Время в зале» — без stats-range объём остаётся прежним
  if (flag('stats-range')) renderWeeklyCalendar(workouts, { months });
  renderGymTime(workouts, months);
  const card = document.querySelector('.idx-sheet .ex-chart-card');
  if (card) fillIndexChart(card, workouts);
}

/**
 * Графики окна после загрузки/правки данных: объём (stats-range / weekly-calendar) и «Время в зале».
 * @param {any[]} workouts
 * @returns {boolean} false — объём рисует легаси-график вью
 */
export function drawRange(workouts) {
  renderGymTime(workouts, _rangeMonths);
  if (flag('stats-range')) renderWeeklyCalendar(workouts, { months: _rangeMonths });
  else if (flag('weekly-calendar')) renderWeeklyCalendar(workouts);
  else return false;
  return true;
}

/** Окно индекса для листа: недели для 1/3 мес, месяцы для 6/12 (решение 2A). */
function _indexOpts() {
  return flag('stats-range') ? { step: rangeStep(_rangeMonths), since: rangeSince(_rangeMonths) } : undefined;
}

/**
 * Нарисовать график индекса в карточку листа; узел пересоздаётся — скраб навешивается заново.
 * @param {Element} card
 * @param {any[]} workouts
 */
export function fillIndexChart(card, workouts) {
  const plot = strengthIndexPlot(workouts, _indexOpts());
  const fresh = document.createElement('div');
  fresh.className = card.className;
  fresh.innerHTML = plot
    ? `<div class="ex-chart-title">${t('analytics.index_trend')}</div>${plot.html}`
    : `<div class="ex-chart-title">${t('analytics.index_trend')}</div><div class="an-range-empty">${tri(
        'Мало данных за окно — выбери окно шире',
        'Not enough data in this range — pick a wider one',
        'Λίγα δεδομένα σε αυτό το εύρος — διάλεξε μεγαλύτερο'
      )}</div>`;
  card.replaceWith(fresh);
  if (plot) {
    wireScrub(fresh, plot.pts, {
      viewW: plot.viewW,
      viewH: plot.viewH,
      format: (p) => ({ val: String(p.v), sub: plot.fmt(p.t) }),
    });
  }
}
