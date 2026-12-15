// UX-2i (флаг gym-time, решение Gio 15.12: 1A 2A 3A): «Время в зале» на Stats.
// Корзины часов по окну stats-range; duration 0/не число и > 4 ч не входят ни в среднее, ни в сумму.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { gymTimeSummary, GYM_TIME_MAX_MS } = await import('../js/analytics.store.js');

// Среда 18.11.2026 14:00 локально; понедельник текущей недели — 16.11.
const NOW = new Date(2026, 10, 18, 14, 0, 0);
const at = (y, m, d, h = 12) => new Date(y, m, d, h).getTime();
const MIN = 60000;
const w = (ts, duration) => ({ timestamp: ts, duration });

describe('gymTimeSummary', () => {
  test('пустое окно: нули, без даты «с», корзины на месте', () => {
    const s = gymTimeSummary([], 3, NOW);
    assert.equal(s.buckets.length, 13);
    assert.equal(s.avgMs, 0);
    assert.equal(s.weekMs, 0);
    assert.equal(s.firstTimed, null);
    assert.equal(s.bestIndex, -1);
    assert.equal(s.normMs, null);
    assert.equal(s.untimed + s.overLong, 0);
  });

  test('0, не число и > 4 ч не входят, счёт отдельно; ровно 4 ч входит', () => {
    const s = gymTimeSummary(
      [
        w(at(2026, 10, 10), 60 * MIN),
        w(at(2026, 10, 11), 0),
        w(at(2026, 10, 12), undefined),
        w(at(2026, 10, 13), 'x'),
        w(at(2026, 10, 14), GYM_TIME_MAX_MS + 1),
        w(at(2026, 10, 15), GYM_TIME_MAX_MS),
      ],
      1,
      NOW
    );
    assert.equal(s.untimed, 3);
    assert.equal(s.overLong, 1);
    assert.equal(s.avgMs, (60 * MIN + GYM_TIME_MAX_MS) / 2);
    const sum = s.buckets.reduce((a, b) => a + b.tonnage, 0);
    assert.equal(sum, 60 * MIN + GYM_TIME_MAX_MS);
  });

  test('недели на 1/3 мес, месяцы на 6/12; часы в своей корзине', () => {
    const list = [w(at(2026, 10, 17), 90 * MIN), w(at(2026, 9, 5), 30 * MIN)];
    const wk = gymTimeSummary(list, 3, NOW);
    assert.equal(wk.buckets.at(-1).start, at(2026, 10, 16, 0));
    assert.equal(wk.buckets.at(-1).tonnage, 90 * MIN);
    const mo = gymTimeSummary(list, 6, NOW);
    assert.equal(mo.buckets.length, 6);
    assert.equal(mo.buckets.at(-1).start, at(2026, 10, 1, 0));
    assert.equal(mo.buckets.at(-1).tonnage, 90 * MIN);
    assert.equal(mo.buckets.at(-2).tonnage, 30 * MIN);
    assert.equal(gymTimeSummary(list, 12, NOW).buckets.length, 12);
    // Текущая корзина неполная — в лучшую не входит
    assert.equal(mo.bestIndex, 4);
  });

  test('дата «с» — первая тренировка с временем, даже вне окна; импорт без времени не сдвигает её', () => {
    const s = gymTimeSummary(
      [w(at(2025, 0, 2), 0), w(at(2025, 2, 3), 50 * MIN), w(at(2026, 10, 17), 60 * MIN)],
      1,
      NOW
    );
    assert.equal(s.firstTimed, at(2025, 2, 3));
    assert.equal(s.untimed, 0); // старый импорт вне окна в счёт окна не попадает
  });

  test('«в неделю» = сумма / недели от начала окна до сейчас (или от первой с временем)', () => {
    const s = gymTimeSummary([w(at(2026, 10, 17), 120 * MIN)], 3, NOW);
    // Первая тренировка с временем — 17.11, позже начала окна: делитель не меньше одной недели
    assert.equal(s.weekMs, 120 * MIN);
    const old = gymTimeSummary([w(at(2026, 5, 1), 60 * MIN), w(at(2026, 10, 17), 120 * MIN)], 1, NOW);
    const weeks = (NOW.getTime() - old.buckets[0].start) / (7 * 86400000);
    assert.ok(Math.abs(old.weekMs - (120 * MIN) / weeks) < 1);
  });
});

describe('проводка', () => {
  const src = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
  test('флаг gym-time по умолчанию OFF и есть в Лаборатории', () => {
    assert.match(src('flags.js'), /'gym-time': false,/);
    assert.match(src('flags.js'), /^\s*'gym-time',\s*$/m);
    assert.equal(src('locale.lab.js').match(/'lab\.gym-time'/g)?.length, 3);
  });
  test('карточка только под флагом, сегмент перерисовывает и её', () => {
    assert.match(src('analytics.view.js'), /flag\('gym-time'\) \? gymTimeCardHtml\(rangeSegHtml\(\)\) : ''/);
    assert.match(src('analytics.range.js'), /renderGymTime\(workouts, months\)/);
  });
});
