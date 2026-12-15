// @ts-check
/* ════════════════════════════════════════════════════════
   analytics.view.js — Analytics view layer
   Charts, calendar heatmap, DOM rendering
   ════════════════════════════════════════════════════════ */

import { esc, haptic, dismissOverlay } from './shared/utils.js';
import { Spring } from './shared/spring.js';
import { flag } from './flags.js';
import {
  CalState,
  calPrev as storePrev,
  calNext as storeNext,
  calendarDayMarkers,
  calendarStubTimestamp,
  fetchAllData,
  fetchWorkoutsOnly,
  isCalendarToday,
  averageDurationMs,
  fetchWeeklyTrend,
  fmtVol,
  weekLabel,
  periodRange,
  loadPeriodPref,
  savePeriodPref,
  PERIOD_DAYS,
  fetchExerciseHistory,
  getCachedOrComputeProgressionCurves,
  RANGE_MONTHS,
  loadRangePref,
  saveRangePref,
  rangeStep,
  rangeSince,
} from './analytics.store.js';
import { pplTonnageFrom } from './db.js';
import { t, tri } from './locale.store.js';
import {
  renderStrengthHero,
  renderStrengthCurves,
  wireScrub,
  fmtMon,
  GOLD,
  strengthIndexPlot,
  valueBand,
  findGaps,
  curvePaths,
  roundDot,
  gapZones,
  pauseLabel,
  SESSION_GAP_DAYS,
} from './analytics.strength-curves.js';
import { renderPplGauge } from './shared/ppl-gauge.js';
import { ORM_BODY_ID, mergeORMRows, ormSectionHtml, setORMExpanded } from './shared/orm-list.js';
import { openCalendarPicker } from './analytics.cal-picker.js';
import { renderWeeklyCalendar } from './analytics.weekly-chart.js';
import { openAllExercisesSheet } from './analytics.all-exercises.js';
import { calculateProgressionCurves } from './analytics.progression-curves.js';
import { on } from './events.js';
import { takeStatsFocus, findFamilyCard } from './shared/stats-focus.js';
import { fmtDate, fmtWeight } from './shared/format.js';
import { pplColor, pplColorAlpha, isPplType } from './shared/ppl-color.js';

on('analytics:calPrev', () => calPrev());
on('analytics:calNext', () => calNext());
/** Модуль листа календаря (флаг `cal-sheet`), грузится по первому тапу. */
let _calSheet = null;
on('analytics:openCal', async () => {
  _calSheet = await import('./analytics.calendar.js');
  haptic(6);
  _calSheet.openCalendarSheet(refreshCalendar);
});
on('analytics:startFirst', () => window.Nav.go('s-train', { force: true }));
on('analytics:periodMenu', () => _openPeriodSheet());
on('analytics:setRange', (el) => _setRange(Number(el?.dataset?.months)));
on('analytics:openExercise', (el) => {
  const name = el?.dataset?.exercise;
  if (name) openExerciseHistoryModal(name);
});
on('analytics:openIndex', () => openStrengthIndexModal());
on('analytics:allExercises', () => openAllExercisesSheet(calculateProgressionCurves(_workoutsCache, { minMonths: 1, limit: 100000 })));
on('analytics:toggleORM', (el) => _toggleORM(el));

// PPL-цвет берётся из токенов темы — см. `js/shared/ppl-color.js` (DS-1).

function svgArrow(dir) {
  const p = {
    minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px;">${p[dir]}</svg>`;
}

/* ══════════════════════════════════════════════
   MAIN LOAD
   ══════════════════════════════════════════════ */

let _activeTab = 'performance'; // 'performance' | 'measurements'
let _workoutsCache = [];
let _period = 'month';
let _customRange = null;
/** UX-2h: окно графиков объёма и индекса, месяцы (флаг `stats-range`). */
let _rangeMonths = 3;

const PERIOD_LABEL_KEY = {
  week: 'analytics.period_week',
  month: 'analytics.period_month',
  '3month': 'analytics.period_3month',
  custom: 'analytics.period_custom',
};

/**
 * Load and render the full analytics screen.
 * @returns {Promise<void>}
 */
export async function load() {
  const focusFamily = takeStatsFocus(); // DATA-4: «График» из радара — один заход, фокус сбрасывается
  const screen = document.getElementById('s-stats');
  if (!screen) return;

  ({ period: _period, customRange: _customRange } = loadPeriodPref());
  _rangeMonths = loadRangePref();

  screen.innerHTML = `
    <div id="an-premium-hero" hidden></div>
    <div class="screen-header an-header" id="an-legacy-header">
      <div>
        <div class="screen-title">${t('analytics.title')}</div>
        <div class="screen-sub">${t('analytics.sub')}</div>
      </div>
      ${flag('cal-sheet') ? `<button class="btn-preset an-cal-btn" id="an-cal-btn" data-action="analytics:openCal" aria-label="${tri('Календарь', 'Calendar', 'Ημερολόγιο')}" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="16" height="16" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="4"/><path d="M16 2v4M8 2v4M3 10h18"/></svg></button>` : ''}
      <button class="btn-preset an-period-btn" id="an-period-btn" data-action="analytics:periodMenu"
              aria-label="${t('analytics.period_title')}">
        <span id="an-period-label">${t(PERIOD_LABEL_KEY[_period])}</span>
        <svg viewBox="0 0 24 24" fill="currentColor" width="12" height="12" aria-hidden="true">
          <circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/>
        </svg>
      </button>
    </div>

    <div id="stats-tab-content" class="animate-in">
      <!-- Content injected by load -->
    </div>
  `;

  const container = document.getElementById('stats-tab-content');
  if (!container) return;

  container.innerHTML = `
      <div id="strength-hero" class="stagger-item" style="margin-top:var(--sp-2); animation-delay: 0.03s"></div>

      <div class="stat-row stagger-item" id="an-legacy-chips" style="margin-top:var(--sp-2); animation-delay: 0.05s">
        <div class="stat-chip">
          <div class="stat-chip-val" id="an-total-sessions">—</div>
          <div class="stat-chip-label">${t('analytics.sessions')}</div>
        </div>
        <div class="stat-chip">
          <div class="stat-chip-val" id="an-total-vol">—<span class="stat-chip-unit">kg</span></div>
          <div class="stat-chip-label">${t('analytics.total_vol')}</div>
        </div>
        <div class="stat-chip">
          <div class="stat-chip-val" id="an-avg-time">—<span class="stat-chip-unit">m</span></div>
          <div class="stat-chip-label">${t('analytics.avg_time')}</div>
        </div>
      </div>

      <!-- ── PPL Balance ── -->
      <div class="section-header stagger-item" style="margin-top:var(--sp-3); animation-delay: 0.1s">
        <span class="section-label">${t('analytics.ppl_balance')}</span>
      </div>
      <div class="chart-card stagger-item" id="ppl-gauge-analytics" style="padding:var(--sp-2); animation-delay: 0.1s"></div>

      <!-- ── Strength Progression (premium per-lift curves) ── -->
      <div class="section-header stagger-item" style="margin-top:var(--sp-4); animation-delay: 0.11s">
        <span class="section-label">${tri('Прогресс силы', 'Strength Progression', 'Πρόοδος δύναμης')}</span>
      </div>
      <div id="strength-curves" class="stagger-item" style="animation-delay: 0.11s"></div>
      <div class="section-header" id="an-allex-head" hidden>
        <span class="section-label"></span>
        <button class="btn-text" data-action="analytics:allExercises">${tri('Все упражнения', 'All exercises', 'Όλες οι ασκήσεις')}</button>
      </div>

      <!-- ── Monthly Calendar ── -->
      <div class="chart-card stagger-item" id="an-legacy-cal" style="padding:var(--sp-2); margin-top:var(--sp-4); animation-delay: 0.12s;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: var(--sp-2);">
          <div>
            <div id="cal-month-label" style="font-size:var(--fs-3); font-weight:var(--fw-bold); color:var(--c-text-1);">Month Year</div>
            <!-- 2px — лок-ап «заголовок + подпись», ниже нижней ступени --sp-0-5. -->
            <div style="font-size:var(--fs-1); color:var(--c-text-3); margin-top: 2px;">Workout Heatmap</div>
          </div>
          <div style="display:flex; gap:var(--sp-1);">
            <button class="btn-icon-nav" id="cal-prev" data-action="analytics:calPrev" style="background:var(--c-surface-h); border-radius:50%; width:28px; height:28px; display:flex; align-items:center; justify-content:center; color:var(--c-text-2); border:none; cursor:pointer;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="14" height="14"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <button class="btn-icon-nav" id="cal-next" data-action="analytics:calNext" style="background:var(--c-surface-h); border-radius:50%; width:28px; height:28px; display:flex; align-items:center; justify-content:center; color:var(--c-text-2); border:none; cursor:pointer;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="14" height="14"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>
        </div>
        <div id="cal-card" class="cal-card"></div>
      </div>

      <div class="section-header stagger-item" style="margin-top:var(--sp-4); animation-delay: 0.15s">
        <span class="section-label">${t('analytics.weekly_progress')}</span>
        <span class="badge badge-accent" id="an-week-best">—</span>
      </div>
      <div class="chart-card stagger-item" style="animation-delay: 0.15s">${flag('stats-range') ? `<div class="an-range-row">${_rangeSegHtml()}</div>` : ''}<canvas id="cv-volume" height="140"></canvas></div>

      <div id="orm-section" class="stagger-item" style="margin-top:var(--sp-4); animation-delay: 0.2s"></div>
      
      <div style="height:40px"></div>
    `;

  const { workouts, orms } = await fetchAllData();

  if (!workouts.length) {
    container.innerHTML = `
        <div class="empty-state" style="padding: var(--sp-6) var(--sp-4); text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 300px;">
          <div class="empty-icon-wrap" style="width: 80px; height: 80px; background: var(--c-surface-h); border-radius: 50%; display: flex; align-items: center; justify-content: center; margin-bottom: var(--sp-3); color: var(--c-accent);">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="40" height="40">
              <path d="M21.21 15.89A10 10 0 1 1 8 2.83M22 12A10 10 0 0 0 12 2v10z"/>
            </svg>
          </div>
          <div class="empty-title" style="font-size: var(--fs-4); font-weight: var(--fw-bold); color: var(--c-text-1); margin-bottom: var(--sp-1);">
            ${t('analytics.empty_title')}
          </div>
          <div class="empty-desc" style="color: var(--c-text-3); max-width: 240px; line-height: 1.4; margin-bottom: var(--sp-4);">
            ${t('analytics.empty_desc')}
          </div>
          <div class="pp-bento-cell pp-bento-glow" style="--bento-color: var(--c-accent); --bento-glow: var(--glow-accent-md); align-items: center; padding: var(--sp-2); margin-top: var(--sp-3);" data-action="analytics:startFirst"><div class="pp-bento-val" style="color: var(--c-accent); font-size: var(--fs-5);">${t('analytics.start_first')}</div></div>
        </div>
      `;
    return;
  }

  _workoutsCache = workouts;
  if (flag('cal-sheet')) {
    document.getElementById('an-legacy-cal').hidden = true;
    document.getElementById('an-cal-btn').hidden = false;
  }
  if (flag('stats-premium-header')) {
    const legacyHdr = document.getElementById('an-legacy-header');
    const legacyChips = document.getElementById('an-legacy-chips');
    if (legacyHdr) legacyHdr.hidden = true;
    if (legacyChips) legacyChips.hidden = true;
    const { renderAnalyticsHero } = await import('./analytics.hero-header.js');
    renderAnalyticsHero(document.getElementById('an-premium-hero'), {
      workouts,
      period: _period,
      customRange: _customRange,
      onStepPeriod: (next) => _applyPeriod(next),
    });
  }
  renderStrengthHero(workouts, document.getElementById('strength-hero'));
  _renderQuickStats();
  _renderPPLBalance();
  try {
    const curves = await getCachedOrComputeProgressionCurves(
      workouts,
      flag('stats-families') ? { minMonths: 1, families: true } : { minMonths: 1 },
    );
    renderStrengthCurves(curves, document.getElementById('strength-curves'));
  } catch (err) {
    console.warn('[analytics.view] progression curves render error:', err);
    renderStrengthCurves(workouts, document.getElementById('strength-curves'));
  }
  _focusFamilyCard(focusFamily);
  _showAllExercisesEntry(workouts);
  _renderCalendar(workouts);
  if (flag('stats-range')) renderWeeklyCalendar(workouts, { months: _rangeMonths });
  else if (flag('weekly-calendar')) renderWeeklyCalendar(workouts);
  else _renderVolumeChart(workouts, await fetchWeeklyTrend(10));
  _renderORMList(orms);
}

/** ANL-A11: при `stats-families` OFF карточки режутся лимитом — даём вход к полному списку.
 * Виден, только если карточки показали не все упражнения. */
function _showAllExercisesEntry(workouts) {
  const head = document.getElementById('an-allex-head');
  if (!head || flag('stats-families')) return;
  const shown = document.querySelectorAll('#strength-curves .sc-card').length;
  head.hidden = calculateProgressionCurves(workouts, { minMonths: 1, limit: 100000 }).length <= shown;
}

/** Подсветить и показать карточку семейства (флаг `stats-families`); нет карточки — Stats как раньше.
 * @param {string|null} family */
function _focusFamilyCard(family) {
  const card = findFamilyCard(document.querySelectorAll('#strength-curves .sc-card'), family);
  if (!card) return;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  card.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  card.classList.add('sc-focus');
  setTimeout(() => card.classList.remove('sc-focus'), 2400);
}

/** Workouts inside the currently selected period (AN-1). */
function _periodWorkouts() {
  const { since, until } = periodRange(_period, _customRange);
  return _workoutsCache.filter((w) => w.timestamp >= since && w.timestamp <= until);
}

function _renderQuickStats() {
  const recent = _periodWorkouts();
  const totalVol = recent.reduce((s, w) => s + (w.tonnage || 0), 0);
  const avgMs = averageDurationMs(recent);
  _set('an-total-sessions', recent.length);
  _set('an-total-vol', fmtVol(totalVol) + '<span class="stat-chip-unit">kg</span>');
  _set('an-avg-time', Math.round(avgMs / 60000) + '<span class="stat-chip-unit">m</span>');
}

function _renderPPLBalance() {
  renderPplGauge(document.getElementById('ppl-gauge-analytics'), pplTonnageFrom(_periodWorkouts()));
}

/** Re-render only the period-scoped blocks (Quick Stats + PPL Balance).
 *  Strength Index/Progression are all-time journeys (curves need ≥3 months
 *  of history to draw at all), the calendar has its own month navigation,
 *  and 1RM records are all-time PRs — filtering those to a week/month
 *  window would make them empty or misleading, so they stay untouched. */
function _applyPeriod(period, customRange = null) {
  _period = period;
  _customRange = customRange;
  savePeriodPref(period, customRange);
  _set('an-period-label', t(PERIOD_LABEL_KEY[period]));
  _renderQuickStats();
  _renderPPLBalance();
  if (flag('stats-premium-header')) {
    import('./analytics.hero-header.js').then((m) => m.syncAnalyticsHero(_workoutsCache, _period, _customRange));
  }
  haptic(10);
}

function _renderCalendar(workouts) {
  CalState.workouts = workouts;
  _drawCalendar();
}

/* ══════════════════════════════════════════════
   PERIOD SHEET (AN-1)
   ══════════════════════════════════════════════ */

function _fmtDateInput(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function _openPeriodSheet() {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay sd-overlay';
  overlay.style.zIndex = '4000';

  const now = Date.now();
  const fromVal = _fmtDateInput(_customRange?.from ?? now - 30 * 86400000);
  const toVal = _fmtDateInput(_customRange?.to ?? now);
  const todayVal = _fmtDateInput(now);

  const rows = /** @type {Array<['week'|'month'|'3month', string]>} */ ([
    ['week', 'analytics.period_week'],
    ['month', 'analytics.period_month'],
    ['3month', 'analytics.period_3month'],
  ])
    .map(
      ([key, labelKey]) => `
    <button class="period-row ${_period === key ? 'active' : ''}" data-period="${key}">
      <span>${t(labelKey)}</span>
      <span class="period-row-hint">${PERIOD_DAYS[key]}${tri(' дн.', 'd', ' ημ.')}</span>
    </button>`
    )
    .join('');

  overlay.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <div class="modal-title">${t('analytics.period_title')}</div>
        <button class="btn-icon-sm" id="an-period-close" aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="18" height="18">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="period-list">
        ${rows}
        <button class="period-row ${_period === 'custom' ? 'active' : ''}" data-period="custom" id="an-period-custom-toggle">
          <span>${t('analytics.period_custom')}</span>
        </button>
      </div>
      <div class="period-custom-fields" id="an-period-custom-fields" hidden>
        <div class="period-field">
          <label for="an-period-from">${t('analytics.period_from')}</label>
          <input type="date" id="an-period-from" class="bs-date-inp" value="${fromVal}" max="${todayVal}">
        </div>
        <div class="period-field">
          <label for="an-period-to">${t('analytics.period_to')}</label>
          <input type="date" id="an-period-to" class="bs-date-inp" value="${toVal}" max="${todayVal}">
        </div>
        <button class="btn btn-primary" id="an-period-apply">${t('analytics.period_apply')}</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);

  const close = () => dismissOverlay(overlay);

  const customFields = overlay.querySelector('#an-period-custom-fields');
  if (_period === 'custom') customFields.hidden = false;

  overlay.querySelectorAll('.period-row[data-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const period = btn.dataset.period;
      if (period === 'custom') {
        overlay
          .querySelectorAll('.period-row')
          .forEach((r) => r.classList.toggle('active', r === btn));
        customFields.hidden = false;
        return;
      }
      _applyPeriod(period);
      close();
    });
  });

  overlay.querySelector('#an-period-apply')?.addEventListener('click', () => {
    const fromInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#an-period-from'));
    const toInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#an-period-to'));
    const from = new Date(fromInput.value + 'T00:00:00').getTime();
    const to = new Date(toInput.value + 'T23:59:59').getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) return;
    _applyPeriod('custom', { from, to });
    close();
  });

  overlay.querySelector('#an-period-close').addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
}

export function calPrev() {
  storePrev();
  _drawCalendar();
}
export function calNext() {
  storeNext();
  _drawCalendar();
}

function _drawCalendar() {
  const card = document.getElementById('cal-card');
  const label = document.getElementById('cal-month-label');
  if (!card) return;
  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  if (label) label.textContent = monthNames[CalState.month] + ' ' + CalState.year;
  const workedDays = calendarDayMarkers(CalState.workouts, CalState.year, CalState.month);
  const firstDay = new Date(CalState.year, CalState.month, 1).getDay();
  const daysInMonth = new Date(CalState.year, CalState.month + 1, 0).getDate();
  const startOffset = firstDay === 0 ? 6 : firstDay - 1;
  const dayLabels = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  let html = `<div class="cal-day-headers">${dayLabels.map((d) => `<div class="cal-day-hdr">${d}</div>`).join('')}</div><div class="cal-grid">`;
  for (let i = 0; i < startOffset; i++) html += `<div class="cal-cell empty"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const entry = workedDays[d],
      type = entry?.type || '',
      isToday = isCalendarToday(CalState.year, CalState.month, d);
    const style = isPplType(type)
      ? `background:${pplColorAlpha(type, 0.125)};border-color:${pplColorAlpha(type, 0.25)}`
      : '';
    html += `<div class="cal-cell ${type ? 'has-workout' : ''} ${isToday ? 'cal-today' : ''}" style="${style}" data-day="${d}" data-type="${type}" data-wid="${entry?.id ?? ''}" data-sets="${entry?.hasSets ? '1' : ''}"><span class="cal-num">${d}</span>${isPplType(type) ? `<div class="cal-dot" style="background:${pplColor(type)}"></div>` : ''}</div>`;
  }
  card.innerHTML = html + `</div>`;
  card.querySelector('.cal-grid')?.addEventListener('click', (e) => {
    const cell = /** @type {HTMLElement} */ (e.target).closest('.cal-cell');
    if (!cell || cell.classList.contains('empty')) return;
    // IDB keys are typed: legacy ids are numbers, CRDT ids are UUID strings
    const wid = cell.dataset.wid || '';
    const existingId = wid === '' ? null : /^\d+$/.test(wid) ? parseInt(wid) : wid;
    const day = parseInt(cell.dataset.day);
    // ANL-A1: пустой будущий день — не кнопка; запись из прошлых версий (заглушка) открывается, чтобы её можно было убрать.
    if (existingId === null && calendarStubTimestamp(CalState.year, CalState.month, day) === null) return;
    calDayClick(
      CalState.year,
      CalState.month,
      day,
      cell.dataset.type,
      existingId,
      cell.dataset.sets === '1'
    );
  });
}

export function calDayClick(year, month, day, existingType, existingId, hasSets = false) {
  openCalendarPicker(year, month, day, existingType, existingId, hasSets, refreshCalendar);
}

/**
 * ANL-A2: после правки дня перерисовать только календарь и то, что от записей зависит
 * (чипы, баланс PPL). Полный `load()` пересобирал экран — скролл улетал наверх,
 * лесенка `stagger-item` играла заново. Экран ещё не загружен — полный `load()`.
 * @returns {Promise<void>}
 */
export async function refreshCalendar() {
  // cal-sheet: открытый лист обновляется первым — и тогда, когда экран под ним стал пустым.
  if (_calSheet) {
    CalState.workouts = await fetchWorkoutsOnly();
    _calSheet.redrawCalendarSheet();
  }
  if (!document.getElementById('cal-card')) return load();
  const workouts = await fetchWorkoutsOnly();
  if (!workouts.length) return load(); // последнюю запись убрали — нужен пустой экран
  _workoutsCache = workouts;
  _renderQuickStats();
  _renderPPLBalance();
  _renderCalendar(workouts);
  if (flag('stats-range')) renderWeeklyCalendar(workouts, { months: _rangeMonths });
  else if (flag('weekly-calendar')) renderWeeklyCalendar(workouts);
  if (flag('stats-premium-header')) {
    import('./analytics.hero-header.js').then((m) => m.syncAnalyticsHero(_workoutsCache, _period, _customRange));
  }
}

/** Сегмент 1/3/6/12 мес — тот же контрол, что 7/30/90 на Главной (`.dash-vol-seg`). */
function _rangeSegHtml() {
  const label = tri('Окно графика', 'Chart range', 'Εύρος γραφήματος');
  const unit = tri('мес', 'mo', 'μήν');
  const short = tri('М', 'M', 'Μ');
  return `<div class="dash-vol-seg an-range-seg" role="group" aria-label="${esc(label)}">${RANGE_MONTHS.map(
    (m) => `<button type="button" class="dash-vol-btn${m === _rangeMonths ? ' active' : ''}" data-action="analytics:setRange"
      data-months="${m}" aria-pressed="${m === _rangeMonths}" aria-label="${m} ${esc(unit)}">${m}${esc(short)}</button>`
  ).join('')}</div>`;
}

/** Окно общее для графика объёма и листа индекса (решение Gio 3A): правим оба на месте. */
function _setRange(months) {
  if (!RANGE_MONTHS.includes(months) || months === _rangeMonths) return;
  _rangeMonths = months;
  saveRangePref(months);
  haptic(6);
  document.querySelectorAll('.an-range-seg .dash-vol-btn').forEach((b) => {
    const on = Number(/** @type {HTMLElement} */ (b).dataset.months) === months;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  renderWeeklyCalendar(_workoutsCache, { months });
  const card = document.querySelector('.idx-sheet .ex-chart-card');
  if (card) _fillIndexChart(card);
}

/** Окно индекса для листа: недели для 1/3 мес, месяцы для 6/12 (решение 2A). */
function _indexOpts() {
  return flag('stats-range') ? { step: rangeStep(_rangeMonths), since: rangeSince(_rangeMonths) } : undefined;
}

/** Нарисовать график индекса в карточку листа; узел пересоздаётся — скраб навешивается заново. */
function _fillIndexChart(card) {
  const plot = strengthIndexPlot(_workoutsCache, _indexOpts());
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

function _renderVolumeChart(workouts, buckets) {
  const canvas = document.getElementById('cv-volume');
  if (!canvas) return;

  const max = Math.max(...buckets.map((b) => b.tonnage), 1);
  const best = Math.max(...buckets.map((b) => b.tonnage));
  const el = document.getElementById('an-week-best');
  if (el) el.textContent = fmtVol(best) + ' kg best';

  // ── PPL dominant type per bucket (5-4) ────────────────────────────────────
  // For each bucket, sum tonnage by session type; winner drives the bar colour.
  const bucketType = buckets.map((b) => {
    const ppl = { push: 0, pull: 0, legs: 0 };
    workouts.forEach((w) => {
      if (w.timestamp >= b.start && w.timestamp < b.end && isPplType(w.type)) {
        ppl[w.type] += w.tonnage || 0;
      }
    });
    const dominant = Object.entries(ppl).sort((a, z) => z[1] - a[1])[0];
    return dominant && dominant[1] > 0 ? dominant[0] : null;
  });

  const W = canvas.offsetWidth || 320;
  canvas.width = W * devicePixelRatio;
  canvas.height = 140 * devicePixelRatio;
  const ctx = canvas.getContext('2d');
  ctx.scale(devicePixelRatio, devicePixelRatio);

  const pad = { t: 24, b: 28, l: 8, r: 8 };
  const bW = (W - pad.l - pad.r) / buckets.length;
  const gap = bW * 0.3;
  const chartH = 140 - pad.t - pad.b;

  buckets.forEach((b, i) => {
    const x = pad.l + i * bW + gap / 2;
    const bw = bW - gap;
    const bh = b.tonnage ? Math.max(4, (b.tonnage / max) * chartH) : 2;
    const y = pad.t + chartH - bh;

    const isBest = b.tonnage === best && best > 0;
    const barHex = pplColor(bucketType[i]);

    // Gradient bar: PPL color at top, fade to transparent at bottom
    const grad = ctx.createLinearGradient(x, y, x, y + bh);
    grad.addColorStop(0, isBest ? barHex : pplColorAlpha(bucketType[i], 0.314));
    grad.addColorStop(1, pplColorAlpha(bucketType[i], 0.04)); // near-transparent base
    ctx.fillStyle = grad;
    _roundRect(ctx, x, y, bw, bh, 4);
    ctx.fill();

    // Best week: thin top accent line (PPL solid)
    if (isBest) {
      ctx.fillStyle = barHex;
      ctx.fillRect(x, y, bw, 2);
    }

    // Week label
    ctx.fillStyle = '#a1a1aa';
    ctx.font = `700 9px 'Manrope', sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(weekLabel(b), x + bw / 2, 140 - 10);

    // Volume value on top
    if (b.tonnage > 0) {
      ctx.fillStyle = isBest ? '#ffffff' : pplColorAlpha(bucketType[i], 0.8);
      ctx.font = `800 10px 'Instrument Sans', sans-serif`;
      ctx.fillText(fmtVol(b.tonnage), x + bw / 2, y - 6);
    }
  });
}

/** Строки списка 1RM (после склейки) и живые пружины полос — для раскрытия/сворачивания. */
let _ormRows = [];
let _ormSprings = [];

/** Список свёрнут по умолчанию (ANL-2); пружина полос стартует в _toggleORM, не здесь. */
function _renderORMList(orms) {
  const el = document.getElementById('orm-section');
  if (!el) return;
  _ormRows = mergeORMRows(orms);
  _ormSprings = [];
  el.innerHTML = ormSectionHtml(_ormRows, { title: t('analytics.est_1rm') });
}

function _toggleORM(btn) {
  const body = document.getElementById(ORM_BODY_ID);
  if (!body) return;
  const expanded = !body.classList.contains('expanded');
  setORMExpanded(btn, body, expanded);
  haptic(8);
  _animateORMBars(_ormRows, expanded);
}

/** Раскрытие — пружина по полосам с нуля; сворачивание гасит живые пружины и сбрасывает полосы. */
function _animateORMBars(rows, expanded) {
  _ormSprings.forEach((s) => s.stop());
  _ormSprings = [];
  rows.forEach((o, i) => {
    const bar = document.getElementById(`an-orm-bar-${i}`);
    if (!bar) return;
    if (!expanded) {
      bar.style.transform = '';
      return;
    }
    const targetWidth = Math.min(100, (o.value / 250) * 100);
    _ormSprings.push(
      Spring.animate({
        from: 0,
        to: targetWidth,
        stiffness: 120,
        damping: 14,
        onUpdate: (v) => {
          bar.style.transform = `scaleX(${v / 100})`;
        },
      })
    );
  });
}

/**
 * Open the Strength Index drill-down sheet (hero sparkline is 96×36 — unreadable
 * as a graph on a phone, and the card itself had no tap target).
 */
function openStrengthIndexModal() {
  const plot = strengthIndexPlot(_workoutsCache);
  if (!plot) return;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay sd-overlay ex-history-overlay';
  overlay.style.zIndex = '4000';

  const gainTxt = `${plot.gain >= 0 ? '+' : ''}${plot.gain}%`;
  overlay.innerHTML = `
    <div class="modal-sheet ex-history-sheet idx-sheet" style="--sc:var(--c-accent)">
      <div class="modal-handle"></div>
      <div class="ex-history-head">
        <div class="ex-head-info">
          <div class="ex-history-title">${t('analytics.index_detail')}</div>
          <span class="ex-type-pill" style="color:var(--c-accent);background:var(--c-accent-bg);border-color:var(--c-border-h)">${esc(gainTxt)}</span>
        </div>
        <button class="btn-icon-sm" id="idx-close" aria-label="${t('journal.close')}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="18" height="18">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="sh-score idx-sheet-score">${plot.score}<span class="sh-gain ${plot.gain >= 0 ? 'up' : 'down'}">${esc(gainTxt)}</span></div>
      <div class="sh-cap idx-sheet-cap">${t('analytics.index_cap')}</div>
      ${flag('stats-range') ? `<div class="an-range-row">${_rangeSegHtml()}</div>` : ''}
      <div class="ex-chart-card chart-card">
        <div class="ex-chart-title">${t('analytics.index_trend')}</div>
        ${plot.html}
      </div>
    </div>`;

  document.body.appendChild(overlay);

  const close = () => dismissOverlay(overlay);
  overlay.querySelector('#idx-close')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  const chartCard = overlay.querySelector('.ex-chart-card');
  if (chartCard && flag('stats-range')) _fillIndexChart(chartCard);
  else if (chartCard) {
    wireScrub(chartCard, plot.pts, {
      viewW: plot.viewW,
      viewH: plot.viewH,
      format: (p) => ({ val: String(p.v), sub: fmtMon(p.t) }),
    });
  }
  haptic(10);
}

/**
 * Open the detailed history and progression modal for a single exercise (AN-2).
 * @param {string} exerciseName
 */
export function openExerciseHistoryModal(exerciseName) {
  if (!exerciseName) return;
  const history = fetchExerciseHistory(_workoutsCache, exerciseName);
  const color = pplColor(history.type);

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay sd-overlay ex-history-overlay';
  overlay.style.zIndex = '4000';

  const typeName = history.type.charAt(0).toUpperCase() + history.type.slice(1);
  const deltaTxt = (history.delta >= 0 ? '+' : '') + Math.round(history.delta);
  const totalVolTxt = fmtVol(history.totalVolume);

  // SVG Chart geometry
  let chartHtml = '';
  const W = 320,
    H = 110,
    padX = 8,
    padTop = 14,
    padBot = 22;
  const ptsGeo = [];
  /** @type {{x0:number,x1:number,text:string}[]} */
  let gapZonesGeo = [];
  let gapNote = '';

  if (history.pts.length >= 2) {
    const t0 = history.pts[0].t,
      tN = history.pts[history.pts.length - 1].t,
      tr = tN - t0 || 1;
    const vs = history.pts.map((p) => p.v);
    const { vmin, vr } = valueBand(vs);
    const X = (p) => padX + ((p.t - t0) / tr) * (W - 2 * padX);
    const Y = (p) => padTop + (1 - (p.v - vmin) / vr) * (H - padTop - padBot);
    history.pts.forEach((p) => ptsGeo.push({ x: X(p), y: Y(p), v: p.v, t: p.t }));

    // FIELD-3: точки здесь — сессии с реальными датами, порог в днях работает как есть.
    const gaps = findGaps(history.pts, SESSION_GAP_DAYS);
    gapZonesGeo = gapZones(ptsGeo, gaps, false);
    const { line, area, extra } = curvePaths(ptsGeo, gaps, { H, color });
    if (gaps.length) {
      const longest = gaps.reduce((a, g) => (g.days > a.days ? g : a));
      gapNote = ` · <span class="sc-gap-note">${pauseLabel(longest.days, false)}</span>`;
    }
    const peakI = vs.indexOf(Math.max(...vs));
    const gid = `ex-chart-grad-${Date.now()}`;

    chartHtml = `
      <div class="sc-plot ex-chart-plot">
        <svg class="sc-chart ex-svg-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(history.name)} progression curve">
          <defs>
            <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${color}" stop-opacity="0.28"/>
              <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <path d="${area}" fill="url(#${gid})"/>
          <path d="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" class="sc-stroke"/>${extra}
          ${roundDot(ptsGeo[peakI].x, ptsGeo[peakI].y, { r: 3.5, fill: GOLD, cls: 'sc-peak-dot' })}
          ${roundDot(ptsGeo[ptsGeo.length - 1].x, ptsGeo[ptsGeo.length - 1].y, { r: 3.5, fill: color, cls: 'sc-cur-dot' })}
        </svg>
        <div class="sc-scrub" aria-hidden="true">
          <div class="sc-scrub-line"></div>
          <div class="sc-scrub-dot"></div>
          <div class="sc-scrub-tip"><b></b><span></span></div>
        </div>
      </div>
      <div class="sc-axis">
        <span>${fmtMon(t0)}</span>
        <span>${history.sessionsCount} ${tri('сессий', 'sessions', 'προπονήσεις')}${gapNote}</span>
        <span>${fmtMon(tN)}</span>
      </div>`;
  } else if (history.pts.length === 1) {
    const p = history.pts[0];
    chartHtml = `
      <div class="ex-single-point-card">
        <div class="ex-single-val">${p.v} <span class="ex-stat-unit">kg</span></div>
        <div class="ex-single-date">${fmtMon(p.t)} (1 ${tri('сессия', 'session', 'προπόνηση')})</div>
      </div>`;
  } else {
    chartHtml = `<div class="ex-no-history">${t('analytics.ex_no_history')}</div>`;
  }

  // Sessions log
  const sessionsLogHtml = [...history.sessions]
    .reverse()
    .map((s) => {
      const dateStr = fmtDate(s.timestamp, { day: 'numeric', month: 'short', year: 'numeric' });
      const setsChips = (s.sets || [])
        .map((set, idx) => {
          const skipped = set?.done === false ? ' skipped' : '';
          const w = Number(set?.weight) || 0;
          const reps = Number(set?.reps) || 0;
          return `<span class="ex-set-chip${skipped}"><span class="ex-set-idx">${idx + 1}</span>${esc(fmtWeight(w))}<span class="ex-set-u">kg</span> × ${reps}</span>`;
        })
        .join('');

      return `
      <div class="ex-session-row">
        <div class="ex-session-meta">
          <span class="ex-session-date">${esc(dateStr)}</span>
          <span class="ex-session-vol">${esc(fmtVol(s.volume))}<span class="ex-stat-unit">kg</span></span>
        </div>
        <div class="ex-session-sets">${setsChips || `<span class="ex-nosets">${t('journal.no_sets')}</span>`}</div>
      </div>`;
    })
    .join('');

  overlay.innerHTML = `
    <div class="modal-sheet ex-history-sheet" style="--sc:${color}">
      <div class="modal-handle"></div>
      <div class="ex-history-head">
        <div class="ex-head-info">
          <div class="ex-history-title">${esc(history.name)}</div>
          <span class="ex-type-pill" style="color:${color};background:${color}18;border-color:${color}40">${esc(typeName)}</span>
        </div>
        <button class="btn-icon-sm" id="ex-history-close" aria-label="${t('journal.close')}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="18" height="18">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>

      <div class="ex-stats-grid">
        <div class="ex-stat-cell">
          <div class="ex-stat-val">${history.best1RM ? `${history.best1RM}<span class="ex-stat-unit">kg</span>` : '—'}</div>
          <div class="ex-stat-lbl">${t('analytics.ex_best_1rm')}</div>
        </div>
        <div class="ex-stat-cell">
          <div class="ex-stat-val">${history.bestWeight ? `${history.bestWeight}<span class="ex-stat-unit">kg</span>` : '—'}</div>
          <div class="ex-stat-lbl">${t('analytics.ex_max_weight')}</div>
          ${history.sessionsCount > 1 ? `<span class="ex-stat-sub ${history.delta >= 0 ? 'up' : 'down'}">${deltaTxt} kg</span>` : ''}
        </div>
        <div class="ex-stat-cell">
          <div class="ex-stat-val">${totalVolTxt}<span class="ex-stat-unit">kg</span></div>
          <div class="ex-stat-lbl">${t('analytics.ex_total_vol')}</div>
        </div>
        <div class="ex-stat-cell">
          <div class="ex-stat-val">${history.sessionsCount}</div>
          <div class="ex-stat-lbl">${t('analytics.ex_sessions')} · ${history.totalSets} ${tri('сет', 'sets', 'σετ')}</div>
        </div>
      </div>

      <div class="ex-chart-card chart-card">
        <div class="ex-chart-title">${tri('Динамика веса', 'Weight Progression', 'Πρόοδος βάρους')}</div>
        ${chartHtml}
      </div>

      <div class="ex-history-section-title">${t('analytics.ex_sets_history')}</div>
      <div class="ex-sessions-list">
        ${sessionsLogHtml || `<div class="ex-no-history">${t('analytics.ex_no_history')}</div>`}
      </div>
    </div>`;

  document.body.appendChild(overlay);

  const close = () => dismissOverlay(overlay);

  overlay.querySelector('#ex-history-close')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  const chartCard = overlay.querySelector('.ex-chart-card');
  if (chartCard && ptsGeo.length >= 2) {
    wireScrub(chartCard, ptsGeo, { viewW: 320, viewH: 110, zones: gapZonesGeo });
  }

  haptic(10);
}

function _roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
function _set(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = String(html);
}

export const Analytics = { load, calPrev, calNext, calDayClick, openExerciseHistoryModal };
