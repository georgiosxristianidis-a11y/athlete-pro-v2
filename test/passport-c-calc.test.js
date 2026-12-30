// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  availableYears,
  computeArtifactShowcase,
  computePassportMetrics,
  computeStreakSummary,
  computeTrophyLadders,
  computeWeeklyTonnageCurve,
  filterWorkoutsByScope,
  formatKpiNumber,
  ladderToMetal,
  METAL_TIERS,
  validWorkouts,
} from '../js/profile.view/passport-c.calc.js';
import { flag, LAB_FLAGS } from '../js/flags.js';
import { LAB_DICT } from '../js/locale.lab.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 20, 12, 0); // Sun 2026-12-20

const SAMPLE = [
  {
    id: 'w-2024',
    timestamp: Date.UTC(2024, 5, 10, 10, 0),
    tonnage: 9000,
    duration: 3600000,
    prs: [],
    exercises: [{ name: 'Bench Press', sets: [{ weight: 80, reps: 5, done: true }] }],
  },
  {
    id: 'w-2025-1',
    timestamp: Date.UTC(2025, 8, 12, 10, 0),
    tonnage: 12000,
    duration: 3600000,
    prs: [{ exercise: 'Bench Press', weight: 100, reps: 5 }],
    exercises: [{ name: 'Bench Press', sets: [{ weight: 100, reps: 5, done: true }] }],
  },
  {
    id: 'w-2026-1',
    timestamp: NOW - 16 * DAY,
    tonnage: 14000,
    duration: 4200000,
    prs: [],
    exercises: [{ name: 'Bench Press', sets: [{ weight: 110, reps: 3, done: true }] }],
  },
  {
    id: 'w-2026-2',
    timestamp: NOW - 14 * DAY,
    tonnage: 15500,
    duration: 4000000,
    prs: [{ exercise: 'Squat', weight: 140, reps: 3 }],
    exercises: [{ name: 'Squat', sets: [{ weight: 140, reps: 3, done: true }] }],
  },
  {
    id: 'w-2026-3',
    timestamp: NOW - 9 * DAY,
    tonnage: 16200,
    duration: 3900000,
    prs: [],
    exercises: [{ name: 'Bench Press', sets: [{ weight: 115, reps: 3, done: true }] }],
  },
  {
    id: 'w-2026-4',
    timestamp: NOW - 7 * DAY,
    tonnage: 13800,
    duration: 3600000,
    prs: [],
    exercises: [{ name: 'Squat', sets: [{ weight: 145, reps: 3, done: true }] }],
  },
  {
    id: 'w-2026-5',
    timestamp: NOW - 2 * DAY,
    tonnage: 17000,
    duration: 4500000,
    prs: [{ exercise: 'Bench Press', weight: 120, reps: 3 }],
    exercises: [{ name: 'Bench Press', sets: [{ weight: 120, reps: 3, done: true }] }],
  },
  {
    id: 'w-deleted',
    _deleted: true,
    timestamp: NOW - 1 * DAY,
    tonnage: 99999,
    duration: 99999,
  },
];

test('passport-c-plus flag: default OFF, placed at index 0 of LAB_FLAGS, full en/ru/el parity', () => {
  assert.equal(flag('passport-c-plus'), false);
  assert.equal(LAB_FLAGS[0], 'passport-c-plus');
  for (const lang of ['en', 'ru', 'el']) {
    assert.ok(LAB_DICT[lang]['lab.passport-c-plus'], `missing title for ${lang}`);
    assert.ok(LAB_DICT[lang]['lab.passport-c-plus_sub'], `missing subtitle for ${lang}`);
  }
});

test('validWorkouts filters _deleted and invalid timestamps', () => {
  const res = validWorkouts([...SAMPLE, null, { timestamp: NaN }, { timestamp: 0 }]);
  assert.equal(res.length, 7);
});

test('availableYears caps at 3 latest years descending after all', () => {
  assert.deepEqual(availableYears([]), ['all']);
  assert.deepEqual(availableYears(SAMPLE), ['all', 2026, 2025, 2024]);
  const extra = [...SAMPLE, { id: 'w-2023', timestamp: Date.UTC(2023, 3, 1) }];
  assert.deepEqual(availableYears(extra), ['all', 2026, 2025, 2024]);
});

test('filterWorkoutsByScope and computePassportMetrics split all vs year accurately', () => {
  assert.equal(filterWorkoutsByScope(SAMPLE, 'all').length, 7);
  assert.equal(filterWorkoutsByScope(SAMPLE, 2026).length, 5);
  assert.equal(filterWorkoutsByScope(SAMPLE, 2025).length, 1);

  const mAll = computePassportMetrics(SAMPLE, 'all', NOW, 82);
  assert.equal(mAll.workoutCount, 7);
  assert.equal(mAll.prCount, 3);
  assert.equal(mAll.pacePerWeek, null);
  assert.equal(mAll.crownExercise?.name, 'Bench Press');
  assert.equal(mAll.crownExercise?.weight, 120);
  assert.ok(mAll.crownExercise?.bwRatio && mAll.crownExercise.bwRatio > 1.4);

  const m2026 = computePassportMetrics(SAMPLE, 2026, NOW, 82);
  assert.equal(m2026.workoutCount, 5);
  assert.equal(m2026.prCount, 2);
  assert.ok(m2026.pacePerWeek !== null && m2026.pacePerWeek > 0);
  assert.equal(formatKpiNumber(15.94, 100), '15.9');
  assert.equal(formatKpiNumber(152.4, 100), '152');
});

test('computePassportMetrics handles cold-start empty workouts', () => {
  const empty = computePassportMetrics([], 'all', NOW, 80);
  assert.equal(empty.workoutCount, 0);
  assert.equal(empty.workoutsText, '0');
  assert.equal(empty.crownExercise, null);
});

test('computeWeeklyTonnageCurve computes Whoop corridor (p25-p75), median, and SVG geometry', () => {
  const empty = computeWeeklyTonnageCurve([], 'all', NOW);
  assert.equal(empty.hasData, false);
  assert.equal(empty.points.length, 0);

  const curve = computeWeeklyTonnageCurve(SAMPLE, 2026, NOW, 8);
  assert.equal(curve.hasData, true);
  assert.equal(curve.points.length, 8);
  assert.ok(curve.normLow > 0 && curve.normHigh >= curve.normLow);
  assert.ok(curve.median >= curve.normLow && curve.median <= curve.normHigh);
  assert.ok(curve.bandHeight >= 6);
  assert.ok(curve.polyline.includes(','));
  assert.ok(curve.areaPath.startsWith('M ') && curve.areaPath.endsWith(' Z'));
  assert.equal(curve.points[curve.points.length - 1].isLatest, true);
});

test('computeStreakSummary returns weekly streak, 7-day Mon..Sun rhythm, and pause cue', () => {
  const s = computeStreakSummary(SAMPLE, NOW, 2);
  assert.equal(s.weeks, 2);
  assert.equal(s.thisWeekCount, 1);
  assert.equal(s.paused, true);
  assert.equal(s.filledSegments, 2);
  assert.equal(s.weekDays.length, 7);
  assert.equal(s.weekDays.filter(Boolean).length, 1);
  assert.equal(s.todayIndex, 6); // Sunday = 6 in Mon=0..Sun=6
});

test('ladderToMetal and computeArtifactShowcase map ladders strictly to 5 metals without PPL', () => {
  assert.deepEqual(ladderToMetal(null), { tier: 1, metal: 'graphite', segments: 0, locked: true });
  assert.deepEqual(
    ladderToMetal({ id: 'prs', value: 120, rungs: [10, 25, 50, 100], reached: 4, segs: [1, 1, 1, 1], next: null }),
    { tier: 5, metal: 'gold', segments: 3, locked: false },
  );
  const showcase = computeArtifactShowcase(SAMPLE, { bench: 130 }, { sex: 'm' }, { weight: 82 }, 32, NOW);
  assert.equal(showcase.length, 3);
  assert.deepEqual(
    showcase.map((a) => a.id),
    ['bamboo', 'plate', 'tonnage'],
  );
  for (const item of showcase) {
    assert.ok(METAL_TIERS.includes(item.metal));
  }
});

test('computeTrophyLadders returns exact 6 ladders with bench or dayStreak fallback', () => {
  const withBench = computeTrophyLadders(SAMPLE, { bench: 130 }, { sex: 'm' }, { weight: 82 }, 32, NOW);
  assert.equal(withBench.length, 6);
  assert.deepEqual(
    withBench.map((l) => l.id),
    ['weekStreak', 'bench', 'sessionTonnes', 'totalTonnes', 'workouts', 'prs'],
  );
  for (const item of withBench) {
    assert.ok(METAL_TIERS.includes(item.metal));
    assert.ok(item.fill >= 0 && item.fill <= 1);
    assert.ok(['bamboo', 'plate', 'tonnage'].includes(item.artifactKind));
  }

  const withoutBench = computeTrophyLadders(SAMPLE, {}, { sex: 'm' }, null, 32, NOW);
  assert.equal(withoutBench.length, 6);
  assert.deepEqual(
    withoutBench.map((l) => l.id),
    ['weekStreak', 'dayStreak', 'sessionTonnes', 'totalTonnes', 'workouts', 'prs'],
  );

  const cold = computeTrophyLadders([], {}, { sex: 'm' }, null, 30, NOW);
  assert.equal(cold.length, 6);
  for (const item of cold) {
    assert.equal(item.locked, true);
    assert.equal(item.metal, 'graphite');
    assert.equal(item.fill, 0);
  }
});

test('PR 2 navigation contract: #s-passport-trophies keeps nav:back and lazy CSS wiring', () => {
  const trophiesView = fs.readFileSync(path.join(REPO_ROOT, 'js', 'profile.view', 'passport-c-trophies.js'), 'utf8');
  const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(REPO_ROOT, 'js', 'app.js'), 'utf8');
  const lazyCss = fs.readFileSync(path.join(REPO_ROOT, 'js', 'shared', 'lazy-css.js'), 'utf8');
  const profile = fs.readFileSync(path.join(REPO_ROOT, 'js', 'profile.js'), 'utf8');

  assert.match(trophiesView, /data-action="nav:back"/, 'off-tab screen must carry nav:back');
  assert.match(html, /id="s-passport-trophies"/, 'index.html must declare #s-passport-trophies');
  assert.match(app, /Nav\.on\('s-passport-trophies'/, 'app.js must register Nav.on handler');
  assert.match(lazyCss, /'s-passport-trophies':\s*\['css\/profile\.css'\]/, 'lazy-css must load profile.css');
  assert.match(profile, /on\('pc:openTrophies'/, 'profile.js must delegate pc:openTrophies');
});
