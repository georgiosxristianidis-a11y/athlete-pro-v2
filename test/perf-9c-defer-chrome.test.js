/**
 * PERF-9c — остров и FAB панды не делят канал с онбордингом до его LCP.
 *
 * Замер 29.11 (docs/handoff/HANDOFF_perf_lhci.md): на первом визите
 * dynamic-island.js/.css, claude.view.js (+panda-mood.js), claude.css
 * стартовали из idle-defer ДО LCP онбординга. За флагом
 * 'onboarding-defer-chrome' (ON с 1.27.252) их запуск ждёт гейт, который снимает шаг
 * онбординга.
 *
 * Гард держит:
 *  1. флаг объявлен и по умолчанию OFF (Strangler-Fig);
 *  2. остров и FAB стартуют через гейт, когда он есть, и напрямую без него;
 *  3. гейт снимается и без онбординга (возвращающийся), и после него
 *     (finally — не виснет при ошибке), страховка по таймеру есть;
 *  4. гейт ждёт LCP-запись, а не голый rAF: rAF+setTimeout срабатывает до
 *     presentation кадра — запросы уходили за 3 мс до LCP (замер 29.11);
 *  5. порядок needsOnboarding → Dashboard.load не тронут;
 *  6. остров и FAB не вернулись в статический бут-граф (modulepreload).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const app = stripComments(read('js/app.js'));

test('PERF-9c: флаг onboarding-defer-chrome объявлен, дефолт ON (1.27.252)', async () => {
  const { DEFAULTS } = await import('../js/flags.js').catch(() => ({ DEFAULTS: null }));
  const src = stripComments(read('js/flags.js'));
  if (DEFAULTS) assert.equal(DEFAULTS['onboarding-defer-chrome'], true);
  assert.match(src, /'onboarding-defer-chrome':\s*true/);
});

test('PERF-9c: остров и FAB стартуют через гейт, без флага — напрямую', () => {
  assert.match(app, /const _chromeGate = flag\('onboarding-defer-chrome'\)/);
  const start = app.slice(app.indexOf('const startChrome'), app.indexOf('else startChrome();'));
  assert.ok(start.includes('_loadIsland()'), 'остров внутри startChrome');
  assert.ok(start.includes("import('./claude.view.js')"), 'FAB внутри startChrome');
  assert.ok(start.includes("ensureCss('css/claude.css')"), 'claude.css внутри startChrome');
  assert.match(app, /if \(_chromeGate\) _chromeGate\.then\(startChrome\);\s*else startChrome\(\);/);
  // вне startChrome остров/FAB из defer не грузятся
  const outside = app.replace(start, '');
  assert.ok(!outside.includes("import('./claude.view.js')"), 'второй путь загрузки FAB');
});

test('PERF-9c: гейт снимается всегда — с онбордингом, без него и при ошибке', () => {
  const ob = app.slice(app.indexOf('const { needsOnboarding, showOnboarding }'));
  const step = ob.slice(0, ob.indexOf('ap-active-session'));
  assert.match(step, /finally\s*\{\s*_releaseChrome\?\.\(\);\s*\}/, 'finally после showOnboarding');
  assert.ok(/\}\s*_releaseChrome\?\.\(\);/.test(step), 'снятие для возвращающегося');
  assert.ok(step.indexOf('needsOnboarding()') < step.indexOf('_releaseChrome'), 'needsOnboarding раньше');
  const paint = app.slice(app.indexOf('function _afterOverlayPaint'), app.indexOf('function _afterOverlayPaint') + 1500);
  assert.match(paint, /setTimeout\(done, 3000\)/, 'страховка 3 с');
});

test('PERF-9c: гейт ждёт LCP-запись внутри оверлея, rAF — только фолбэк', () => {
  const paint = app.slice(app.indexOf('function _afterOverlayPaint'), app.indexOf('function _afterOverlayPaint') + 1500);
  assert.match(paint, /largest-contentful-paint/);
  assert.match(paint, /closest\?\.\('#onboarding-overlay'\)/);
  assert.ok(
    paint.indexOf('largest-contentful-paint') < paint.indexOf('requestAnimationFrame'),
    'LCP-путь проверяется раньше rAF-фолбэка'
  );
});

test('PERF-9c: needsOnboarding → Dashboard.load — порядок цел', () => {
  const a = app.indexOf('await needsOnboarding()');
  const b = app.indexOf('Dashboard.load();');
  assert.ok(a > 0 && b > a);
});

test('PERF-9c: остров и FAB вне статического бут-графа', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  for (const f of ['js/shared/dynamic-island.js', 'js/claude.view.js', 'js/shared/panda-mood.js']) {
    assert.ok(!html.includes(`href="${f}"`), `${f} в modulepreload`);
  }
  for (const f of ['css/dynamic-island.css', 'css/claude.css']) {
    assert.ok(!new RegExp(`<link[^>]+rel="stylesheet"[^>]+${f}`).test(html), `${f} блокирующим`);
  }
});
