// @ts-check
/* ════════════════════════════════════════════════════════
   passport-v2.js — Обновлённый Паспорт атлета (флаг `passport-v2`)
   ────────────────────────────────────────────────────────
   4 непересекающихся слоя без дублирования renderBento:
     1) Карточка Паспорта (шапка + период Всё↔год + 2×2 KPI + коронное движение)
        или «Чистый бланк паспорта» при 0 тренировок.
     2) Лента Кубков и Серии (4-линейный SVG-стебель + 3 inline-SVG мини-кубка).
     3) Полоса метрик тела (Вес · Рост · BMI).
     4) Радар силы (подключается в profile.view.js без изменений).

   Motion Law #6 + AUD-1: смена периода обновляет живые DOM-узлы на месте
   через applyBiRoll / textContent / DOMParser — 0 новых innerHTML.
   ════════════════════════════════════════════════════════ */

import { tri } from '../locale.store.js';
import { computeAge } from '../profile.store.js';
import { fmtNum } from '../shared/format.js';
import { athleteProScore, exrxTier, tierFromScore } from '../strength-engine.js';
import { esc, haptic } from '../shared/utils.js';
import { on } from '../events.js';
import { flag } from '../flags.js';
import { buildLadders, splitHeroes } from '../shared/badge-ladders.js';
import { renderTrophySvg } from '../shared/trophy-svg.js';
import { applyBiRoll } from '../shared/digit-roll.js';
import { initSegPill, syncSegPill } from '../ui/seg-pill.js';
import {
  availableYears,
  filterWorkoutsByScope,
  computePassportMetrics,
  computeWeeklyBamboo,
  ladderToTrophy,
  validWorkouts,
} from './passport-v2.calc.js';

const TIER_RU = {
  Untrained: 'Новичок',
  Novice: 'Начинающий',
  Intermediate: 'Средний',
  Advanced: 'Продвинутый',
  Elite: 'Элита',
};

const TIER_EL = {
  Untrained: 'Νέος',
  Novice: 'Αρχάριος',
  Intermediate: 'Μέτριος',
  Advanced: 'Προχωρημένος',
  Elite: 'Ελίτ',
};

/** @type {Record<string, [string, string, string]>} */
const LADDER_LABELS = {
  sessionTonnes: ['Сессия', 'Session', 'Συνεδρία'],
  totalTonnes: ['Тоннаж', 'Volume', 'Όγκος'],
  workouts: ['Тренировки', 'Workouts', 'Προπονήσεις'],
  weekStreak: ['Серия', 'Streak', 'Σερί'],
  prs: ['Рекорды', 'PRs', 'Ρεκόρ'],
  bench: ['Жим', 'Bench', 'Πάγκος'],
  dayStreak: ['Дни', 'Days', 'Ημέρες'],
};

/**
 * Текущий снимок состояния активного Паспорта v2 для живой смены периода без
 * повторного чтения IndexedDB и без пересборки DOM-карточки.
 * @type {{
 *   workouts: any[],
 *   ladderCtx: { benchOneRM?: number, sex?: 'm'|'f', bodyweight?: number, age?: number },
 *   lang: string,
 *   scope: 'all' | number,
 *   metrics: import('./passport-v2.calc.js').PassportMetrics | null,
 * }}
 */
let _state = {
  workouts: [],
  ladderCtx: {},
  lang: 'en',
  scope: 'all',
  metrics: null,
};

on('pp2:startFirst', () => {
  haptic(10);
  window.Nav?.go('s-train', { force: true });
});

on('pp2:openJournal', () => {
  haptic(8);
  window.Nav?.go('s-journal');
});

on('pp2:openStats', () => {
  haptic(8);
  window.Nav?.go('s-stats');
});

on('pp2:openVault', () => {
  haptic(8);
  window._arActiveTab = 'profile';
  window.AthleteRoom?.open();
});

on('pp2:openCrown', (el) => {
  const name = el?.dataset?.exercise;
  if (!name) return;
  haptic(8);
  import('../analytics.view.js')
    .then((m) => m.openExerciseHistoryModal?.(name))
    .catch(() => {});
});

on('pp2:setScope', (el) => {
  const rawScope = el?.dataset?.scope;
  if (!rawScope) return;
  const nextScope = rawScope === 'all' ? 'all' : Number(rawScope);
  if (nextScope === _state.scope) return;
  haptic(8);
  _applyScopeChange(el, nextScope);
});

/** @param {string} id @param {string} lang */
function _ladderName(id, lang) {
  const entry = LADDER_LABELS[id];
  if (!entry) return id;
  return lang === 'ru' ? entry[0] : lang === 'el' ? entry[2] : entry[1];
}

/** @param {number} pace @param {string} lang */
function _paceText(pace, lang) {
  const v = Number.isInteger(pace) ? String(pace) : pace.toFixed(1);
  if (lang === 'ru') return `${v} трен./нед`;
  if (lang === 'el') return `${v} προπ./εβδ.`;
  return `${v} /wk`;
}

/**
 * 4-сегментный минималистичный SVG-стебель недельной серии (1 колено = неделя).
 * @param {{ weeks: number, paused: boolean, filled: number }} bamboo
 * @returns {string}
 */
export function renderBambooStemSvg(bamboo) {
  const ys = [21, 15, 9, 3];
  const segs = ys
    .map((y, idx) => {
      const isFilled = idx < bamboo.filled;
      const isTopPaused = bamboo.paused && isFilled && idx === bamboo.filled - 1;
      const cls = isTopPaused
        ? 'pp2-bam-seg is-paused'
        : isFilled
          ? 'pp2-bam-seg is-on'
          : 'pp2-bam-seg';
      return `<rect class="${cls}" x="5" y="${y}" width="4" height="4.5" rx="1.5"/>`;
    })
    .join('');
  return `<svg class="pp2-bam-svg" viewBox="0 0 14 28" width="14" height="28" fill="none" aria-hidden="true">${segs}</svg>`;
}

/**
 * Безопасно заменяет содержимое слота SVG-узлом без `innerHTML` (AUD-1).
 * @param {Element | null} slot
 * @param {string} svgMarkup
 */
function _mountSvgNode(slot, svgMarkup) {
  if (!slot || typeof DOMParser === 'undefined') return;
  const doc = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg && svg.nodeName.toLowerCase() === 'svg') {
    slot.replaceChildren(document.importNode(svg, true));
  }
}

/**
 * @param {HTMLElement} triggerBtn
 * @param {'all' | number} nextScope
 */
function _applyScopeChange(triggerBtn, nextScope) {
  const root = triggerBtn.closest('.pp2-root');
  if (!root || !_state.metrics) return;

  const segHost = /** @type {HTMLElement | null} */ (root.querySelector('.pp2-scope-seg'));
  if (segHost) {
    segHost.querySelectorAll('.pp2-scope-btn').forEach((btn) => {
      const b = /** @type {HTMLElement} */ (btn);
      const isOn = b.dataset.scope === String(nextScope);
      b.classList.toggle('active', isOn);
      b.setAttribute('aria-selected', isOn ? 'true' : 'false');
    });
    syncSegPill(segHost);
  }

  const prev = _state.metrics;
  const next = computePassportMetrics(_state.workouts, nextScope);

  applyBiRoll(root.querySelector('#pp2-kpi-workouts'), prev.workoutsText, next.workoutsText, 0);
  applyBiRoll(root.querySelector('#pp2-kpi-tonnage'), prev.tonnageText, next.tonnageText, 1);
  applyBiRoll(root.querySelector('#pp2-kpi-hours'), prev.hoursText, next.hoursText, 2);
  applyBiRoll(root.querySelector('#pp2-kpi-prs'), prev.prsText, next.prsText, 3);

  const paceEl = /** @type {HTMLElement | null} */ (root.querySelector('#pp2-pace'));
  if (paceEl) {
    if (nextScope !== 'all' && next.pacePerWeek) {
      paceEl.textContent = _paceText(next.pacePerWeek, _state.lang);
      paceEl.hidden = false;
    } else {
      paceEl.textContent = '';
      paceEl.hidden = true;
    }
  }

  const crownRow = /** @type {HTMLElement | null} */ (root.querySelector('#pp2-crown'));
  if (crownRow) {
    if (next.crownExercise) {
      crownRow.hidden = false;
      crownRow.dataset.exercise = next.crownExercise.name;
      const nameEl = crownRow.querySelector('#pp2-crown-name');
      const valEl = crownRow.querySelector('#pp2-crown-val');
      if (nameEl) nameEl.textContent = next.crownExercise.name;
      if (valEl) valEl.textContent = `${fmtNum(next.crownExercise.weight)} × ${next.crownExercise.reps}`;
    } else {
      crownRow.hidden = true;
      delete crownRow.dataset.exercise;
    }
  }

  const scoped = filterWorkoutsByScope(_state.workouts, nextScope);
  const { heroes } = splitHeroes(buildLadders(scoped, _state.ladderCtx));
  const trophySlots = root.querySelectorAll('.pp2-trophy-btn');
  trophySlots.forEach((slotEl, idx) => {
    const ladder = heroes[idx];
    if (!ladder) return;
    const tState = ladderToTrophy(ladder);
    const svgHost = slotEl.querySelector('.pp2-trophy-ico');
    _mountSvgNode(
      svgHost,
      renderTrophySvg({ ...tState, variant: 'mini', size: 40, className: 'pp2-trophy-svg' }),
    );
    const lbl = slotEl.querySelector('.pp2-trophy-lbl');
    if (lbl) lbl.textContent = _ladderName(ladder.id, _state.lang);
    slotEl.setAttribute('data-tier', String(tState.tier));
    slotEl.setAttribute('data-locked', tState.locked ? '1' : '0');
  });

  _state.scope = nextScope;
  _state.metrics = next;
}

/**
 * Рендер HTML-разметки Паспорта v2 (слои 1–3; слой 4 — радар — добавляет profile.view.js).
 * @param {import('../profile.store.js').ProfileData} profile
 * @param {{ weight: number, height: number, bmi: number } | null} metrics
 * @param {{ bench?: number, squat?: number, deadlift?: number, ohp?: number }} oneRMs
 * @param {any[]} workouts
 * @param {string} lang
 * @returns {string}
 */
export function renderPassportV2(profile, metrics, oneRMs, workouts, lang) {
  const valid = validWorkouts(workouts);
  const age = computeAge(profile.dob);
  const hasWeight = Boolean(metrics?.weight && metrics.weight > 0);
  const bw = hasWeight ? Number(metrics?.weight) : 80;

  const total = (oneRMs.squat || 0) + (oneRMs.bench || 0) + (oneRMs.deadlift || 0);
  const score = total
    ? athleteProScore({
        total,
        bodyweight: bw,
        sex: profile.sex,
        age,
        experience: profile.experienceYears,
        height: metrics?.height,
      })
    : 0;
  const tier = tierFromScore(score);
  const tierLabel = lang === 'ru' ? TIER_RU[tier] : lang === 'el' ? TIER_EL[tier] : tier;

  let bestPercentile = 0;
  if (hasWeight) {
    ['bench', 'squat', 'deadlift', 'ohp'].forEach((lift) => {
      const rm = oneRMs[/** @type {'bench'|'squat'|'deadlift'|'ohp'} */ (lift)];
      if (rm) {
        const res = exrxTier({ lift, sex: profile.sex, bodyweight: bw, oneRM: rm, age: age || 30 });
        if (res && res.percentile > bestPercentile) bestPercentile = res.percentile;
      }
    });
  }

  const initials =
    (profile.name || '')
      .split(' ')
      .map((w) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'A';

  const expStr = profile.experienceYears
    ? tri(`${profile.experienceYears} г.`, `${profile.experienceYears}y`, `${profile.experienceYears} έτ.`)
    : '';

  const ring = flag('avatar-ring');
  const editBtn = ring
    ? `<button type="button" class="pp-avatar-edit" data-action="pp:editAvatar"
         aria-label="${tri('Изменить аватар', 'Edit avatar', 'Επεξεργασία avatar')}">
         <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="13" height="13" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4z"/></svg>
       </button>`
    : '';

  const ladderCtx = {
    benchOneRM: oneRMs.bench,
    sex: profile.sex,
    bodyweight: hasWeight ? bw : undefined,
    age: age || undefined,
  };

  const kpiMetrics = computePassportMetrics(valid, 'all');
  const scopes = availableYears(valid);
  const bamboo = computeWeeklyBamboo(valid);
  const { heroes } = splitHeroes(buildLadders(valid, ladderCtx));

  _state = {
    workouts: valid,
    ladderCtx,
    lang,
    scope: 'all',
    metrics: kpiMetrics,
  };

  const headHtml = `
  <div class="pp2-head${ring ? ' ava-on' : ''}">
    <div class="pp-avatar-wrap">
      <div class="pp-avatar-v2 pp2-avatar${ring ? ' ava-ring' : ''}" id="pp-avatar-main" data-action="pp:openRoom"${ring ? ' data-ring="brand"' : ''}>
        <span class="pp-avatar-initials">${esc(initials)}</span>
      </div>
      <div class="pp-avatar-ring" id="pp-avatar-ring-main"></div>
      ${editBtn}
    </div>
    <div class="pp2-id">
      <div class="pp2-name">${esc(profile.name || tri('Атлет', 'Athlete', 'Αθλητής'))}</div>
      <div class="pp2-badges">
        <button type="button" class="pp-tier-pill-v2 pp2-pill-btn" data-tier="${esc(tier)}" data-action="pp:openScore">
          ${esc(tierLabel)}${score ? ` · <span class="pp-tier-score">${score}</span>` : ''}${expStr ? ` · <span class="pp2-exp">${esc(expStr)}</span>` : ''}
        </button>
        ${
          hasWeight && bestPercentile > 0
            ? `<button type="button" class="pp-percentile-pill pp2-pill-btn" data-action="pp:openScore">${tri('Топ', 'Top', 'Top')} ${100 - bestPercentile}%</button>`
            : !hasWeight && valid.length > 0
              ? `<button type="button" class="pp2-hint-chip" data-action="pp:openMetrics">${tri('Укажи вес → ExRx', 'Add weight → ExRx', 'Βάλε βάρος → ExRx')}</button>`
              : ''
        }
      </div>
    </div>
  </div>`;

  const metricsStripHtml = `
<div class="pp-metrics-strip pp2-metrics" data-action="pp:openMetrics" role="button" tabindex="0">
  <div class="pp-m-item">
    <div class="pp-m-val">${metrics?.weight || '—'}<span class="pp-m-u">kg</span></div>
    <div class="pp-m-lbl">${tri('Вес', 'Weight', 'Βάρος')}</div>
  </div>
  <div class="pp-m-div"></div>
  <div class="pp-m-item">
    <div class="pp-m-val">${metrics?.height || '—'}<span class="pp-m-u">cm</span></div>
    <div class="pp-m-lbl">${tri('Рост', 'Height', 'Ύψος')}</div>
  </div>
  <div class="pp-m-div"></div>
  <div class="pp-m-item">
    <div class="pp-m-val pp2-bmi${(metrics?.bmi || 0) >= 25 ? ' is-warn' : ''}">
      ${metrics?.bmi ? fmtNum(metrics.bmi) : '—'}
    </div>
    <div class="pp-m-lbl">BMI</div>
  </div>
</div>`;

  // P1: Холодный старт («Чистый бланк паспорта»)
  if (!valid.length) {
    return `
<div class="pp2-root" data-passport-v2="1" data-cold="1">
  <section class="pp2-card pp2-card--blank" aria-label="${tri('Паспорт атлета', 'Athlete passport', 'Διαβατήριο αθλητή')}">
    ${headHtml}
    <div class="pp2-blank">
      <div class="pp2-blank-seal" aria-hidden="true">
        <svg viewBox="0 0 36 36" width="36" height="36" fill="none">
          <circle cx="18" cy="18" r="15" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 3"/>
          <path d="M18 11v14M11 18h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="pp2-blank-title">${tri('Чистый бланк паспорта', 'Fresh passport', 'Καθαρό διαβατήριο')}</div>
      <div class="pp2-blank-sub">${tri('Первая тренировка откроет паспорт', 'Your first workout unlocks your passport', 'Η πρώτη προπόνηση ανοίγει το διαβατήριο')}</div>
      <button type="button" class="pp2-cta" data-action="pp2:startFirst">
        ${tri('Начать тренировку', 'Start workout', 'Έναρξη προπόνησης')}
      </button>
    </div>
  </section>
  ${metricsStripHtml}
</div>`;
  }

  const scopeBtns = scopes
    .map((s) => {
      const label = s === 'all' ? tri('Всё', 'All', 'Όλα') : String(s);
      const isAll = s === 'all';
      return `<button type="button" class="pp2-scope-btn${isAll ? ' active' : ''}" role="tab" aria-selected="${isAll ? 'true' : 'false'}" data-action="pp2:setScope" data-scope="${esc(String(s))}">${esc(label)}</button>`;
    })
    .join('');

  const crown = kpiMetrics.crownExercise;
  const crownHtml = `
  <button type="button" class="pp2-crown" id="pp2-crown" data-action="pp2:openCrown"${crown ? ` data-exercise="${esc(crown.name)}"` : ' hidden'}>
    <span class="pp2-crown-tag">${tri('Коронное', 'Signature', 'Κορυφαία')}</span>
    <span class="pp2-crown-name" id="pp2-crown-name">${crown ? esc(crown.name) : ''}</span>
    <span class="pp2-crown-val" id="pp2-crown-val">${crown ? `${fmtNum(crown.weight)} × ${crown.reps}` : ''}</span>
    <svg class="pp2-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
  </button>`;

  const trophiesHtml = heroes
    .slice(0, 3)
    .map((l) => {
      const tState = ladderToTrophy(l);
      return `<button type="button" class="pp2-trophy-btn" data-action="pp2:openVault" data-ladder="${esc(l.id)}" data-tier="${tState.tier}" data-locked="${tState.locked ? '1' : '0'}" aria-label="${esc(_ladderName(l.id, lang))}">
        <span class="pp2-trophy-ico">${renderTrophySvg({ ...tState, variant: 'mini', size: 40, className: 'pp2-trophy-svg' })}</span>
        <span class="pp2-trophy-lbl">${esc(_ladderName(l.id, lang))}</span>
      </button>`;
    })
    .join('');

  return `
<div class="pp2-root" data-passport-v2="1">
  <section class="pp2-card" aria-label="${tri('Паспорт атлета', 'Athlete passport', 'Διαβατήριο αθλητή')}">
    ${headHtml}
    ${
      scopes.length > 1
        ? `<div class="pp2-scope-bar">
            <div class="pp2-scope-seg" role="tablist" aria-label="${tri('Период', 'Period', 'Περίοδος')}">${scopeBtns}</div>
            <span class="pp2-pace" id="pp2-pace" hidden></span>
          </div>`
        : ''
    }
    <div class="pp2-kpi-grid">
      <button type="button" class="pp2-kpi" data-action="pp2:openJournal">
        <span class="pp2-kpi-val" id="pp2-kpi-workouts">${esc(kpiMetrics.workoutsText)}</span>
        <span class="pp2-kpi-lbl">${tri('Тренировки', 'Workouts', 'Προπονήσεις')}</span>
      </button>
      <button type="button" class="pp2-kpi" data-action="pp2:openStats">
        <span class="pp2-kpi-val"><span id="pp2-kpi-tonnage">${esc(kpiMetrics.tonnageText)}</span><span class="pp2-kpi-unit">${tri('т', 't', 'τ')}</span></span>
        <span class="pp2-kpi-lbl">${tri('Тоннаж', 'Volume', 'Όγκος')}</span>
      </button>
      <button type="button" class="pp2-kpi" data-action="pp2:openStats">
        <span class="pp2-kpi-val"><span id="pp2-kpi-hours">${esc(kpiMetrics.hoursText)}</span><span class="pp2-kpi-unit">${tri('ч', 'h', 'ώ')}</span></span>
        <span class="pp2-kpi-lbl">${tri('Время в зале', 'Gym time', 'Ώρες')}</span>
      </button>
      <button type="button" class="pp2-kpi pp2-kpi--pr" data-action="pp2:openVault">
        <span class="pp2-kpi-val" id="pp2-kpi-prs">${esc(kpiMetrics.prsText)}</span>
        <span class="pp2-kpi-lbl">${tri('Рекорды PR', 'PRs', 'Ρεκόρ PR')}</span>
      </button>
    </div>
    ${crownHtml}
  </section>

  <section class="pp2-strip" aria-label="${tri('Серия и кубки', 'Streak and trophies', 'Σερί και κύπελλα')}">
    <div class="pp2-strip-head">
      <span class="pp2-strip-title">${tri('Серия и кубки', 'Streak & trophies', 'Σερί & κύπελλα')}</span>
      <button type="button" class="pp2-vault-btn" data-action="pp2:openVault">
        <span>${tri('Все кубки', 'All trophies', 'Όλα τα κύπελλα')}</span>
        <svg class="pp2-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
      </button>
    </div>
    <div class="pp2-strip-body">
      <button type="button" class="pp2-streak-chip${bamboo.paused ? ' is-paused' : ''}" data-action="pp2:openVault" aria-label="${tri('Недельная серия', 'Weekly streak', 'Εβδομαδιαίο σερί')}">
        ${renderBambooStemSvg(bamboo)}
        <span class="pp2-streak-meta">
          <span class="pp2-streak-val">${bamboo.weeks}</span>
          <span class="pp2-streak-lbl">${tri('нед.', 'wk', 'εβδ.')}</span>
        </span>
      </button>
      <div class="pp2-trophies">${trophiesHtml}</div>
    </div>
  </section>

  ${metricsStripHtml}
</div>`;
}

/**
 * Пост-монтаж живой пилюли периода после вставки HTML в контейнер.
 * @param {HTMLElement} container
 */
export function mountPassportV2(container) {
  const segHost = /** @type {HTMLElement | null} */ (container?.querySelector('.pp2-scope-seg'));
  if (segHost) initSegPill(segHost);
}
