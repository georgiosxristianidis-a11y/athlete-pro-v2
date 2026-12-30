// @ts-check
/* ════════════════════════════════════════════════════════
   passport-c.calc.js — чистая математика Паспорта C+
   ────────────────────────────────────────────────────────
   Ноль DOM и ноль DB:
   · фильтрация тренировок по периоду (Всё / 3 последних года)
   · 2×2 KPI, темп тренировок в неделю, коронное упражнение
   · кривая недельного тоннажа Whoop/Bevel (норма p25–p75 + медиана)
   · сводка серии (недели, 7 дней текущей недели, 3 колена бамбука)
   · проекция лестниц badge-ladders.js в 5 металлов артефактов (без PPL)
   ════════════════════════════════════════════════════════ */

import { buildRecords } from '../shared/exercise-records.js';
import { streakWeeks, weekKey, weekKeyAgo } from '../shared/week.js';
import { buildLadders, currentFill, dayStreak } from '../shared/badge-ladders.js';

const WEEK_MS = 7 * 86400000;
const MAX_YEAR_PILLS = 3;

/** @type {ReadonlyArray<'graphite'|'silver'|'steel'|'platinum'|'gold'>} */
export const METAL_TIERS = Object.freeze(['graphite', 'silver', 'steel', 'platinum', 'gold']);

/**
 * Валидные неудалённые тренировки с конечным положительным timestamp.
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
 * Не больше 3 последних лет рядом с «Всё», чтобы цели держали ≥44px на 375px.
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
 * Фильтрация валидных тренировок по выбранному периоду.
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
 * Компактное форматирование числа для KPI (1 знак ниже порога, целое выше).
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
 *   crownExercise: { name: string, weight: number, reps: number, e1rm: number, sessions: number, bwRatio: number | null } | null
 * }} PassportCMetrics
 */

/**
 * Расчёт 2×2 KPI, недельного темпа и коронного упражнения за период.
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @param {'all' | number | string} [scope]
 * @param {number} [now]
 * @param {number} [bodyweight]
 * @returns {PassportCMetrics}
 */
export function computePassportMetrics(workouts, scope = 'all', now = Date.now(), bodyweight = 0) {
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
    const firstInScope = Math.min(...scoped.map((w) => Number(w.timestamp)));
    const spanStart = hasEarlier ? yearStart : firstInScope;
    const weeks = Math.max(1, (spanEnd - spanStart) / WEEK_MS);
    pacePerWeek = Math.round((workoutCount / weeks) * 10) / 10;
  }

  /** @type {{ name: string, weight: number, reps: number, e1rm: number, sessions: number } | null} */
  let crown = null;
  for (const rec of buildRecords(scoped).values()) {
    if (!rec.myMax || !rec.e1rm) continue;
    if (
      !crown ||
      rec.sessions > crown.sessions ||
      (rec.sessions === crown.sessions && rec.e1rm.value > crown.e1rm)
    ) {
      crown = {
        name: rec.name,
        weight: rec.myMax.weight,
        reps: rec.myMax.reps,
        e1rm: Math.round(rec.e1rm.value),
        sessions: rec.sessions,
      };
    }
  }

  const bw = Number.isFinite(bodyweight) && bodyweight > 0 ? bodyweight : 0;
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
    crownExercise: crown
      ? {
          ...crown,
          bwRatio: bw > 0 ? Math.round((crown.e1rm / bw) * 100) / 100 : null,
        }
      : null,
  };
}

/**
 * Простой линейный квантиль `p` (0..1) по отсортированному массиву чисел.
 * @param {number[]} sorted
 * @param {number} p
 * @returns {number}
 */
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * @typedef {{
 *   hasData: boolean,
 *   weeksCount: number,
 *   latestTonnes: number,
 *   normLow: number,
 *   normHigh: number,
 *   median: number,
 *   maxTonnes: number,
 *   bandTopY: number,
 *   bandHeight: number,
 *   medianY: number,
 *   polyline: string,
 *   areaPath: string,
 *   points: Array<{ weekKey: number, tonnes: number, x: number, y: number, isLatest: boolean }>
 * }} WeeklyTonnageCurve
 */

/**
 * Кривая недельного тоннажа Whoop/Bevel: `numWeeks` последних недель в выбранном
 * периоде + коридор нормы (p25–p75) + пунктир медианы в координатах SVG `280×76`.
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @param {'all' | number | string} [scope]
 * @param {number} [now]
 * @param {number} [numWeeks]
 * @returns {WeeklyTonnageCurve}
 */
export function computeWeeklyTonnageCurve(workouts, scope = 'all', now = Date.now(), numWeeks = 8) {
  const scoped = filterWorkoutsByScope(workouts, scope);
  const W = 280;
  const H = 76;
  const PAD_X = 10;
  const PAD_TOP = 10;
  const PAD_BOT = 12;
  const PLOT_H = H - PAD_TOP - PAD_BOT;

  if (!scoped.length) {
    return {
      hasData: false,
      weeksCount: 0,
      latestTonnes: 0,
      normLow: 0,
      normHigh: 0,
      median: 0,
      maxTonnes: 0,
      bandTopY: PAD_TOP + PLOT_H * 0.4,
      bandHeight: PLOT_H * 0.25,
      medianY: PAD_TOP + PLOT_H * 0.55,
      polyline: '',
      areaPath: '',
      points: [],
    };
  }

  /** @type {Map<number, number>} */
  const byWeek = new Map();
  let maxTs = 0;
  for (const w of scoped) {
    const ts = Number(w.timestamp);
    if (ts > maxTs) maxTs = ts;
    const wk = weekKey(ts);
    const tons = (Number.isFinite(Number(w.tonnage)) ? Number(w.tonnage) : 0) / 1000;
    byWeek.set(wk, (byWeek.get(wk) || 0) + tons);
  }

  const anchorTs = scope === 'all' || scope === '' || scope == null ? Math.max(now, maxTs) : maxTs;
  const count = Math.max(2, numWeeks);
  /** @type {Array<{ weekKey: number, tonnes: number }>} */
  const series = [];
  for (let i = count - 1; i >= 0; i--) {
    const wk = weekKeyAgo(anchorTs, i);
    const raw = byWeek.get(wk) || 0;
    series.push({ weekKey: wk, tonnes: Math.round(raw * 10) / 10 });
  }

  const active = series.map((s) => s.tonnes).filter((v) => v > 0).sort((a, b) => a - b);
  if (!active.length) {
    return {
      hasData: false,
      weeksCount: 0,
      latestTonnes: 0,
      normLow: 0,
      normHigh: 0,
      median: 0,
      maxTonnes: 0,
      bandTopY: PAD_TOP + PLOT_H * 0.4,
      bandHeight: PLOT_H * 0.25,
      medianY: PAD_TOP + PLOT_H * 0.55,
      polyline: '',
      areaPath: '',
      points: [],
    };
  }

  const normLow = Math.round(percentile(active, 0.25) * 10) / 10;
  const normHigh = Math.round(percentile(active, 0.75) * 10) / 10;
  const median = Math.round(percentile(active, 0.5) * 10) / 10;
  const maxTonnes = Math.max(...series.map((s) => s.tonnes), normHigh, 1);
  const ceilVal = maxTonnes * 1.12;

  const toY = (val) => Math.round((PAD_TOP + PLOT_H * (1 - Math.max(0, val) / ceilVal)) * 10) / 10;
  const stepX = (W - PAD_X * 2) / (series.length - 1);

  const points = series.map((s, idx) => ({
    weekKey: s.weekKey,
    tonnes: s.tonnes,
    x: Math.round((PAD_X + idx * stepX) * 10) / 10,
    y: toY(s.tonnes),
    isLatest: idx === series.length - 1,
  }));

  const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');
  const baseY = H - PAD_BOT;
  const first = points[0];
  const last = points[points.length - 1];
  const areaPath = `M ${first.x} ${baseY} L ${points.map((p) => `${p.x} ${p.y}`).join(' L ')} L ${last.x} ${baseY} Z`;

  const yHigh = toY(normHigh);
  const yLow = toY(normLow);
  const bandHeight = Math.max(6, Math.round((yLow - yHigh) * 10) / 10);
  const latestNonZero = [...series].reverse().find((s) => s.tonnes > 0)?.tonnes ?? 0;

  return {
    hasData: true,
    weeksCount: active.length,
    latestTonnes: series[series.length - 1].tonnes || latestNonZero,
    normLow,
    normHigh,
    median,
    maxTonnes,
    bandTopY: yHigh,
    bandHeight,
    medianY: toY(median),
    polyline,
    areaPath,
    points,
  };
}

/**
 * Сводка недельной серии и 7 кругов текущей недели (Пн..Вс) для Паспорта C+.
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @param {number} [now]
 * @param {number} [minPerWeek]
 * @returns {{
 *   weeks: number,
 *   days: number,
 *   paused: boolean,
 *   filledSegments: number,
 *   thisWeekCount: number,
 *   weekDays: boolean[],
 *   todayIndex: number
 * }}
 */
export function computeStreakSummary(workouts, now = Date.now(), minPerWeek = 2) {
  const valid = validWorkouts(workouts);
  const weeks = streakWeeks(valid, now, minPerWeek);
  const days = dayStreak(valid, now);
  const curWk = weekKey(now);
  const weekDays = [false, false, false, false, false, false, false];
  let thisWeekCount = 0;

  for (const w of valid) {
    const ts = Number(w.timestamp);
    if (weekKey(ts) === curWk) {
      thisWeekCount++;
      const dow = (new Date(ts).getDay() + 6) % 7; // Mon=0..Sun=6
      weekDays[dow] = true;
    }
  }

  const todayIndex = (new Date(now).getDay() + 6) % 7;
  return {
    weeks,
    days,
    paused: weeks > 0 && thisWeekCount < minPerWeek,
    filledSegments: Math.min(3, weeks),
    thisWeekCount,
    weekDays,
    todayIndex,
  };
}

/**
 * Проекция лестницы из `badge-ladders.js` в 5 металлов артефактов (без PPL).
 * @param {import('../shared/badge-ladders.js').Ladder | null | undefined} ladder
 * @returns {{ tier: number, metal: 'graphite'|'silver'|'steel'|'platinum'|'gold', segments: number, locked: boolean }}
 */
export function ladderToMetal(ladder) {
  if (!ladder || ladder.reached <= 0) {
    return { tier: 1, metal: METAL_TIERS[0], segments: 0, locked: true };
  }
  if (ladder.next === null) {
    return { tier: 5, metal: METAL_TIERS[4], segments: 3, locked: false };
  }
  const tier = Math.min(4, Math.max(1, ladder.reached));
  const fill = currentFill(ladder);
  const segments = Math.min(3, Math.max(1, Math.ceil(fill * 3)));
  return { tier, metal: METAL_TIERS[tier - 1], segments, locked: false };
}

/**
 * Превью-витрина 3 артефактов для обложки Паспорта C+:
 * 1) Нефритовый Бамбук (Серия недель)
 * 2) Калибровочный Блин-пончик (PR / Коронный жим)
 * 3) Тоннаж (Общий объём)
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @param {{ bench?: number }} [oneRMs]
 * @param {{ sex?: 'm'|'f' }} [profile]
 * @param {{ weight?: number } | null} [metrics]
 * @param {number} [age]
 * @param {number} [now]
 * @returns {Array<{
 *   id: 'bamboo'|'plate'|'tonnage',
 *   tier: number,
 *   metal: 'graphite'|'silver'|'steel'|'platinum'|'gold',
 *   segments: number,
 *   locked: boolean,
 *   value: number
 * }>}
 */
export function computeArtifactShowcase(workouts, oneRMs = {}, profile = {}, metrics = null, age = 30, now = Date.now()) {
  const valid = validWorkouts(workouts);
  const ladders = buildLadders(valid, {
    now,
    benchOneRM: oneRMs?.bench,
    sex: profile?.sex,
    bodyweight: metrics?.weight,
    age,
  });
  const byId = new Map(ladders.map((l) => [l.id, l]));

  const streakL = byId.get('weekStreak');
  const prL = byId.get('bench') || byId.get('prs');
  const volL = byId.get('totalTonnes');

  return [
    { id: 'bamboo', value: streakL?.value ?? 0, ...ladderToMetal(streakL) },
    { id: 'plate', value: prL?.value ?? 0, ...ladderToMetal(prL) },
    { id: 'tonnage', value: volL?.value ?? 0, ...ladderToMetal(volL) },
  ];
}

/**
 * @typedef {'weekStreak'|'bench'|'dayStreak'|'sessionTonnes'|'totalTonnes'|'workouts'|'prs'} TrophyLadderId
 * @typedef {{
 *   id: TrophyLadderId,
 *   artifactKind: 'bamboo'|'plate'|'tonnage',
 *   value: number,
 *   rungs: number[],
 *   reached: number,
 *   totalRungs: number,
 *   next: number | null,
 *   fill: number,
 *   maxed: boolean,
 *   tier: number,
 *   metal: 'graphite'|'silver'|'steel'|'platinum'|'gold',
 *   segments: number,
 *   locked: boolean
 * }} TrophyLadderItem
 */

/** @type {ReadonlyMap<TrophyLadderId, 'bamboo'|'plate'|'tonnage'>} */
const TROPHY_ARTIFACT_KIND = new Map([
  ['weekStreak', 'bamboo'],
  ['dayStreak', 'bamboo'],
  ['workouts', 'bamboo'],
  ['bench', 'plate'],
  ['prs', 'plate'],
  ['sessionTonnes', 'tonnage'],
  ['totalTonnes', 'tonnage'],
]);

/**
 * 6 лестниц достижений для подэкрана «Серия и кубки» поверх `badge-ladders.js`.
 * Состав фиксирован ровно 6 карточек: `weekStreak`, `sessionTonnes`,
 * `totalTonnes`, `workouts`, `prs` + `bench` (или `dayStreak` как 6-я,
 * если у атлета ещё нет 1RM жима или веса тела).
 * @param {ReadonlyArray<any> | null | undefined} workouts
 * @param {{ bench?: number }} [oneRMs]
 * @param {{ sex?: 'm'|'f' }} [profile]
 * @param {{ weight?: number } | null} [metrics]
 * @param {number} [age]
 * @param {number} [now]
 * @returns {TrophyLadderItem[]}
 */
export function computeTrophyLadders(workouts, oneRMs = {}, profile = {}, metrics = null, age = 30, now = Date.now()) {
  const valid = validWorkouts(workouts);
  const ladders = buildLadders(valid, {
    now,
    benchOneRM: oneRMs?.bench,
    sex: profile?.sex,
    bodyweight: metrics?.weight,
    age,
  });
  const byId = new Map(ladders.map((l) => [l.id, l]));
  /** @type {TrophyLadderId} */
  const sixthId = byId.has('bench') ? 'bench' : 'dayStreak';
  /** @type {TrophyLadderId[]} */
  const order = ['weekStreak', sixthId, 'sessionTonnes', 'totalTonnes', 'workouts', 'prs'];

  /** @type {TrophyLadderItem[]} */
  const out = [];
  for (const id of order) {
    const l = byId.get(id);
    if (!l) continue;
    const meta = ladderToMetal(l);
    const fill = Math.max(0, Math.min(1, Math.round(currentFill(l) * 1000) / 1000));
    out.push({
      id,
      artifactKind: TROPHY_ARTIFACT_KIND.get(id) || 'bamboo',
      value: l.value,
      rungs: l.rungs,
      reached: l.reached,
      totalRungs: l.rungs.length,
      next: l.next,
      fill,
      maxed: l.next === null,
      ...meta,
    });
  }
  return out;
}
