// @ts-check
/* ════════════════════════════════════════════════════════
   passport-v2.calc.js — чистая математика Паспорта v2
   ────────────────────────────────────────────────────────
   Ноль DOM и ноль DB: фильтрация тренировок по периоду, 2×2 KPI,
   темп года, коронное упражнение, 4-сегментный стебель недельной
   серии и проекция лестниц badge-ladders.js в тир металла / лапы.
   ════════════════════════════════════════════════════════ */

import { buildRecords } from '../shared/exercise-records.js';
import { streakWeeks, weekKey } from '../shared/week.js';
import { currentFill } from '../shared/badge-ladders.js';

const WEEK_MS = 7 * 86400000;
const MAX_YEAR_PILLS = 3;

/**
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @returns {any[]}
 */
export function validWorkouts(workouts) {
  return (Array.isArray(workouts) ? workouts : []).filter(
    (w) => w && !w._deleted && Number.isFinite(Number(w.timestamp)) && Number(w.timestamp) > 0,
  );
}

/**
 * Доступные периоды переключателя (`['all', 2026, 2025, ...]`).
 * Не больше 3 последних лет рядом с «Всё», чтобы сегмент держал ≥44px цели на 375px.
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @returns {Array<'all' | number>}
 */
export function availableYears(workouts) {
  const valid = validWorkouts(workouts);
  if (!valid.length) return ['all'];
  const years = [...new Set(valid.map((w) => new Date(Number(w.timestamp)).getFullYear()))]
    .filter((y) => Number.isFinite(y))
    .sort((a, b) => b - a)
    .slice(0, MAX_YEAR_PILLS);
  return ['all', ...years];
}

/**
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @param {'all' | number | string} scope
 * @returns {any[]}
 */
export function filterWorkoutsByScope(workouts, scope) {
  const valid = validWorkouts(workouts);
  if (scope === 'all' || scope === '' || scope == null) return valid;
  const year = Number(scope);
  if (!Number.isFinite(year)) return valid;
  return valid.filter((w) => new Date(Number(w.timestamp)).getFullYear() === year);
}

/**
 * Компактное форматирование числа для KPI-плитки (1 знак ниже порога, целое выше).
 * @param {number} val
 * @param {number} [decimalBelow]
 * @returns {string}
 */
export function formatKpiNumber(val, decimalBelow = 100) {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val < decimalBelow) {
    const rounded = Math.round(val * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }
  return String(Math.round(val));
}

/**
 * @typedef {{
 *   scope: 'all' | number,
 *   workoutCount: number,
 *   tonnageTonnes: number,
 *   hours: number,
 *   prCount: number,
 *   pacePerWeek: number | null,
 *   workoutsText: string,
 *   tonnageText: string,
 *   hoursText: string,
 *   prsText: string,
 *   crownExercise: { name: string, weight: number, reps: number, sessions: number } | null
 * }} PassportMetrics
 */

/**
 * Расчёт 2×2 KPI, темпа года и коронного упражнения за выбранный период.
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @param {'all' | number | string} [scope]
 * @param {number} [now]
 * @returns {PassportMetrics}
 */
export function computePassportMetrics(workouts, scope = 'all', now = Date.now()) {
  const allValid = validWorkouts(workouts);
  const resolvedScope = scope === 'all' || scope == null || scope === '' ? 'all' : Number(scope);
  const scoped = filterWorkoutsByScope(allValid, resolvedScope);

  const workoutCount = scoped.length;
  const tonnageTonnes =
    scoped.reduce((s, w) => s + (Number.isFinite(Number(w.tonnage)) ? Number(w.tonnage) : 0), 0) / 1000;
  const hours =
    scoped.reduce((s, w) => s + (Number.isFinite(Number(w.duration)) ? Number(w.duration) : 0), 0) / 3600000;
  const prCount = scoped.reduce((s, w) => s + (Array.isArray(w.prs) ? w.prs.length : 0), 0);

  let pacePerWeek = null;
  if (resolvedScope !== 'all' && workoutCount > 0) {
    const year = Number(resolvedScope);
    const yearStart = Date.UTC(year, 0, 1);
    const curYear = new Date(now).getFullYear();
    const spanEnd = year === curYear ? now : Date.UTC(year, 11, 31, 23, 59, 59);
    const hasEarlier = allValid.some((w) => Number(w.timestamp) < yearStart);
    const minScopedTs = Math.min(...scoped.map((w) => Number(w.timestamp)));
    const spanStart = hasEarlier ? yearStart : minScopedTs;
    const elapsedWeeks = Math.max(1, (spanEnd - spanStart) / WEEK_MS);
    pacePerWeek = Math.round((workoutCount / elapsedWeeks) * 10) / 10;
  }

  let crownExercise = null;
  for (const rec of buildRecords(scoped).values()) {
    if (
      !crownExercise ||
      rec.sessions > crownExercise.sessions ||
      (rec.sessions === crownExercise.sessions && rec.e1rm.value > crownExercise._e1rm)
    ) {
      crownExercise = {
        name: rec.name,
        weight: rec.myMax.weight,
        reps: rec.myMax.reps,
        sessions: rec.sessions,
        _e1rm: rec.e1rm.value,
      };
    }
  }

  return {
    scope: resolvedScope === 'all' ? 'all' : Number(resolvedScope),
    workoutCount,
    tonnageTonnes,
    hours,
    prCount,
    pacePerWeek,
    workoutsText: String(workoutCount),
    tonnageText: formatKpiNumber(tonnageTonnes, 100),
    hoursText: formatKpiNumber(hours, 10),
    prsText: String(prCount),
    crownExercise: crownExercise
      ? {
          name: crownExercise.name,
          weight: crownExercise.weight,
          reps: crownExercise.reps,
          sessions: crownExercise.sessions,
        }
      : null,
  };
}

/**
 * Состояние 4-сегментного SVG-стебля недельной серии (1 колено = неделя, до 4).
 * Если серия активна, но на текущей неделе ещё < `minPerWeek` тренировок,
 * верхнее заполненное колено рисуется приглушённым графитом (`paused: true`).
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @param {number} [now]
 * @param {number} [minPerWeek]
 * @returns {{ weeks: number, paused: boolean, filled: number, thisWeekCount: number }}
 */
export function computeWeeklyBamboo(workouts, now = Date.now(), minPerWeek = 2) {
  const valid = validWorkouts(workouts);
  const weeks = streakWeeks(valid, now, minPerWeek);
  const curWk = weekKey(now);
  let thisWeekCount = 0;
  for (const w of valid) {
    if (weekKey(Number(w.timestamp)) === curWk) thisWeekCount++;
  }
  const paused = weeks > 0 && thisWeekCount < minPerWeek;
  return {
    weeks,
    paused,
    filled: Math.min(4, weeks),
    thisWeekCount,
  };
}

/**
 * Проекция лестницы из `badge-ladders.js` в параметры inline-SVG кубка:
 * ступень металла `1..5` (Iron → Gold) и число граней/лап `0..3`.
 * @param {import('../shared/badge-ladders.js').Ladder | null | undefined} ladder
 * @returns {{ tier: number, paws: number, locked: boolean }}
 */
export function ladderToTrophy(ladder) {
  if (!ladder || ladder.reached <= 0) {
    return { tier: 1, paws: 0, locked: true };
  }
  if (ladder.next === null) {
    return { tier: 5, paws: 3, locked: false };
  }
  const tier = Math.min(4, Math.max(1, ladder.reached));
  const fill = currentFill(ladder);
  const paws = Math.min(3, Math.max(1, Math.ceil(fill * 3)));
  return { tier, paws, locked: false };
}
