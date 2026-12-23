// CONTRAST-1: подписи экрана тренировки гасились opacity до 1.2–2.4:1.
// Приглушать их можно только токеном цвета.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../css/workout.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const LABELS = [
  'live-hero-unit', 'live-hero-chip', 'ex-num', 'exercise-meta', 'set-col-label',
  'set-col-btn', 'set-num', 'set-num-btn', 'set-done-summary', 'set-done',
  'add-set-btn', 'btn-add-live-ex', 'workout-block-name', 'log-sec-next',
  'ex-skipped', 'ex-no-db', 'core-empty', 'muscle-badge',
];

test('подписи логгера не гасятся opacity', () => {
  const bad = [];
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const opacity = body.match(/(?:^|;)\s*opacity\s*:\s*([\d.]+)/);
    if (!opacity || Number(opacity[1]) >= 1) continue;
    for (const sel of selectors.split(',')) {
      // Судим только по последнему звену: чьё именно свойство гасится.
      const last = sel.trim().split(/[\s>+~]+/).pop();
      const hit = LABELS.find((c) => new RegExp(`\\.${c}(?![\\w-])`).test(last));
      if (hit) bad.push(`${sel.trim()} → opacity ${opacity[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});
