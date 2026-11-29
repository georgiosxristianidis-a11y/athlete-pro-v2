/**
 * PERF-0b — вердикт стенда в `scripts/lighthouse.js`.
 *
 * 29.11 утренний замер дал TBT 144/839/355 мс против 4–66 неделей раньше; разбор
 * (PR #711) показал шум машины (bench 1250–1944), не код. Чтобы перемер не упирался
 * снова в «шум или код», скрипт сам говорит, можно ли верить стенду: медиана
 * benchmarkIndex < 2500 или разброс TBT > 100 мс → «стенд шумит».
 *
 * Фикстуры — живые числа из `docs/handoff/HANDOFF_perf_lhci.md` (замеры 29.11).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  median, extractRun, summarizeRuns, formatSummary, argValue,
  NOISE_BENCH_MIN, NOISE_TBT_SPREAD_MAX,
} from '../scripts/lighthouse.js';

const run = (performance, lcp, tbt, bench) =>
  ({ performance, accessibility: 100, 'best-practices': 100, seo: 100, lcp, tbt, bench });

test('пороги — из рекомендации хендоффа', () => {
  assert.equal(NOISE_BENCH_MIN, 2500);
  assert.equal(NOISE_TBT_SPREAD_MAX, 100);
});

test('median: нечётный, чётный, пустой, null выкидывается', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([null, 5, undefined, NaN]), 5);
});

test('тихий стенд: прод 29.11, bench ≥2500, TBT 14–52 → не шумит', () => {
  const runs = [
    run(97, 2400, 14, 2810), run(97, 2450, 36, 2700), run(97, 2420, 52, 2650),
    run(97, 2380, 30, 2600), run(97, 2410, 41, 2550),
  ];
  const s = summarizeRuns(runs);
  assert.equal(s.noisy, false, s.reasons.join('; '));
  assert.deepEqual(s.reasons, []);
  assert.equal(s.median.tbt, 36);
  assert.equal(s.median.performance, 97);
  assert.equal(s.median.bench, 2650);
  assert.equal(s.tbtSpread, 38);
  assert.match(formatSummary(runs, s), /стенд тихий/);
});

test('низкий bench: утро 29.11, bench 1250–1944 → шумит по bench', () => {
  const runs = [
    run(77, 3000, 120, 1721), run(92, 2840, 150, 1944), run(86, 3040, 160, 1470),
    run(89, 2990, 130, 1310), run(82, 3010, 140, 1250),
  ];
  const s = summarizeRuns(runs);
  assert.equal(s.noisy, true);
  assert.equal(s.reasons.length, 1, 'разброс TBT 40 мс — причина только bench');
  assert.match(s.reasons[0], /benchmarkIndex 1470 < 2500/);
  assert.match(formatSummary(runs, s), /СТЕНД ШУМИТ/);
});

test('разброс TBT при хорошем bench: 41/44/214 → шумит по разбросу', () => {
  const runs = [
    run(88, 2900, 41, 2810), run(96, 2800, 44, 2700), run(92, 2850, 214, 2510),
    run(95, 2820, 40, 2600), run(94, 2830, 46, 2650),
  ];
  const s = summarizeRuns(runs);
  assert.equal(s.noisy, true);
  assert.equal(s.reasons.length, 1);
  assert.match(s.reasons[0], /разброс TBT 174 мс > 100 мс/);
  assert.equal(s.median.tbt, 44, 'медиана гасит выброс, но вердикт честно о нём говорит');
});

test('обе причины сразу и граничные значения', () => {
  const both = summarizeRuns([run(77, 3000, 673, 1721), run(92, 2840, 202, 1944), run(86, 3040, 343, 1470)]);
  assert.equal(both.reasons.length, 2);
  // ровно на пороге — не шум (bench >= 2500, разброс <= 100)
  const edge = summarizeRuns([run(97, 2400, 0, 2500), run(97, 2400, 100, 2500)]);
  assert.equal(edge.noisy, false, edge.reasons.join('; '));
});

test('bench нет в отчётах → шумит, стенд не проверить', () => {
  const s = summarizeRuns([run(97, 2400, 20, null), run(97, 2400, 30, null)]);
  assert.equal(s.noisy, true);
  assert.match(s.reasons[0], /benchmarkIndex нет/);
});

test('extractRun берёт benchmarkIndex из lhr.environment', () => {
  const lhr = {
    categories: { performance: { score: 0.97 }, accessibility: { score: 1 }, 'best-practices': { score: 1 }, seo: { score: 1 } },
    audits: { 'largest-contentful-paint': { numericValue: 2412.3 }, 'total-blocking-time': { numericValue: 36 } },
    environment: { benchmarkIndex: 2650.5 },
  };
  assert.deepEqual(extractRun(lhr), {
    performance: 97, accessibility: 100, 'best-practices': 100, seo: 100,
    lcp: 2412.3, tbt: 36, bench: 2650.5,
  });
  assert.equal(extractRun({}).bench, null);
});

test('argValue: --url=a=b не режется на втором =', () => {
  assert.equal(argValue(['node', 's', '--url=https://x.app/?a=b'], '--url'), 'https://x.app/?a=b');
  assert.equal(argValue(['node', 's', '--url', 'https://x.app'], '--url'), 'https://x.app');
  assert.equal(argValue(['node', 's'], '--url'), null);
});
