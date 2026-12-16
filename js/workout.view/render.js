// @ts-check
/* ════════════════════════════════════════════════════════
   workout.view/render.js — Rendering layer
   renderSelect, renderActive, renderExerciseCard, renderSetRow,
   _renderCoreSection, _initDrag + shared helpers / DB queries
   ════════════════════════════════════════════════════════ */

import { Timer } from '../timer.js';
import { Toast } from '../shell.js';
import { esc } from '../shared/utils.js';
import {
  State,
  loadPlan,
  savePlan,
  buildSession,
  latestWorkoutForNames,
  loadWorkoutHistory,
  loadRecentWorkouts,
  coachPillWeight,
  persistSession,
  getWeekMode,
  loadCoreChecklist,
  getExerciseLibrary,
  weightStep,
  isPending,
  breakReason,
} from '../workout.store.js';
import { initDragNumbers } from '../ui/drag-number.js';
import { initDrumPickers } from '../ui/drum-picker.js';
import { flag } from '../flags.js';
import { hasAnalogs, swapKind } from '../shared/swap-groups.js';
import { swapSegments, swapText } from '../shared/swap-strip.js';
import { hintStripHtml } from './exercise-hint.js';
import { plannedWarmupFlags } from '../shared/working-sets.js';
import { fmtVol } from '../shared/format.js';
import { blockTicks, blockOrder } from '../shared/block-ticks.js';
import { blockLabel } from '../shared/chamber-pill.js';
import { on } from '../events.js';
import { pplColor, isPplType, PPL_TYPES } from '../shared/ppl-color.js';
import { t, isRu, getLang } from '../locale.store.js';
import { exerciseLabel } from '../shared/exercise-label.js';
import { muscleBadgeHtml, resolveMuscleGroup } from './picker-muscles.js';
import { displayName } from '../shared/hint-resolve.js';
import { sectionList, focusInSection } from '../shared/logger-sections.js';
import {
  sectionsEnabled,
  sectionLabel,
  resolveOpenSection,
  syncSections,
  openSection,
} from './sections.js';

function sessionTypeLabel(type) {
  if (type === 'push' || type === 'pull' || type === 'legs') {
    return t(`journal.filter_${type}`);
  }
  return t('journal.training');
}

/** PPL-цвет сессии — семантика типа тренировки, не декор. */
const PPL_VAR = { push: 'var(--c-push)', pull: 'var(--c-pull)', legs: 'var(--c-legs)' };

const W = () => window.Workout;
on('wo:noop', (el, e) => e.stopPropagation());
on('wo:toggleCore', (el) => W()._toggleCoreItem(el.dataset.day, +el.dataset.i));
on('wo:removeCore', (el, e) => {
  e.stopPropagation();
  W()._removeCoreItem(el.dataset.day, +el.dataset.i);
});
on('wo:addCore', (el) => W()._addCoreItem(el.dataset.day));
on('wo:toggleWeek', () => W()._toggleWeek());
on('wo:selectType', (el) => W().selectType(el.dataset.type));
on('wo:openPlanEditor', () => W().openPlanEditor());
on('wo:addLiveEx', () => W()._addLiveExercise());
on('wo:complete', () => W().completeSession());
on('wo:cancel', () => W().cancelSession());
on('wo:toggleCard', (el) => W().toggleCard(+el.dataset.ei));
on('wo:openSection', (el) => openSection(el.dataset.block || ''));
on('wo:exMenu', (el) => W().showExerciseMenu(+el.dataset.ei));
// FIELD-1: возврат пропущенного — тап по всей шапке погашенной карточки.
on('wo:unskip', (el) => W()._unskipExercise(+el.dataset.ei));
// Вес читаем в момент тапа, не из разметки: подход, отмеченный после рендера
// карточки, сдвигает активную строку (то же, чем страдает data-si у коуча).
on('wo:plates', (el) => {
  const sets = State.plan[+el.dataset.ei]?.sets ?? [];
  const set = sets.find((s) => !s.done) ?? sets[sets.length - 1];
  import('../plate-calc.js').then(({ PlateCalc }) => PlateCalc.open(set?.weight ?? 0));
});
on('wo:addSet', (el) => W().addSet(+el.dataset.ei));
on('wo:toggleBW', (el, e) => {
  e.stopPropagation();
  W()._toggleBW(+el.dataset.ei);
});
on('wo:toggleWarmup', (el) => W()._toggleWarmup(+el.dataset.ei, +el.dataset.si));
on('wo:toggleSet', (el) => W().toggleSet(+el.dataset.ei, +el.dataset.si));
on('wo:closeFocus', () => W()._closeFocus());
on('wo:focusStepW', (el) => W()._focusStepW(+el.dataset.amt));
on('wo:focusStepR', (el) => W()._focusStepR(+el.dataset.amt));
on('wo:focusComplete', () => W()._focusCompleteSet());

/* ── Render helpers ── */

export function svgArrow(dir) {
  const p = {
    minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    up: '<polyline points="18 15 12 9 6 15"/>',
    down: '<polyline points="6 9 12 15 18 9"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"
    width="14" height="14" style="pointer-events:none">${p[dir]}</svg>`;
}

export function typeIcon(type, color) {
  const icons = {
    push: `<svg viewBox="0 0 48 48" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
             <path d="M16 32 L32 32 L36 18 L12 18 Z" stroke-dasharray="3 3" opacity="0.3"/>
             <line x1="18" y1="36" x2="18" y2="12"/><polyline points="14 16 18 12 22 16"/><circle cx="18" cy="36" r="1.5" fill="${color}"/>
             <line x1="30" y1="36" x2="30" y2="12"/><polyline points="26 16 30 12 34 16"/><circle cx="30" cy="36" r="1.5" fill="${color}"/>
             <line x1="24" y1="38" x2="24" y2="18"/><circle cx="24" cy="38" r="1.5" fill="${color}"/>
           </svg>`,
    pull: `<svg viewBox="0 0 48 48" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
             <path d="M12 20 L36 20 L32 34 L16 34 Z" stroke-dasharray="3 3" opacity="0.3"/>
             <line x1="18" y1="12" x2="18" y2="36"/><polyline points="14 32 18 36 22 32"/><circle cx="18" cy="12" r="1.5" fill="${color}"/>
             <line x1="30" y1="12" x2="30" y2="36"/><polyline points="26 32 30 36 34 32"/><circle cx="30" cy="12" r="1.5" fill="${color}"/>
             <line x1="24" y1="10" x2="24" y2="30"/><circle cx="24" cy="10" r="1.5" fill="${color}"/>
           </svg>`,
    legs: `<svg viewBox="0 0 48 48" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
             <path d="M24 12 L34 36 L14 36 Z" stroke-dasharray="3 3" opacity="0.3"/>
             <line x1="16" y1="20" x2="32" y2="20"/>
             <line x1="24" y1="38" x2="24" y2="14"/>
             <polyline points="20 18 24 14 28 18"/>
             <circle cx="18" cy="36" r="1.5" fill="${color}"/>
             <circle cx="30" cy="36" r="1.5" fill="${color}"/>
           </svg>`,
  };

  if (!icons[type]) return '';
  return `<span class="type-icon kinetic-svg" style="color:${color}; filter: drop-shadow(0 0 5px ${color}) drop-shadow(0 0 15px ${color});" aria-hidden="true">${icons[type]}</span>`;
}

// Re-export the canonical formatter (was a self-recursive stub after a bad
// merge of the 2-6 format.js delegation — caused stack overflow on render).
export { fmtVol };

// BUG-2 resolved: state lives in State.coreChecked (workout.store.js)

/* ════════════════════════════════════════════════════════
   DB HELPERS
   ════════════════════════════════════════════════════════ */

export function _getLastSessionSummary(exerciseName, workouts) {
  try {
    const last = latestWorkoutForNames(workouts, [exerciseName]);
    const ex = last?.exercises?.find((e) => e.name === exerciseName);
    const sets = (ex?.sets || []).filter((s) => s.done && s.reps);
    if (!sets.length) return '';
    return sets.map((s) => `${s.weight}×${s.reps}`).join(', ');
  } catch {
    return '';
  }
}

export function _getExerciseHistory(exerciseName, workouts) {
  return workouts
    .filter((w) => (w.exercises || []).some((e) => e.name === exerciseName))
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
    .slice(-10)
    .map((w) => {
      const ex = w.exercises.find((e) => e.name === exerciseName);
      return {
        weight: ex?.sets?.[0]?.weight || 0,
        oneRM: null,
      };
    });
}

/* ════════════════════════════════════════════════════════
   CORE SECTION
   ════════════════════════════════════════════════════════ */

export function _renderCoreSection(day) {
  const items = loadCoreChecklist(day);
  const rows = items
    .map((name, i) => {
      const key = `${day}:${name}`;
      const checked = State.coreChecked[key] ? 'checked' : '';

      return `
      <div class="core-item ${checked}" id="core-item-${i}"
           data-action="wo:toggleCore" data-day="${day}" data-i="${i}">
        <div class="core-box">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
               stroke-width="2.5" stroke-linecap="round" width="13" height="13">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </div>
        <span class="core-name">${esc(name)}</span>
        <button class="core-remove" data-action="wo:removeCore" data-day="${day}" data-i="${i}"
                aria-label="${esc(t('train.remove'))}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
               stroke-width="1.5" stroke-linecap="round" width="14" height="14">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>`;
    })
    .join('');

  return `
    <div class="section-header" style="margin-top:var(--sp-2)">
      <span class="section-label">${esc(t('train.core'))}</span>
      <button class="btn-text" data-action="wo:addCore" data-day="${day}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="1.5" stroke-linecap="round" width="14" height="14">
          <line x1="12" y1="5" x2="12" y2="19"/>
          <line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
        ${esc(t('train.core_add'))}
      </button>
    </div>
    <div class="core-list">
      ${rows || `<div class="core-empty">${esc(t('train.core_empty'))}</div>`}
    </div>`;
}

/* ════════════════════════════════════════════════════════
   SELECT TYPE
   ════════════════════════════════════════════════════════ */
export async function renderSelect() {
  State.phase = 'select';
  const plan = loadPlan();
  const weekMode = getWeekMode();

  const trainEl = document.getElementById('s-train');
  if (!trainEl) return;
  trainEl.removeAttribute('data-day');
  trainEl.innerHTML = `
    <div class="screen-header">
      <div>
        <div class="screen-title">${esc(t('train.title'))}</div>
        <div class="screen-sub" id="train-date"></div>
      </div>
      <button class="week-pill week-${weekMode}" data-action="wo:toggleWeek"
              aria-label="${esc(t('train.week_toggle'))}" title="${esc(t('train.week_toggle'))}">
        <span class="week-pill-lbl">${esc(t('train.week'))}</span>
        <span class="week-pill-val">${weekMode}</span>
      </button>
    </div>

    <div class="section-header stagger-item" style="margin-top:var(--sp-2)">
      <span class="section-label">${esc(t('train.select_type'))}</span>
      <button class="btn-text" data-action="wo:openPlanEditor">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"
             width="14" height="14">
          <line x1="12" y1="5" x2="12" y2="19"/>
          <line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
        ${esc(t('train.edit_plan'))}
      </button>
    </div>

    <div class="type-grid stagger-item">
      ${PPL_TYPES.map((type) => {
        const color = pplColor(type);
        return `
        <button class="type-card" data-type="${type}" data-action="wo:selectType">
          <div class="type-card-icon" style="color: ${color}">
            ${typeIcon(type, color)}
          </div>
          <div class="type-card-text">
            <div class="type-card-name">${type.toUpperCase()}</div>
            <div class="type-card-meta">${esc(t(`train.meta_${type}`))}</div>
          </div>
        </button>`;
      }).join('')}
</div>

    <div class="section-header stagger-item" style="margin-top:var(--sp-3)">
      <span class="section-label">${esc(t('train.last_sessions'))}</span>
    </div>
    <div id="last-sessions-preview" class="stagger-item"></div>
  `;

  document.getElementById('train-date').textContent = new Date().toLocaleDateString(
    getLang(),
    {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }
  );

  loadRecentWorkouts(3).then((list) => {
    const el = document.getElementById('last-sessions-preview');
    if (!el) return;
    if (!list.length) {
      el.innerHTML = `<div class="empty-state" style="padding:var(--sp-3)">${esc(t('dash.recent_empty_title'))}</div>`;
      return;
    }
    el.innerHTML = list
      .map((w) => {
        const dot = isPplType(w.type) ? pplColor(w.type) : 'var(--c-text-3)';
        const date = new Date(w.timestamp).toLocaleDateString(getLang(), {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
        const dur = w.duration ? Timer.fmt(Math.round(w.duration / 1000)) : '--';
        return `<div class="session-item">
        <div class="session-dot" style="background:${dot}"></div>
        <div class="session-info">
          <div class="session-title">${esc(t('dash.day', { type: sessionTypeLabel(w.type) }))}</div>
          <div class="session-meta">${date} · ${dur}</div>
        </div>
        <div class="session-vol">${fmtVol(w.tonnage)} kg</div>
      </div>`;
      })
      .join('');
  });
}

/* ════════════════════════════════════════════════════════
   ACTIVE WORKOUT
   ════════════════════════════════════════════════════════ */
export async function renderActive() {
  const ru = isRu();
  // Пропущенное (FIELD-1) не в счёте сессии — ни в «N упр.», ни в рельсе.
  const counted = State.plan.filter((e) => !e.skipped);
  const exCount = counted.length;
  const totalSets = counted.reduce((s, e) => s + e.sets.length, 0);

  const trainEl = document.getElementById('s-train');
  if (!trainEl) return;
  trainEl.setAttribute('data-day', State.type);
  trainEl.innerHTML = `
    <div class="screen-header">
      <div>
        <div class="screen-title">${esc(
          State.type === 'push' || State.type === 'pull' || State.type === 'legs'
            ? t(`train.day_${State.type}`)
            : t('dash.day', { type: sessionTypeLabel(State.type) })
        )}</div>
      </div>
      <div class="header-chips">
        <!-- Focused header: Week toggle removed, live-timer moved to dynamic island -->
      </div>
    </div>

    <div class="live-hero">
      <div class="live-hero-top">
        <div class="live-hero-num">
          <span class="live-hero-val" id="live-tonnage">0</span>
          <span class="live-hero-unit">kg</span>
        </div>
        <span class="live-hero-chip"><span id="live-ex-done">0</span>/${exCount} ${esc(t('train.ex_abbr'))}</span>
      </div>
      <div class="live-rail" id="live-rail">${'<div class="live-rail-seg"></div>'.repeat(totalSets)}</div>
    </div>

    <div id="exercise-list"${sectionsEnabled() ? ' data-sections' : ''}>
      ${await (async () => {
        let currentBlock = '';
        const cards = [];
        // Один вызов на весь экран — раньше renderExerciseCard тянул это
        // сам, N упражнений = N чтений всей истории (PERF-HIST).
        const workouts = await loadWorkoutHistory();

        // Номер блока больше не пишется словом: римскую цифру заменил ряд
        // полосок (blockTicks) — позиция читается взглядом, без перевода
        // «IV — это который». Порядок и общее число берутся из самого плана,
        // а не из константы: пользователь может добавить упражнение на лету.
        const order = blockOrder(State.plan);
        const pplColor = PPL_VAR[State.type] || 'var(--c-chrome)';
        // Фокус: раскрыто только текущее упражнение (первое с недоделанным
        // подходом), остальные свёрнуты до шапки. Секции открываются по мере
        // прохождения: закрыл упражнение — раскрывается следующее.
        const focusEi = focusExerciseIndex();

        // LOG-SEC-1: секционный режим — карточки лежат в секциях, переходы
        // между ними живут в sections.js. OFF — прежний плоский список ниже.
        if (sectionsEnabled()) {
          return renderSections(workouts, pplColor);
        }

        for (let ei = 0; ei < State.plan.length; ei++) {
          const ex = State.plan[ei];

          // Название блока — из общей карты (shared/chamber-pill.js), а не
          // из локального словаря: раньше логгер звал `shape` VOLUME, а
          // отчёт после тренировки — SHAPE, и это выглядело как два разных
          // блока.
          const label = ex.block ? blockLabel(ex.block, ru) : '';

          if (label && label !== currentBlock) {
            currentBlock = label;
            const ticks = blockTicks({
              index: order.indexOf(ex.block),
              total: order.length,
              color: pplColor,
              label,
            });
            cards.push(`
              <div class="workout-block-header stagger-item">
                ${ticks}
                <span class="workout-block-name">${esc(label)}</span>
              </div>
            `);
          }

          cards.push(await renderExerciseCard(ex, ei, workouts, ei === focusEi));
        }
        return cards.join('');
      })()}
    </div>

    <button class="btn-add-live-ex" data-action="wo:addLiveEx">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="16" height="16">
        <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
      </svg>
      ${esc(t('train.add_exercise'))}
    </button>

    <div class="core-section" id="core-section">${_renderCoreSection(State.type)}</div>

    <div style="display:flex;flex-direction:column;gap:var(--sp-1);margin-top:var(--sp-2)">
      <button class="btn btn-primary" data-action="wo:complete">${esc(t('train.complete_session'))}</button>
      <button class="btn btn-ghost" data-action="wo:cancel">${esc(t('train.cancel'))}</button>
    </div>
    <div style="height:var(--sp-4)"></div>
  `;

  syncSections();

  requestAnimationFrame(() => {
    _initDrag();
    initDragNumbers();
    initDrumPickers();
    if (window.Workout?._initFocusLongPress) window.Workout._initFocusLongPress();
    // Reflect current progress on (re)render — e.g. resuming a session with
    // sets already done — not only after a set toggle. Dynamic import avoids a
    // static render<->handlers import cycle.
    import('./handlers.js').then((m) => m._updateLiveStats?.()).catch(() => {});
  });
}

/**
 * LOG-SEC-1: HTML секционного режима. Каждая секция — заголовок-кнопка (в
 * открытом состоянии это обычный заголовок блока, в свёрнутом — строка с итогом)
 * и тело с карточками. Видимость и итоги расставляет syncSections() по
 * `data-sec-state`; здесь только структура и раскрытое упражнение в открытой.
 *
 * @param {import('../db.js').WorkoutRecord[]} workouts
 * @param {string} color — PPL-цвет полосок
 * @returns {Promise<string>}
 */
async function renderSections(workouts, color) {
  const secs = sectionList(State.plan);
  const openId = resolveOpenSection(secs);
  const openSec = secs.find((s) => s.id === openId);
  const focusEi = openSec ? focusInSection(openSec, State.plan) : -1;
  const out = [];
  for (let i = 0; i < secs.length; i++) {
    const sec = secs[i];
    const label = sectionLabel(sec.id);
    const ticks = blockTicks({ index: i, total: secs.length, color, label });
    const cards = await Promise.all(
      sec.eis.map((ei) => renderExerciseCard(State.plan[ei], ei, workouts, ei === focusEi))
    );
    out.push(`
      <section class="log-sec" data-block="${esc(sec.id)}" data-sec-state="hidden">
        <button type="button" class="workout-block-header log-sec-head" data-action="wo:openSection" data-block="${esc(sec.id)}">
          ${ticks}
          <span class="workout-block-name">${esc(label)}</span>
          <span class="log-sec-check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg></span>
          <span class="log-sec-sum"></span>
        </button>
        <div class="log-sec-body">${cards.join('')}</div>
      </section>`);
  }
  out.push('<button type="button" class="log-sec-next" data-action="wo:openSection" hidden></button>');
  return out.join('');
}

async function getMuscleBadge(exerciseName) {
  const lib = await getExerciseLibrary().catch(() => []);
  // MUSCLE-BADGE: неизвестная мышца — бейджа нет (было «UNKNOWN»).
  return muscleBadgeHtml(resolveMuscleGroup(exerciseName, lib), { ds: flag('muscle-badge-ds') });
}

/** EX-RU-1 — RU display name for the active-workout exercise card. `ex.name`
 * (plan/history/1RM key) is untouched; this is presentation only.
 * HINT-2 (флаг exercise-eq-name): + «(снаряд[, способ])». Снаряд — из подсказки
 * (`lib`/`eq` HINTS, кураторский мост #794), иначе из библиотеки по имени. */
async function getDisplayName(exerciseName) {
  const eqName = flag('exercise-eq-name');
  if (!isRu() && !eqName) return exerciseName;
  const lib = await getExerciseLibrary().catch(() => []);
  if (!eqName) return exerciseLabel(exerciseName, { library: lib, lang: 'ru' });
  const { HINTS } = await import('../shared/exercise-hints.js');
  return displayName(exerciseName, { hints: HINTS, library: lib, lang: getLang(), eqName });
}

/**
 * Индекс упражнения в фокусе — первое, где остался недоделанный подход.
 * -1, если сделано всё (раскрывать нечего).
 * @param {number} [after] — искать строго после этого индекса (автопереход)
 */
export function focusExerciseIndex(after = -1) {
  return State.plan.findIndex((ex, i) => i > after && isPending(ex));
}

/**
 * @param {import('../db.js').WorkoutRecord[]} workouts — full history, fetched once by renderActive()
 * @param {boolean} [open] — раскрыты ли подходы; по умолчанию открыто, пока есть недоделанные
 */
export async function renderExerciseCard(ex, ei, workouts, open = !ex.sets.every((s) => s.done)) {
  // FIELD-1: пропущенная карточка погашена и свёрнута; вся шапка — одна цель
  // «вернуть» (wo:unskip), меню и блины на ней не рисуются, чтобы тап по
  // погашенной карточке не открыл ничего, кроме возврата.
  const skipped = !!ex.skipped;
  if (skipped) open = false;
  const doneSets = ex.sets.filter((s) => s.done).length;
  const setRows = await Promise.all(ex.sets.map((set, si) => renderSetRow(ex, ei, set, si)));
  // FIELD-2: после перерыва пилюля «прошлый +2.5%» спорила бы со сниженным
  // барабаном — вместо неё причина веса словами.
  const brk = ex.returnBreak ? breakReason(ex.returnBreak) : null;
  const coach = brk ? null : coachPillWeight(ex, workouts);
  const muscleBadge = await getMuscleBadge(ex.name);
  // MUSCLE-BADGE: под флагом пилюля второй строкой — в колонке имени (~177px) она не влезала.
  const badgeDs = flag('muscle-badge-ds');
  const displayName = await getDisplayName(ex.name);
  const hintStrip = await hintStripHtml(ex, ei, workouts);

  // Блин в разрезе: диск с отверстием. Со своим весом блинов нет — кнопки нет.
  const iconPlate = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/></svg>`;
  // SWAP-1b: на карточке-замене блины только у штанги (флаг OFF — прежнее условие).
  const noPlates = ex.isBW || (flag('swap-quick') && ex.swapTrace && swapKind(ex.name) !== 'barbell');
  const plateBtn = noPlates
    ? ''
    : `<button class="ex-action-btn" title="${esc(t('plate.title'))}" aria-label="${esc(t('plate.title'))}" data-action="wo:plates" data-ei="${ei}">${iconPlate}</button>`;

  return `
    <div class="exercise-card ${ex.noDb ? 'ex-no-db' : ''}${skipped ? ' ex-skipped' : ''}" id="ex-card-${ei}" data-ei="${ei}">
      <div class="exercise-header" data-action="${skipped ? 'wo:unskip' : 'wo:toggleCard'}" data-ei="${ei}"${skipped ? ` role="button" aria-label="${esc(t('train.skipped_undo'))}"` : ''}>
        <div class="drag-handle" data-action="wo:noop" role="img" aria-label="${esc(t('train.reorder'))}"><svg viewBox="0 0 16 16" fill="currentColor" width="12" height="12" aria-hidden="true"><circle cx="5" cy="4" r="1.5"/><circle cx="11" cy="4" r="1.5"/><circle cx="5" cy="8" r="1.5"/><circle cx="11" cy="8" r="1.5"/><circle cx="5" cy="12" r="1.5"/><circle cx="11" cy="12" r="1.5"/></svg></div>
        <div class="exercise-icon"><span class="ex-num">${ei + 1}</span></div>
        <div class="exercise-info">
          <div class="exercise-name">
            ${esc(displayName)}${badgeDs ? '' : muscleBadge}
            ${coach != null ? `<span class="coach-pill">${coach}<span class="coach-pill-unit">kg</span></span>` : ''}
          </div>
          ${badgeDs && muscleBadge ? `<div class="ex-muscle-row">${muscleBadge}</div>` : ''}
          ${brk ? `<div class="ex-break-reason" data-break="${esc(ex.returnBreak.mode)}">${esc(t(brk.key, brk.params))}</div>` : ''}
        </div>
        ${skipped ? `
        <div class="ex-skip-tag">
          <span class="ex-skip-state">${esc(t('train.skipped'))}</span>
          <span class="ex-skip-undo">${esc(t('train.skipped_undo'))}</span>
        </div>` : `
        <div class="ex-header-actions" data-action="wo:noop">
          ${plateBtn}
          <button class="ex-action-btn" title="${esc(t('train.more_options'))}" aria-label="${esc(t('train.more_options'))}" data-action="wo:exMenu" data-ei="${ei}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="16" height="16" aria-hidden="true">
              <circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="6" r="1.2"/><circle cx="12" cy="18" r="1.2"/>
            </svg>
          </button>
        </div>

        <div class="exercise-chevron" id="ex-chevron-${ei}"${open ? ' style="transform:rotate(180deg)"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="16" height="16"><polyline points="6 9 12 15 18 9"/></svg></div>`}
      </div>
      <div class="sets-wrap" id="sets-wrap-${ei}" style="display:${open ? 'block' : 'none'}">
        ${swapStripHtml(ex, ei)}
        ${hintStrip}
        <div class="set-header-row">
          <span style="width:20px"></span>
          <button class="set-col-label set-col-btn ${ex.isBW ? 'is-bw' : ''}"
                  data-action="wo:toggleBW" data-ei="${ei}"
                  aria-pressed="${ex.isBW ? 'true' : 'false'}"
                  aria-label="${esc(t('train.bodyweight'))}"
                  title="${esc(t('train.bodyweight'))}">${
                    ex.isBW ? esc(t('train.weight_bw')) : esc(t('train.weight_kg'))
                  }</button>
          <span class="set-col-label">${esc(t('train.reps'))}</span>
          <span class="set-col-label exercise-meta ${doneSets === ex.sets.length ? 'done' : ''}" id="ex-meta-${ei}">${doneSets}/${ex.sets.length}</span>
        </div>
        ${setRows.join('')}
        <button class="add-set-btn" data-action="wo:addSet" data-ei="${ei}">${svgArrow('plus')} ${esc(t('train.add_set'))}</button>
      </div>
    </div>`;
}

/**
 * Номер подхода. При флаге 'working-sets' — кнопка: тап переключает метку
 * «подводящий», подводящий показывает «W» вместо номера (WSET-1).
 * @param {any} ex
 * @param {number} ei
 * @param {number} si
 * @returns {string}
 */
export function setNumCell(ex, ei, si) {
  if (!flag('working-sets')) return `<span class="set-num">${si + 1}</span>`;
  const warm = plannedWarmupFlags(ex.sets)[si];
  return `<button class="set-num set-num-btn ${warm ? 'is-warmup' : ''}" id="set-num-${ei}-${si}"
        data-action="wo:toggleWarmup" data-ei="${ei}" data-si="${si}"
        aria-pressed="${warm ? 'true' : 'false'}"
        aria-label="${esc(t('train.warmup_set', { n: si + 1 }))}">${warm ? 'W' : si + 1}</button>`;
}

/**
 * SWAP-1b (флаг swap-quick): полоса замены на аналог под шапкой карточки и след
 * прошлой замены («Было …» + «Вернуть»). Пусто при OFF, у пропущенной карточки и у
 * упражнения без аналогов, которое ещё не меняли. Логика замены — workout.store.js.
 * @param {any} ex
 * @param {number} ei
 * @returns {string}
 */
function swapStripHtml(ex, ei) {
  if (!flag('swap-quick') || ex.skipped) return '';
  const segs = hasAnalogs(ex.name) ? swapSegments(ex.name) : [];
  const tr = ex.swapTrace;
  if (!segs.length && !tr) return '';
  const seg = (s) => {
    const kind = s.kind === 'other' ? '' : `<small>${esc(swapText(s.kind === 'bodyweight' ? 'bw' : s.kind))}</small>`;
    return s.on
      ? `<button type="button" class="swap-seg on" aria-pressed="true">${kind}${esc(s.label)}</button>`
      : `<button type="button" class="swap-seg" aria-pressed="false" data-action="wo:swap" data-ei="${ei}" data-name="${esc(s.name)}" aria-label="${esc(swapText('to', { name: s.name }))}">${kind}${esc(s.label)}</button>`;
  };
  const strip = segs.length
    ? `<div class="swap-strip" role="group" aria-label="${esc(swapText('strip'))}">${segs.map(seg).join('')}</div>`
    : '';
  let note = '';
  if (tr) {
    const head = tr.was != null ? swapText('was', { name: tr.from.name, w: tr.was }) : swapText('was_nowt', { name: tr.from.name });
    const first = ex.sets.find((s) => !s.done);
    const noWeight = !ex.isBW && first && !(first.weight > 0);
    const undo = ex.sets.some((s) => s.done)
      ? ''
      : `<button type="button" class="swap-undo" data-action="wo:swapUndo" data-ei="${ei}">${esc(t('train.undo'))}</button>`;
    note = `<div class="swap-trace"><span>${esc(head)}${noWeight ? `<br>${esc(swapText('enter_weight'))}` : ''}</span>${undo}</div>`;
  }
  return strip + note;
}

export async function renderSetRow(ex, ei, set, si) {
  const firstUndoneIdx = ex.sets.findIndex((s) => !s.done);
  const isActive = !set.done && si === firstUndoneIdx;
  const isBW = ex.isBW || false;
  // Шаг сетки — единый источник (weightStep): по нему же считают автобамп,
  // Турбо и фокус-режим, иначе вес уезжает между узлами барабана.
  const step = weightStep(ex);
  // Reps drum cap (field request 2026-07-08): strength work never needs the
  // full 50-item wheel — 20 covers it and shortens the scroll. Core/abs work
  // is the exception (high-rep sets, Plank logs seconds) — 90 there.
  const repsMax = ex.noDb || ex.block === 'core' || ex.block === 'align' ? 90 : 20;

  // Formatting weight: if BW, show as +Weight or BW
  const displayWeight = isBW ? (set.weight > 0 ? `+${set.weight}` : 'BW') : set.weight;
  // SWAP-1b: янтарная рамка веса, который замена сменила (след на карточке, подход не выполнен).
  const swapped = flag('swap-quick') && !set.done && ex.swapTrace?.weights?.[si] != null;

  return `
    <div class="set-row ${set.done ? 'set-done' : ''} ${isActive ? 'set-active' : ''}" id="set-row-${ei}-${si}">
      ${setNumCell(ex, ei, si)}
      <div class="drum-wrap${swapped ? ' swap-changed' : ''}" id="sw-${ei}-${si}"
           data-type="w" data-ei="${ei}" data-si="${si}"
           data-value="${set.weight}"
           data-step="${step}"
           role="group"
           aria-label="${esc(t('train.weight_set', { n: si + 1 }))}"><div class="drum-sel"></div><div class="drum-track"></div><span class="sw-val stepper-val hidden">${displayWeight}</span></div>
      <div class="drum-wrap" id="sr-${ei}-${si}"
           data-type="r" data-ei="${ei}" data-si="${si}"
           data-value="${set.reps}"
           data-max="${repsMax}"
           role="group"
           aria-label="${esc(t('train.reps_set', { n: si + 1 }))}"><div class="drum-sel"></div><div class="drum-track"></div><span class="sr-val stepper-val hidden">${set.reps}</span></div>
      <div class="set-done-summary">${displayWeight}&times;${set.reps}</div>
      <button class="set-check ${set.done ? 'done' : ''}" id="chk-${ei}-${si}" data-action="wo:toggleSet" data-ei="${ei}" data-si="${si}" aria-pressed="${set.done ? 'true' : 'false'}" aria-label="${esc(t(set.done ? 'train.unmark_set' : 'train.mark_set', { n: si + 1 }))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" width="16" height="16" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></button>
    </div>`;
}

/**
 * Render the fullscreen Focus Mode overlay.
 * @param {number} ei
 * @returns {Promise<string>}
 */
export async function renderFocusMode(ei) {
  const ex = State.plan[ei];
  if (!ex) return '';
  const firstUndone = ex.sets.findIndex((s) => !s.done);
  const si = firstUndone === -1 ? ex.sets.length - 1 : firstUndone;
  const set = ex.sets[si];
  const totalEx = State.plan.length;
  const totalSets = ex.sets.length;

  return `
    <div class="focus-overlay animate-in" id="focus-overlay" data-ei="${ei}">
      <div class="focus-header">
        <div class="focus-meta">${esc(t('focus.ex_of', { n: ei + 1, total: totalEx }))}</div>
        <button class="focus-close" data-action="wo:closeFocus" aria-label="${esc(t('focus.close'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" width="20" height="20"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      </div>
      <div class="focus-glass-card">
        <div class="focus-ex-name">${esc(ex.name)}</div>
        <div class="focus-set-info">${esc(t('focus.set_of', { n: si + 1, total: totalSets }))}</div>
        <div class="focus-hero-row">
          <div class="focus-hero-item" data-action="wo:focusStepW" data-amt="-2.5"><div class="focus-hero-val">${set.weight}<small>kg</small></div><div class="focus-hero-lbl">${esc(t('focus.weight'))}</div></div>
          <div class="focus-hero-divider"></div>
          <div class="focus-hero-item" data-action="wo:focusStepR" data-amt="-1"><div class="focus-hero-val">${set.reps}</div><div class="focus-hero-lbl">${esc(t('focus.reps'))}</div></div>
        </div>
        <button class="focus-cta ${set.done ? 'done' : ''}" data-action="wo:focusComplete">${esc(set.done ? t('focus.done') : t('focus.complete'))}</button>
      </div>
      <div class="focus-footer">
        <div class="focus-progress-dots">${ex.sets.map((s, i) => `<div class="focus-dot ${s.done ? 'done' : ''} ${i === si ? 'active' : ''}"></div>`).join('')}</div>
        <div class="focus-hint">${esc(t('focus.hint'))}</div>
      </div>
    </div>`;
}

function _initDrag() {
  const list = document.getElementById('exercise-list');
  if (!list) return;
  list.querySelectorAll('.exercise-card').forEach((card) => {
    const handle = card.querySelector('.drag-handle');
    if (!handle) return;
    let dragging = false,
      startY = 0,
      srcIdx = parseInt(card.dataset.ei);
    let raf = 0,
      lastClientY = 0;
    /** @type {{el:HTMLElement, top:number, bottom:number}[]} */
    let cachedRects = [];

    // BUG-3 fix: pointermove fires at 60-120Hz. Reading getBoundingClientRect on
    // every event for every card in the list forced a synchronous layout per read
    // (write-read-write thrash). Now: rects are cached ONCE on pointerdown, and
    // all DOM mutations during a move are coalesced into one rAF — zero layout
    // reads on the hot path. Assumes the list doesn't scroll mid-drag, which is
    // safe because pointer-capture takes over the gesture.
    function paint() {
      raf = 0;
      card.style.transform = `translateY(${lastClientY - startY}px)`;
      for (const r of cachedRects) {
        r.el.classList.toggle('ex-drag-over', lastClientY >= r.top && lastClientY <= r.bottom);
      }
    }

    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      startY = e.clientY;
      lastClientY = e.clientY;
      handle.setPointerCapture(e.pointerId);
      card.classList.add('ex-dragging');
      // Cache rects after the dragging class is applied (its style changes are
      // visual only — transform/shadow — so other cards' positions are stable).
      cachedRects = [];
      list.querySelectorAll('.exercise-card').forEach((other) => {
        if (other === card) return;
        const rect = other.getBoundingClientRect();
        cachedRects.push({
          el: /** @type {HTMLElement} */ (other),
          top: rect.top,
          bottom: rect.bottom,
        });
      });
    });

    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      lastClientY = e.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    });

    handle.addEventListener('pointerup', async () => {
      if (!dragging) return;
      dragging = false;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      card.style.transform = '';
      card.classList.remove('ex-dragging');
      let dropIdx = srcIdx;
      for (const r of cachedRects) {
        if (r.el.classList.contains('ex-drag-over')) {
          dropIdx = parseInt(r.el.dataset.ei);
          r.el.classList.remove('ex-drag-over');
        }
      }
      cachedRects = [];
      if (dropIdx !== srcIdx) {
        const moved = State.plan.splice(srcIdx, 1)[0];
        State.plan.splice(dropIdx, 0, moved);
        persistSession();
        await renderActive();
      }
    });
  });
}
