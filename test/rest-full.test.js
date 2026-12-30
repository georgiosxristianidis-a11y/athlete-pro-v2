/** REST-FULL v2: арифметика экрана отдыха, FLIP-морф, fling, дыхание 4-2-6, флаги и подписи. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fmtRest,
  restPhase,
  litTicks,
  ranOut,
  breathPhase,
  islandMorphFromRects,
  shouldDismissSwipe,
  swipeDragTransform,
} from '../js/shared/rest-full-math.js';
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

test('дыхательный цикл 4–2–6 периодичен и точно делит фазы', () => {
  assert.deepEqual(breathPhase(0), { phase: 'inhale', rem: 4 });
  assert.deepEqual(breathPhase(3.1), { phase: 'inhale', rem: 1 });
  assert.deepEqual(breathPhase(4), { phase: 'hold', rem: 2 });
  assert.deepEqual(breathPhase(5.5), { phase: 'hold', rem: 1 });
  assert.deepEqual(breathPhase(6), { phase: 'exhale', rem: 6 });
  assert.deepEqual(breathPhase(11.2), { phase: 'exhale', rem: 1 });
  assert.deepEqual(breathPhase(12), { phase: 'inhale', rem: 4 });
});

test('FLIP-морф от Динамического Острова даёт смещение вверх и безопасный масштаб', () => {
  const island = { left: 100, top: 12, width: 160, height: 36 };
  const host = { left: 0, top: 0, width: 360, height: 740 };
  const m = islandMorphFromRects(island, host);
  assert.ok(m);
  assert.equal(m.dx, 0);
  assert.equal(m.dy, -340);
  assert.ok(m.sx >= 0.18 && m.sx <= 0.85);
  assert.ok(m.sy >= 0.18 && m.sy <= 0.85);
  assert.equal(islandMorphFromRects(null, host), null);
  assert.equal(islandMorphFromRects({ left: 0, top: 0, width: 0, height: 0 }, host), null);
});

test('свайп закрывается и по дистанции (≥80px), и по быстрому броску (fling)', () => {
  assert.equal(shouldDismissSwipe(80, 0.1), true);
  assert.equal(shouldDismissSwipe(30, 0.7), true);
  assert.equal(shouldDismissSwipe(30, 0.2), false);
  assert.equal(shouldDismissSwipe(12, 1.2), false); // меньше минимального хода
  const drag = swipeDragTransform(120, 740);
  assert.ok(drag.ty > 0 && drag.ty < 120);
  assert.ok(drag.scale < 1 && drag.scale >= 0.86);
});

test('rest-fullscreen ON, auto и v2 OFF; все в Лаборатории, подписи en/ru/el', () => {
  for (const f of ['rest-fullscreen', 'rest-fullscreen-auto', 'rest-fullscreen-v2']) {
    assert.equal(allFlags()[f], f === 'rest-fullscreen', f);
    assert.ok(LAB_FLAGS.includes(f));
    for (const l of ['en', 'ru', 'el']) assert.ok(LAB_DICT[l][`lab.${f}`] && LAB_DICT[l][`lab.${f}_sub`]);
  }
});
