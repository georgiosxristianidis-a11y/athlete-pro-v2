/**
 * PERF-9d — Athlete Room и usage.js не делят канал с онбордингом до его LCP.
 *
 * Граф 29.11 (docs/handoff/HANDOFF_perf_lhci.md): на первом визите из
 * idle-defer без гейта стартовали athlete-room.js + 7 транзитивов +
 * integrity.js (≈31 KiB gz) и usage.js (≈6 KiB). dashboard.js и
 * workout.store.js — статические импорты app.js, их вынос ломает бут: не здесь.
 *
 * Гард держит:
 *  1. флаг объявлен, дефолт ON с 1.27.255 (был OFF в 1.27.253);
 *  2. Athlete Room и usage.js стартуют через гейт, без флага — напрямую;
 *  3. гейт снимается теми же точками, что PERF-9c (_releaseChrome оборачивается);
 *  4. оба вне статического бут-графа (modulepreload) и не импортируются
 *     статически из app.js.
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

test('PERF-9d: флаг onboarding-defer-room объявлен, дефолт ON (1.27.255)', async () => {
  const { DEFAULTS } = await import('../js/flags.js').catch(() => ({ DEFAULTS: null }));
  const src = stripComments(read('js/flags.js'));
  if (DEFAULTS) assert.equal(DEFAULTS['onboarding-defer-room'], true);
  assert.match(src, /'onboarding-defer-room':\s*true/);
});

test('PERF-9d: гейт снимается тем же _releaseChrome, что и PERF-9c', () => {
  const gate = app.slice(app.indexOf('const _roomGate'), app.indexOf('const _afterRoomGate'));
  assert.ok(gate.length > 0, '_roomGate объявлен до _afterRoomGate');
  assert.match(gate, /flag\('onboarding-defer-room'\)/);
  assert.match(gate, /const prev = _releaseChrome;/, 'оборачивает прежний release');
  assert.match(gate, /prev\?\.\(\);\s*r\(undefined\);/, 'снимает оба гейта');
  assert.ok(app.indexOf('const _chromeGate') < app.indexOf('const _roomGate'), 'после гейта PERF-9c');
  assert.match(app, /const _afterRoomGate = \(fn\) => \(_roomGate \? _roomGate\.then\(fn\) : fn\(\)\);/);
});

test('PERF-9d: Athlete Room и usage.js из defer — только через гейт', () => {
  const defer = app.slice(app.indexOf('defer(() => {'), app.indexOf('const { needsOnboarding'));
  const ar = defer.indexOf('_loadAthleteRoom()');
  const us = defer.indexOf("import('./usage.js')");
  assert.ok(ar > 0 && us > 0, 'оба вызова в defer');
  for (const [name, at] of [
    ['athlete-room', ar],
    ['usage', us],
  ]) {
    const before = defer.slice(0, at);
    const open = before.lastIndexOf('_afterRoomGate(() => {');
    assert.ok(open >= 0, `${name} не обёрнут в _afterRoomGate`);
    assert.ok(!before.slice(open).includes('});'), `${name} вне блока _afterRoomGate`);
  }
});

test('PERF-9d: Athlete Room и usage.js вне статического бут-графа', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  for (const f of [
    'js/shared/athlete-room.js',
    'js/usage.js',
    'js/shared/integrity.js',
    'js/shared/badge-ladders.js',
    'js/shared/avatar-ring.js',
  ]) {
    assert.ok(!html.includes(`href="${f}"`), `${f} в modulepreload`);
  }
  assert.ok(!/^import[^;]*'\.\/(usage|shared\/athlete-room)\.js'/m.test(app), 'статический импорт');
});
