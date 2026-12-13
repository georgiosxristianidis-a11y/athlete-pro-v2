// @ts-check
/* ════════════════════════════════════════════════════════
   analytics.hero.store.js — pure data model for Stats Premium Header (ANL-HERO)
   ────────────────────────────────────────────────────────
   Zero DOM, zero DB calls, zero raw PPL colors.
   Computes period tonnage, honest period-over-period delta %,
   monotone-spline session points (excluding zero-tonnage calendar stubs),
   PR count, and top-3 key working lifts using WSET-1 rules.
   ════════════════════════════════════════════════════════ */

import { periodRange } from './analytics.store.js';
import { estimate1RM } from './strength-engine.js';
import { isExcludedExercise, isLifted, warmupFlags } from './shared/working-sets.js';
import { canonicalKey, canonicalName } from './shared/exercise-identity.js';

export const HERO_TYPES = /** @type {const} */ (Object.freeze(['all', 'push', 'pull', 'legs']));
export const HERO_PERIOD_CYCLE = /** @type {const} */ (Object.freeze(['week', 'month', '3month']));

/**
 * Step backward/forward across standard rolling windows ('week' ↔ 'month' ↔ '3month').
 * @param {import('./analytics.store.js').PeriodKey} current
 * @param {-1|1} dir
 * @returns {'week'|'month'|'3month'}
 */
export function stepHeroPeriod(current, dir) {
  const idx = HERO_PERIOD_CYCLE.indexOf(/** @type {any} */ (current));
  if (idx === -1) return dir < 0 ? 'month' : '3month';
  const len = HERO_PERIOD_CYCLE.length;
  return HERO_PERIOD_CYCLE[(idx + (dir < 0 ? len - 1 : 1)) % len];
}

/**
 * Evenly pick up to `maxTicks` indices so X-axis labels never collide on 375px.
 * @param {number} len
 * @param {number} [maxTicks=6]
 * @returns {Set<number>}
 */
export function pickAxisIndices(len, maxTicks = 6) {
  const set = new Set();
  if (len <= 0) return set;
  if (len <= maxTicks) {
    for (let i = 0; i < len; i++) set.add(i);
    return set;
  }
  for (let k = 0; k < maxTicks; k++) {
    set.add(Math.round((k * (len - 1)) / (maxTicks - 1)));
  }
  return set;
}

/**
 * Effective session tonnage: uses `w.tonnage` when positive, else sums lifted working sets.
 * @param {any} w
 * @returns {number}
 */
export function workoutWorkingTonnage(w) {
  const direct = Number(w?.tonnage) || 0;
  if (direct > 0) return direct;
  if (!Array.isArray(w?.exercises)) return 0;
  let sum = 0;
  for (const ex of w.exercises) {
    if (isExcludedExercise(ex) || !Array.isArray(ex?.sets)) continue;
    const warmups = warmupFlags(ex.sets);
    for (let i = 0; i < ex.sets.length; i++) {
      const s = ex.sets[i];
      if (!isLifted(s) || warmups[i]) continue;
      const weight = Number(s.weight) || 0;
      const reps = Number(s.reps) || 0;
      if (weight > 0) sum += weight * reps;
    }
  }
  return sum;
}

/**
 * Pure aggregation for Mockup 1 v2 (Stats Premium Header + Scrub Chart + Top Lifts).
 * @param {Array<any>} workouts
 * @param {{
 *   period?: import('./analytics.store.js').PeriodKey,
 *   customRange?: import('./analytics.store.js').CustomRange|null,
 *   type?: 'all'|'push'|'pull'|'legs',
 *   ref?: Date
 * }} [opts]
 */
export function computeHeroHeaderStats(
  workouts,
  { period = 'month', customRange = null, type = 'all', ref = new Date() } = {}
) {
  const filterType = HERO_TYPES.includes(/** @type {any} */ (type)) ? type : 'all';
  const { since, until } = periodRange(period, customRange, ref);
  const span = Math.max(86400000, until - since);
  const prevSince = since - span;

  const valid = (Array.isArray(workouts) ? workouts : []).filter(
    (w) => w && !w._deleted && Number.isFinite(w.timestamp) && w.timestamp <= until
  );

  // Pre-window all-time baselines per exercise (across all session types).
  /** @type {Map<string, { maxWeight: number, maxE1rm: number }>} */
  const baseline = new Map();
  for (const w of valid) {
    if (w.timestamp >= since || !Array.isArray(w.exercises)) continue;
    for (const ex of w.exercises) {
      if (isExcludedExercise(ex) || !Array.isArray(ex?.sets)) continue;
      const key = canonicalKey(ex?.name);
      if (!key) continue;
      const warmups = warmupFlags(ex.sets);
      let entry = baseline.get(key);
      for (let i = 0; i < ex.sets.length; i++) {
        const s = ex.sets[i];
        if (!isLifted(s) || warmups[i]) continue;
        const weight = Number(s.weight) || 0;
        const reps = Number(s.reps) || 0;
        if (weight <= 0) continue;
        const e1rm = estimate1RM(weight, reps);
        if (!entry) {
          entry = { maxWeight: weight, maxE1rm: e1rm };
          baseline.set(key, entry);
        } else {
          if (weight > entry.maxWeight) entry.maxWeight = weight;
          if (e1rm > entry.maxE1rm) entry.maxE1rm = e1rm;
        }
      }
    }
  }

  const matchesType = (w) => filterType === 'all' || w.type === filterType;

  let prevTotal = 0;
  for (const w of valid) {
    if (w.timestamp >= prevSince && w.timestamp < since && matchesType(w)) {
      prevTotal += workoutWorkingTonnage(w);
    }
  }

  const curWorkouts = valid
    .filter((w) => w.timestamp >= since && matchesType(w))
    .sort((a, b) => a.timestamp - b.timestamp);

  let sessionsCount = 0;
  let total = 0;
  /** @type {Array<{ timestamp: number, tonnage: number, type: string }>} */
  const points = [];
  /** @type {Map<string, { name: string, bestWeight: number, bestReps: number, bestE1rm: number, sessions: number }>} */
  const currentLifts = new Map();

  for (const w of curWorkouts) {
    const ton = Math.round(workoutWorkingTonnage(w));
    sessionsCount++;
    total += ton;
    // Zero-tonnage calendar stubs do not distort the spline curve.
    if (ton > 0) {
      points.push({
        timestamp: w.timestamp,
        tonnage: ton,
        type: w.type || 'push',
      });
    }

    if (!Array.isArray(w.exercises)) continue;
    const seenInSession = new Set();
    for (const ex of w.exercises) {
      if (isExcludedExercise(ex) || !Array.isArray(ex?.sets)) continue;
      const key = canonicalKey(ex?.name);
      if (!key) continue;
      const warmups = warmupFlags(ex.sets);
      for (let i = 0; i < ex.sets.length; i++) {
        const s = ex.sets[i];
        if (!isLifted(s) || warmups[i]) continue;
        const weight = Number(s.weight) || 0;
        const reps = Number(s.reps) || 0;
        if (weight <= 0) continue;
        const e1rm = estimate1RM(weight, reps);
        const displayName = canonicalName(ex.name) || String(ex.name || '').trim();
        let rec = currentLifts.get(key);
        if (!rec) {
          rec = {
            name: displayName,
            bestWeight: weight,
            bestReps: reps,
            bestE1rm: e1rm,
            sessions: 0,
          };
          currentLifts.set(key, rec);
        } else if (e1rm > rec.bestE1rm || (e1rm === rec.bestE1rm && weight > rec.bestWeight)) {
          rec.bestWeight = weight;
          rec.bestReps = reps;
          rec.bestE1rm = e1rm;
        }
        if (!seenInSession.has(key)) {
          seenInSession.add(key);
          rec.sessions++;
        }
      }
    }
  }

  let prCount = 0;
  const rankedLifts = [];
  for (const [key, rec] of currentLifts.entries()) {
    const base = baseline.get(key);
    const hasBaseline = !!base && base.maxE1rm > 0;
    const isPr = hasBaseline && rec.bestE1rm > base.maxE1rm + 0.05;
    if (isPr) prCount++;
    const weightDelta = hasBaseline
      ? Math.round((rec.bestWeight - base.maxWeight) * 10) / 10
      : null;
    rankedLifts.push({
      name: rec.name,
      weight: rec.bestWeight,
      reps: rec.bestReps,
      e1rm: Math.round(rec.bestE1rm * 10) / 10,
      sessions: rec.sessions,
      hasBaseline,
      isPr,
      weightDelta,
    });
  }

  rankedLifts.sort(
    (a, b) => b.e1rm - a.e1rm || b.sessions - a.sessions || a.name.localeCompare(b.name)
  );

  const avg = sessionsCount > 0 ? Math.round(total / sessionsCount) : 0;
  const deltaPct = prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 1000) / 10 : null;
  const peakPoint = points.reduce((m, p) => Math.max(m, p.tonnage), 0);
  const maxY = Math.max(100, Math.ceil((Math.max(peakPoint, avg, 100) * 1.15) / 100) * 100);

  return {
    type: filterType,
    since,
    until,
    total: Math.round(total),
    prevTotal: Math.round(prevTotal),
    deltaPct,
    sessionsCount,
    avg,
    prCount,
    maxY,
    points,
    topLifts: rankedLifts.slice(0, 3),
  };
}
