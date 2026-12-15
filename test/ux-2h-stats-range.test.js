// UX-2h (флаг stats-range, решение Gio 15.12: 1A 2A 3A): окно графиков Stats 1/3/6/12 мес.
// Объём — недели для 1/3 мес, календарные месяцы для 6/12; индекс силы — тот же шаг, 100 в начале окна.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const {
  RANGE_MONTHS,
  parseRangeMonths,
  rangeStep,
  calendarMonths,
  rangeBuckets,
  rangeSince,
  loadRangePref,
  saveRangePref,
} = await import('../js/analytics.store.js');
const { buildIndexSeries, strengthIndexPlot } = await import('../js/analytics.strength-curves.js');

// Среда 18.11.2026 14:00 локально; понедельник текущей недели — 16.11.
const NOW = new Date(2026, 10, 18, 14, 0, 0);
const at = (y, m, d, h = 12) => new Date(y, m, d, h).getTime();

describe('окно и шаг', () => {
  test('допустимы ровно 1/3/6/12, битое хранилище → 3', () => {
    assert.deepEqual(RANGE_MONTHS, [1, 3, 6, 12]);
    for (const bad of [null, '', 'abc', 2, 24, '0']) assert.equal(parseRangeMonths(bad), 3);
    assert.equal(parseRangeMonths('12'), 12);
  });
  test('недели для 1/3 мес, месяцы для 6/12', () => {
    assert.equal(rangeStep(1), 'week');
    assert.equal(rangeStep(3), 'week');
    assert.equal(rangeStep(6), 'month');
    assert.equal(rangeStep(12), 'month');
  });
  test('выбор переживает перезагрузку', () => {
    saveRangePref(12);
    assert.equal(loadRangePref(), 12);
    saveRangePref(7);
    assert.equal(loadRangePref(), 3);
  });
});

describe('rangeBuckets — корзины графика объёма', () => {
  test('1 мес → 5 недель, 3 мес → 13 недель, последняя текущая и неполная', () => {
    for (const [m, n] of [
      [1, 5],
      [3, 13],
    ]) {
      const b = rangeBuckets([], m, NOW);
      assert.equal(b.length, n);
      assert.equal(b.at(-1).start, at(2026, 10, 16, 0));
      assert.equal(b.at(-1).partial, true);
      assert.equal(b.filter((x) => x.partial).length, 1);
    }
  });
  test('6/12 мес → календарные месяцы с 1-го числа', () => {
    const b = rangeBuckets([], 12, NOW);
    assert.equal(b.length, 12);
    assert.equal(b[0].start, at(2025, 11, 1, 0));
    assert.equal(b.at(-1).start, at(2026, 10, 1, 0));
    assert.equal(b.at(-1).end, at(2026, 11, 1, 0));
    assert.equal(rangeBuckets([], 6, NOW)[0].start, at(2026, 5, 1, 0));
  });
  test('тоннаж ложится в свой месяц, граница 1-го числа 00:00', () => {
    const w = [
      { timestamp: at(2026, 9, 31, 23), tonnage: 100 },
      { timestamp: at(2026, 10, 1, 0), tonnage: 50 },
      { timestamp: at(2026, 4, 31, 12), tonnage: 999 }, // раньше окна 6 мес
    ];
    const b = calendarMonths(w, 6, NOW);
    assert.equal(b.at(-2).tonnage, 100);
    assert.equal(b.at(-1).tonnage, 50);
    assert.equal(b.reduce((s, x) => s + x.tonnage, 0), 150);
  });
  test('rangeSince совпадает с началом первой корзины', () => {
    for (const m of RANGE_MONTHS) assert.equal(rangeSince(m, NOW), rangeBuckets([], m, NOW)[0].start);
  });
});

describe('индекс силы в окне', () => {
  const one = (weight) => [{ weight, reps: 1, done: true }];
  const lift = (ts, weight) => ({ type: 'push', timestamp: ts, tonnage: 0, exercises: [{ name: 'Bench Press', sets: one(weight) }] });
  const history = [
    lift(at(2026, 0, 10), 80),
    lift(at(2026, 9, 5), 100),
    lift(at(2026, 10, 3), 105),
    lift(at(2026, 10, 10), 110),
  ];

  test('без опций — побитно прежний месячный ряд', () => {
    assert.deepEqual(buildIndexSeries(history), buildIndexSeries(history, {}));
    assert.equal(buildIndexSeries(history).idx.length, 3);
  });
  test('окно отсекает старое: индекс 100 в начале окна, а не с января', () => {
    const { idx } = buildIndexSeries(history, { step: 'week', since: rangeSince(3, NOW) });
    assert.equal(idx.length, 3);
    assert.equal(idx[0], 1);
    assert.equal(Math.round(idx.at(-1) * 100), 110);
  });
  test('недельный шаг: две недели ноября — две точки, середина недели', () => {
    const { months } = buildIndexSeries(history, { step: 'week', since: rangeSince(1, NOW) });
    assert.equal(months.length, 2);
    assert.equal(new Date(months[0] - 3.5 * 86400000).getDay(), 1); // понедельник
  });
  test('одна точка в окне — графика нет (лист показывает подсказку)', () => {
    assert.equal(strengthIndexPlot([lift(at(2026, 10, 10), 110)], { step: 'week', since: 0 }), null);
  });
  test('ось недельного листа подписана датой понедельника, не месяцем', () => {
    const plot = strengthIndexPlot(history, { step: 'week', since: rangeSince(3, NOW) });
    assert.ok(plot);
    assert.match(plot.html, /<span>\d{1,2}\.\d{2}<\/span>/);
  });
});

describe('проводка за флагом', () => {
  const view = readFileSync(new URL('../js/analytics.view.js', import.meta.url), 'utf8');
  const flags = readFileSync(new URL('../js/flags.js', import.meta.url), 'utf8');
  test('флаг stats-range OFF по умолчанию и есть в Лаборатории', () => {
    assert.match(flags, /'stats-range': false/);
    assert.match(flags, /^\s*'stats-range',$/m);
  });
  test('OFF — прежние ветки weekly-calendar и легаси не тронуты', () => {
    // UX-2i: цепочка переехала в drawRange (analytics.range.js), легаси-график — во вью, когда та вернула false
    const range = readFileSync(new URL('../js/analytics.range.js', import.meta.url), 'utf8');
    assert.match(range, /else if \(flag\('weekly-calendar'\)\) renderWeeklyCalendar\(workouts\);\r?\n\s*else return false;/);
    assert.match(view, /if \(!drawRange\(workouts\)\) _renderVolumeChart\(workouts, await fetchWeeklyTrend\(10\)\)/);
  });
  test('окно живёт в analytics.range.js, вью держит только вызовы', () => {
    assert.match(view, /from '\.\/analytics\.range\.js'/);
    assert.doesNotMatch(view, /let _rangeMonths/);
  });
});
