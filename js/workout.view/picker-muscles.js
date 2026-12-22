// @ts-check
/* ════════════════════════════════════════════════════════
   picker-muscles.js — DATA-4, поиск упражнений, вариант B (выбор Gio 07.11)

   Под выбранной категорией раскрываются мышцы (Push → Грудь/Плечи/Трицепс), у
   карточки — лейблы семейства и мышц в тоне PPL (10–18 % токена, `color-mix`).
   В «Все» подчипов нет. Всё за флагом `muscles-ui`: вызывающий (modals.js) зовёт
   этот модуль только при ON, при OFF разметка пикера прежняя побитно.

   Мышцы — `muscleGroup` библиотеки (ключ), подпись и семейство — из реестра DATA-1
   (`exercise-registry.js`); имя вне реестра — лейбл только по muscleGroup.
   Чистые функции: ни флагов, ни IDB.
   ════════════════════════════════════════════════════════ */

import { esc } from '../shared/utils.js';
import { tri } from '../locale.store.js';
import { findExercise } from '../shared/exercise-registry.js';
import { entryLabels } from '../shared/exercise-labels.js';
import { findLibraryExercise } from '../shared/exercise-label.js';
import { canonicalName } from '../shared/exercise-identity.js';
import { flag } from '../flags.js';

/** muscleGroup библиотеки → [ru, en, el]. Не в списке — показываем как есть. */
const GROUP_LABEL = Object.freeze({
  chest: ['Грудь', 'Chest', 'Στήθος'], shoulders: ['Плечи', 'Shoulders', 'Ώμοι'],
  triceps: ['Трицепс', 'Triceps', 'Τρικέφαλος'], back: ['Спина', 'Back', 'Πλάτη'],
  biceps: ['Бицепс', 'Biceps', 'Δικέφαλος'], traps: ['Трапеции', 'Traps', 'Τραπεζοειδής'],
  forearms: ['Предплечья', 'Forearms', 'Πήχεις'], 'rear delts': ['Задняя дельта', 'Rear delts', 'Οπίσθιος δελτοειδής'],
  quadriceps: ['Квадрицепс', 'Quads', 'Τετρακέφαλος'], hamstrings: ['Бицепс бедра', 'Hamstrings', 'Οπίσθιοι μηριαίοι'],
  glutes: ['Ягодицы', 'Glutes', 'Γλουτοί'], calves: ['Икры', 'Calves', 'Γάμπες'],
  adductors: ['Приводящие', 'Adductors', 'Προσαγωγοί'], abs: ['Пресс', 'Abs', 'Κοιλιακοί'],
  'lower back': ['Поясница', 'Lower back', 'Οσφυϊκή'], 'full body': ['Всё тело', 'Full body', 'Όλο το σώμα'],
  cardio: ['Кардио', 'Cardio', 'Καρδιο'],
});

/**
 * Resolve an exercise's primary muscle group through the same lookup the
 * display name uses (`findLibraryExercise`: NAME_OVERRIDES, exact, then
 * db→dumbbell bidirectional substring) after `canonicalName` folds aliases.
 * MUSCLE-BADGE: the old private override table here was a third dictionary
 * without abbreviation folding — five plan aliases fell through to UNKNOWN.
 * Lives here, not in workout.store.js: store is on the boot graph (BOOT-TRIM).
 * Pure — no DOM, no I/O — so it's unit-testable without mocking IDB/fetch.
 * @param {string} exerciseName
 * @param {Array<{name: string, muscleGroup: string}>} library
 * @returns {string|null} lowercase muscle group, or null if unresolved
 */
export function resolveMuscleGroup(exerciseName, library) {
  const clean = String(exerciseName || '').trim();
  if (!clean) return null;
  const lib = library || [];
  // REG-MUSCLE: сперва имя как есть. Реестр склеивает варианты движения под первым
  // именем строки, и мышца бралась от соседа: Tricep Dip -> Chest Dip -> chest.
  const hit = /** @type {{muscleGroup?: string}|null} */ (
    findLibraryExercise(clean, lib) || findLibraryExercise(canonicalName(clean), lib));
  return hit?.muscleGroup ? String(hit.muscleGroup).toLowerCase() : null;
}

/**
 * MUSCLE-BADGE: PPL-семейство мышцы для цвета бейджа на карточке тренировки.
 * abs/поясница/всё тело/кардио и неизвестное — 'core' (серый --c-text-2).
 */
const MUSCLE_FAMILY = Object.freeze({
  chest: 'push', shoulders: 'push', triceps: 'push',
  back: 'pull', biceps: 'pull', 'rear delts': 'pull', traps: 'pull', forearms: 'pull',
  quadriceps: 'legs', hamstrings: 'legs', glutes: 'legs', calves: 'legs', adductors: 'legs',
});

/** @param {string} group @returns {'push'|'pull'|'legs'|'core'} */
export function muscleFamily(group) {
  return /** @type {Record<string, 'push'|'pull'|'legs'>} */ (MUSCLE_FAMILY)[group] || 'core';
}

/**
 * MUSCLE-BADGE: разметка бейджа мышцы. Неизвестная мышца — '' (решение Gio 16.12, вариант A):
 * никакого «UNKNOWN». `ds` (флаг muscle-badge-ds) — локализованная подпись в тоне PPL-семейства;
 * без него — прежний вид (ключ заглавными).
 * @param {string|null|undefined} group @param {{ds?: boolean}} [opts] @returns {string}
 */
/** Линейный ярлык 24×24 (палитра 1, решение Gio 16.12): цвет — --ppl, подпись нейтральная. */
const TAG_SVG = '<svg class="muscle-badge-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 3.5c.3 4.5-.2 8.6-1.6 9.9l-7.2 7.2a1.8 1.8 0 0 1-2.5 0L3.4 14.8a1.8 1.8 0 0 1 0-2.5l7.2-7.2c1.4-1.4 5.4-1.8 9.9-1.6z"/><circle cx="16.5" cy="7.5" r="1.3"/></svg>';

export function muscleBadgeHtml(group, { ds = false } = {}) {
  const g = String(group || '').trim().toLowerCase();
  if (!g) return '';
  if (ds) return `<span class="muscle-badge muscle-badge-ds ex-tone-${muscleFamily(g)}">${TAG_SVG}${esc(groupLabel(g))}</span>`;
  return `<span class="muscle-badge">${esc(g.toUpperCase())}</span>`;
}

/** Тон лейбла: PPL по категории, core/cardio/прочее — серый --c-text-2 (консервативный дефолт). */
export function toneOf(/** @type {string} */ category) {
  return category === 'push' || category === 'pull' || category === 'legs' ? category : 'core';
}

/** @param {string} group */
export function groupLabel(group) {
  const l = /** @type {Record<string, string[]>} */ (GROUP_LABEL)[group];
  return l ? tri(l[0], l[1], l[2]) : group;
}

/**
 * Подчипы мышц категории: уникальные muscleGroup из библиотеки, частые первыми,
 * `full body` отсеян. «Все» — подчипов нет.
 * @param {string} category @param {ReadonlyArray<any>} library
 * @returns {Array<{key: string, label: string}>}
 */
export function muscleChipsFor(category, library) {
  if (!category || category === 'all') return [];
  /** @type {Map<string, number>} */
  const n = new Map();
  for (const ex of library) {
    if (ex.category !== category || !ex.muscleGroup || ex.muscleGroup === 'full body') continue;
    n.set(ex.muscleGroup, (n.get(ex.muscleGroup) || 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => ({ key, label: groupLabel(key) }));
}

/** @param {any} ex @param {string|null} muscle null — без отбора */
export function matchMuscle(ex, muscle) {
  return !muscle || ex.muscleGroup === muscle;
}

/** Разметка ряда подчипов; пусто — пустая строка. @param {Array<{key: string, label: string}>} chips @param {string} category @param {string|null} active */
export function subChipsHtml(chips, category, active) {
  if (!chips.length) return '';
  const body = chips.map((c) =>
    `<button class="ex-mchip${active === c.key ? ' active' : ''}" data-muscle="${esc(c.key)}">${esc(c.label)}</button>`).join('');
  return `<div class="ex-msub ex-tone-${toneOf(category)}">${body}</div>`;
}

/** Строка лейблов карточки: семейство (реестр) + мышцы. Вместо «chest · barbell · compound».
 *  @param {any} ex */
export function itemMetaHtml(ex) {
  const entry = findExercise(ex.name);
  const lbl = entry ? entryLabels(entry) : null;
  const muscles = lbl ? lbl.muscles : [groupLabel(ex.muscleGroup)];
  const fam = lbl ? `<span class="ex-lbl ex-lbl-fam">${esc(lbl.family)}</span>` : '';
  const mus = muscles.map((m) => `<span class="ex-lbl ex-lbl-mus">${esc(m)}</span>`).join('');
  return `<div class="ex-meta ex-tone-${toneOf(ex.category)}">${fam}${mus}</div>`;
}

/** CMD-PILL: поиск упражнений — та же чёрная пилюля с ореолом и лупой слева (флаг 'cmd-pill'). */
export const searchPillClass = () => (flag('cmd-pill') ? ' search-pill' : '');
export const searchLeadHtml = () => (flag('cmd-pill')
  ? '<svg class="search-pill-lead" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16" y2="16"/></svg>'
  : '');
