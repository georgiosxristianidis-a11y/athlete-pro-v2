// @ts-check
/* «Счёт», вариант A (js/workout.view/ledger-duel.js): сколько делений, как быстро
   они заполняются и что разметка экранирует чужой текст. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PIPS, pipCount, stepMs, duelMarkup } from '../js/workout.view/ledger-duel.js';

test('pipCount: деление на подход, выше потолка — одна сплошная полоса', () => {
  assert.equal(pipCount(0), 0);
  assert.equal(pipCount(3), 3);
  assert.equal(pipCount(MAX_PIPS), MAX_PIPS);
  assert.equal(pipCount(MAX_PIPS + 1), 1);
});

test('stepMs: длинная тренировка не растягивает заполнение', () => {
  assert.equal(stepMs(3), 220, 'короткий счёт идёт обычным шагом');
  assert.ok(stepMs(MAX_PIPS) * MAX_PIPS <= 1800, 'весь счёт укладывается в бюджет');
  assert.ok(Number.isFinite(stepMs(0)), 'ноль делений не даёт деления на ноль');
});

test('duelMarkup: вердикт экранирован, число делений совпадает', () => {
  const html = duelMarkup(3, '<img src=x onerror=alert(1)>');
  assert.ok(!html.includes('<img'), 'сырая разметка не должна проходить');
  assert.ok(html.includes('&lt;img'));
  assert.equal((html.match(/class="summ-duel-pip"/g) || []).length, 3);
  assert.equal((duelMarkup(24, '').match(/class="summ-duel-pip"/g) || []).length, 1);
});
