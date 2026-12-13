// @ts-check
/**
 * ANL-HERO — tests for Stats Premium Header + PPL Scrub (Mockup 1 v2, flag 'stats-premium-header').
 */
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ls = new Map();
globalThis.localStorage = /** @type {any} */ ({
  getItem: (k) => (ls.has(k) ? ls.get(k) : null),
  setItem: (k, v) => ls.set(k, String(v)),
  removeItem: (k) => ls.delete(k),
});

const { flag, setFlag, allFlags, LAB_FLAGS } = await import('../js/flags.js');
const {
  computeHeroHeaderStats,
  stepHeroPeriod,
  workoutWorkingTonnage,
  pickAxisIndices,
  HERO_TYPES,
} = await import('../js/analytics.hero.store.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const DAY = 86_400_000;
const REF = new Date(2026, 11, 13, 12, 0, 0); // 2026-12-13 12:00 local

describe('ANL-HERO: feature flag contract', () => {
  beforeEach(() => ls.clear());

  test('stats-premium-header is registered, in LAB_FLAGS (en/ru/el), and defaults OFF (Strangler-Fig)', () => {
    assert.ok('stats-premium-header' in allFlags());
    assert.ok(LAB_FLAGS.includes('stats-premium-header'));
    assert.equal(flag('stats-premium-header'), false);
    setFlag('stats-premium-header', true);
    assert.equal(flag('stats-premium-header'), true);
    setFlag('stats-premium-header', false);
    assert.equal(flag('stats-premium-header'), false);
  });
});

describe('ANL-HERO: stepHeroPeriod', () => {
  test('cycles week <-> month <-> 3month in both directions', () => {
    assert.equal(stepHeroPeriod('week', 1), 'month');
    assert.equal(stepHeroPeriod('month', 1), '3month');
    assert.equal(stepHeroPeriod('3month', 1), 'week');

    assert.equal(stepHeroPeriod('week', -1), '3month');
    assert.equal(stepHeroPeriod('month', -1), 'week');
    assert.equal(stepHeroPeriod('3month', -1), 'month');
  });

  test('steps cleanly out of custom period', () => {
    assert.equal(stepHeroPeriod('custom', -1), 'month');
    assert.equal(stepHeroPeriod('custom', 1), '3month');
  });
});

describe('ANL-HERO: computeHeroHeaderStats pure aggregation', () => {
  const tNow = REF.getTime();

  const sampleWorkouts = [
    // Previous 30d window (-40d): baseline Bench 80x8 (e1RM ~101.3), Squat 100x5
    {
      id: 'prev-push',
      type: 'push',
      timestamp: tNow - 40 * DAY,
      tonnage: 4000,
      exercises: [
        {
          name: 'Barbell Bench Press',
          sets: [
            { weight: 40, reps: 10, done: true }, // auto-warmup (< 0.6 * 80 = 48)
            { weight: 80, reps: 8, done: true },
          ],
        },
      ],
    },
    {
      id: 'prev-legs',
      type: 'legs',
      timestamp: tNow - 35 * DAY,
      tonnage: 5000,
      exercises: [
        {
          name: 'Barbell Squat',
          sets: [{ weight: 100, reps: 5, done: true }],
        },
      ],
    },
    // Current 30d window:
    // 1) Push session with PR Bench 82.5x8 + excluded Plank
    {
      id: 'cur-push-1',
      type: 'push',
      timestamp: tNow - 20 * DAY,
      tonnage: 4500,
      exercises: [
        {
          name: 'Barbell Bench Press',
          sets: [
            { weight: 40, reps: 8, done: true }, // warmup
            { weight: 82.5, reps: 8, done: true }, // PR!
          ],
        },
        {
          name: 'Plank',
          sets: [{ weight: 20, reps: 60, done: true }], // excluded core exercise
        },
      ],
    },
    // 2) Zero-tonnage calendar stub — counted as session, excluded from curve points!
    {
      id: 'cur-push-stub',
      type: 'push',
      timestamp: tNow - 12 * DAY,
      tonnage: 0,
      logged: true,
      exercises: [],
    },
    // 3) Pull session (without precomputed tonnage -> computed from working sets)
    {
      id: 'cur-pull-1',
      type: 'pull',
      timestamp: tNow - 5 * DAY,
      tonnage: 0,
      exercises: [
        {
          name: 'Barbell Row',
          sets: [
            { weight: 30, reps: 10, done: true }, // warmup (< 0.6 * 75 = 45)
            { weight: 75, reps: 10, done: true }, // 750
            { weight: 75, reps: 10, done: true }, // 750 -> total 1500
          ],
        },
      ],
    },
    // 4) Soft-deleted workout must be ignored completely
    {
      id: 'deleted-push',
      type: 'push',
      timestamp: tNow - 3 * DAY,
      tonnage: 99999,
      _deleted: true,
      exercises: [],
    },
  ];

  test('workoutWorkingTonnage ignores warmups and core exercises when w.tonnage is 0', () => {
    assert.equal(workoutWorkingTonnage(sampleWorkouts[4]), 1500);
  });

  test('aggregates All PPL total, honest period delta %, stub-free curve points, and PRs', () => {
    const res = computeHeroHeaderStats(sampleWorkouts, {
      period: 'month',
      type: 'all',
      ref: REF,
    });

    assert.equal(res.type, 'all');
    // Current: 4500 + 0 (stub) + 1500 = 6000; Prev: 4000 + 5000 = 9000 -> -33.3%
    assert.equal(res.total, 6000);
    assert.equal(res.prevTotal, 9000);
    assert.equal(res.deltaPct, -33.3);
    assert.equal(res.sessionsCount, 3);
    assert.equal(res.avg, 2000);
    // Curve points exclude the 0-tonnage calendar stub -> only 2 real points
    assert.equal(res.points.length, 2);
    assert.deepEqual(
      res.points.map((p) => p.tonnage),
      [4500, 1500]
    );
    // Bench Press beat pre-window e1RM -> 1 PR; Plank excluded from topLifts
    assert.equal(res.prCount, 1);
    assert.equal(res.topLifts.length, 2);
    assert.ok(!res.topLifts.some((l) => /plank/i.test(l.name)));
    const bench = res.topLifts.find((l) => /bench/i.test(l.name));
    assert.ok(bench);
    assert.equal(bench.isPr, true);
    assert.equal(bench.weightDelta, 2.5);
  });

  test('filters strictly by PPL type (push)', () => {
    const res = computeHeroHeaderStats(sampleWorkouts, {
      period: 'month',
      type: 'push',
      ref: REF,
    });
    assert.equal(res.type, 'push');
    // Current push: 4500, Prev push: 4000 -> +12.5%
    assert.equal(res.total, 4500);
    assert.equal(res.prevTotal, 4000);
    assert.equal(res.deltaPct, 12.5);
    assert.equal(res.points.length, 1);
    assert.equal(res.topLifts.length, 1);
  });

  test('returns deltaPct = null when previous window is empty (never Infinity/NaN)', () => {
    const res = computeHeroHeaderStats(
      [{ type: 'legs', timestamp: tNow - 2 * DAY, tonnage: 3200, exercises: [] }],
      { period: 'month', type: 'legs', ref: REF }
    );
    assert.equal(res.total, 3200);
    assert.equal(res.prevTotal, 0);
    assert.equal(res.deltaPct, null);
  });

  test('HERO_TYPES preserves canonical All/Push/Pull/Legs order', () => {
    assert.deepEqual(HERO_TYPES, ['all', 'push', 'pull', 'legs']);
  });
});

describe('ANL-HERO: axis tick thinning & architectural guards', () => {
  test('pickAxisIndices caps ticks to prevent 375px date collision and keeps endpoints', () => {
    const many = pickAxisIndices(20, 6);
    assert.equal(many.size, 6);
    assert.ok(many.has(0));
    assert.ok(many.has(19));

    const few = pickAxisIndices(3, 6);
    assert.deepEqual([...few], [0, 1, 2]);
  });

  test('view lazy-loads analytics.hero-header.js and uses monotoneCubicPath without Catmull-Rom or raw innerHTML', () => {
    const viewSrc = read('js/analytics.view.js');
    assert.doesNotMatch(
      viewSrc,
      /^import\s+.*analytics\.hero-header\.js/m,
      'must not static-import'
    );
    assert.match(
      viewSrc,
      /import\('\.\/analytics\.hero-header\.js'\)/,
      'must lazy-import under flag'
    );

    const heroSrc = read('js/analytics.hero-header.js');
    assert.match(heroSrc, /monotoneCubicPath/, 'must use monotoneCubicPath');
    assert.doesNotMatch(heroSrc, /catmullRom/i, 'Catmull-Rom is banned (fake peaks)');
    assert.doesNotMatch(heroSrc, /\binnerHTML\b/, 'must not add raw innerHTML');
    assert.match(heroSrc, /pplColor/, 'must resolve PPL colors through ppl-color.js');
  });
});
