// PPL-CAPSULE (вариант A, решение Gio 17.12): лидер и порог «ровного баланса».
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { pplCapsuleModel, BALANCED_PP, capsuleSpans } = await import('../js/shared/ppl-capsule.js');

describe('PPL-CAPSULE: модель гейджа', () => {
  test('явный лидер — не ровный баланс', () => {
    const m = pplCapsuleModel({ push: 5200, pull: 4100, legs: 3100 });
    assert.equal(m.lead, 'push');
    assert.equal(m.balanced, false);
    assert.equal(m.total, 12400);
  });

  test(`разрыв меньше ${BALANCED_PP} п.п. — ровный баланс`, () => {
    const m = pplCapsuleModel({ push: 340, pull: 330, legs: 330 });
    assert.equal(m.balanced, true);
  });

  test('лидер не первый по порядку', () => {
    const m = pplCapsuleModel({ push: 100, pull: 100, legs: 800 });
    assert.equal(m.lead, 'legs');
    assert.equal(m.balanced, false);
  });

  test('ноль и мусор — без лидера, без NaN', () => {
    const m = pplCapsuleModel({ push: 0, pull: -5, legs: Number.NaN });
    assert.equal(m.total, 0);
    assert.equal(m.lead, null);
    assert.equal(m.balanced, true);
    assert.ok(m.pct.every((p) => p === 0));
  });
});

describe('PPL-CAPSULE: длины сегментов', () => {
  test('пропорциональны долям, сумма = дуга', () => {
    const s = capsuleSpans([0.42, 0.33, 0.25], 132, 20);
    assert.ok(Math.abs(s[0] / s[2] - 0.42 / 0.25) < 1e-9);
    assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) - 132) < 1e-9);
  });
  test('крошечная доля дотянута до капсулы, сумма сохранена', () => {
    const s = capsuleSpans([0.9, 0.08, 0.02], 132, 20);
    assert.equal(s[2], 20);
    assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) - 132) < 1e-9);
  });
});

describe('PPL-CAPSULE: флаг', () => {
  const flags = readFileSync(new URL('../js/flags.js', import.meta.url), 'utf8');
  test('дефолт OFF и тумблер в Лаборатории', () => {
    assert.match(flags, /'ppl-capsule': false,/);
    assert.match(flags, /LAB_FLAGS[\s\S]*'ppl-capsule',/);
  });
  test('легаси-путь цел: OFF рендерит прежний полудонат', () => {
    const src = readFileSync(new URL('../js/shared/ppl-gauge.js', import.meta.url), 'utf8');
    assert.match(src, /if \(flag\('ppl-capsule'\)\) \{\s*import\('\.\/ppl-capsule\.js'\)/);
    assert.doesNotMatch(src, /^import .*ppl-capsule/m);
    assert.match(src, /class="ppl-g-track"/);
  });
});
