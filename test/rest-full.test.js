/** REST-FULL: арифметика экрана отдыха, флаги OFF, подписи на трёх языках. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtRest, restPhase, litTicks, ranOut } from '../js/shared/rest-full-math.js';
import { allFlags, LAB_FLAGS } from '../js/flags.js';
import { LAB_DICT } from '../js/locale.lab.js';

test('формат, фазы и доля рисок', () => {
  assert.equal(fmtRest(65), '1:05');
  assert.deepEqual([11, 10, 1, 0].map(restPhase), ['rest', 'last', 'last', 'over']);
  assert.deepEqual([90, 45, 1, 0].map((s) => litTicks(s, 90)), [60, 30, 1, 0]);
});

test('ноль и пропуск различаются по времени конца, не по последнему тику', () => {
  assert.equal(ranOut(1, 10_000, 10_250), true); // резервный таймер обогнал тик 0
  assert.equal(ranOut(30, 40_000, 10_000), false);
});

test('оба флага OFF, в Лаборатории, подписи en/ru/el', () => {
  for (const f of ['rest-fullscreen', 'rest-fullscreen-auto']) {
    assert.equal(allFlags()[f], false);
    assert.ok(LAB_FLAGS.includes(f));
    for (const l of ['en', 'ru', 'el']) assert.ok(LAB_DICT[l][`lab.${f}`] && LAB_DICT[l][`lab.${f}_sub`]);
  }
});
