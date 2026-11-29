/**
 * Гард VER-1: ветка, которая правит продуктовый код, обязана нести бамп версии.
 *
 * Факт, ради которого заведён (разбор 2026-08-29): 27–28.08 в main уехали шесть
 * PR подряд — #271 (ИИ-статус), #272 (i18n), #273 (онбординг), #274 (счётчик),
 * #275 (WebKit), #276 (бэкап) — и ни один не тронул `js/version.js`. Прод
 * показывал 1.27.77 на коде шести карточек. Цена не косметическая: `npm run
 * smoke:prod` сверяет ровно этот номер, то есть на шести релизах подряд он
 * переставал отличать доехавший релиз от застрявшего, оставаясь зелёным.
 *
 * Почему существующих проверок не хватило: `version-sync.test.js` сверяет три
 * места между собой, а согласованными они остаются и когда номер не менялся
 * вовсе — вопрос «а менялся ли» он не задаёт по построению. Правило о бампе
 * жило только текстом в CLAUDE.md § Rules, то есть было промптом, а не гейтом.
 *
 * Сравнивается не «есть ли version.js в диффе», а сам номер против базы PR:
 * одинаковый бамп в стопке веток схлопывается при ребейзе БЕЗ конфликта, и
 * проверка по диффу зеленела бы там, где в прод уезжает старый номер.
 *
 * База — origin/main, а в стопке PR та ветка, на которую он открыт
 * (`GITHUB_BASE_REF` в CI, `GUARD_BASE_REF` локально): второй этаж стопки несёт
 * коммиты первого, и жёстко прибитый к main гард требовал бы бампа за чужую работу.
 *
 * Осознанный обход: VERSION_BUMP_OK=1 npm test.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { branchScope, fileAtRef } from '../scripts/branch-scope.mjs';
import {
  VERSION_FILE,
  compareVersions,
  isProduct,
  judgeVersion,
  parseVersion,
} from '../scripts/version-bump-core.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('версия: разбор номера и порядок версий', () => {
  assert.equal(parseVersion("export const VERSION = '1.27.78';"), '1.27.78');
  assert.equal(parseVersion('﻿export const VERSION = \'1.2.3\';'), '1.2.3', 'BOM не должен мешать');
  assert.equal(parseVersion('const VERSION = 1;'), null);

  assert.equal(compareVersions('1.27.78', '1.27.77'), 1);
  assert.equal(compareVersions('1.27.77', '1.27.77'), 0);
  assert.equal(compareVersions('1.27.77', '1.28.0'), -1, 'минор старше патча');
  assert.equal(compareVersions('2.0.0', '1.99.99'), 1);
  assert.equal(compareVersions('1.27', '1.27.77'), null, 'не x.y.z — порядок неизвестен');
});

test('версия: список продуктовых путей', () => {
  assert.equal(isProduct('js/app.js'), true);
  assert.equal(isProduct('css/base.css'), true);
  assert.equal(isProduct('js/version.js'), false, 'сам файл версии бампа не требует');
  assert.equal(isProduct('test/backup.test.js'), false);
  assert.equal(isProduct('sw.js'), false, 'генерируемое из js/ — не повод для второго бампа');
  assert.equal(isProduct('docs/RULES.md'), false);
});

test('версия: продуктовая правка несёт бамп относительно базы PR', (t) => {
  if (process.env.VERSION_BUMP_OK === '1') {
    t.diagnostic('VER-1 отключён через VERSION_BUMP_OK=1');
    return;
  }

  const scope = branchScope({ cwd: REPO_ROOT });
  if ('skip' in scope) {
    t.diagnostic(`VER-1 пропущен: ${scope.skip}`);
    return;
  }

  const product = scope.paths.filter(isProduct).sort();
  if (product.length === 0) {
    t.diagnostic('VER-1: продуктового кода в ветке нет — бамп не требуется');
    return;
  }

  const mine = parseVersion(readFileSync(path.join(REPO_ROOT, VERSION_FILE), 'utf8'));
  const base = parseVersion(fileAtRef(scope.ref, VERSION_FILE, { cwd: REPO_ROOT }) ?? '');

  assert.ok(mine, `не удалось прочитать VERSION из ${VERSION_FILE}`);
  if (!base) {
    t.diagnostic(`VER-1 пропущен: ${VERSION_FILE} не читается на ${scope.ref}`);
    return;
  }

  // Вердикт выносит общее ядро: тот же код гоняют pre-push и premerge-check.
  const verdict = judgeVersion({ mine, base, product, baseRef: scope.ref });
  assert.equal(verdict.status, 'pass', verdict.message);
});

test('версия: вердикт ядра — равна и ниже базы красные, выше зелёная, без продукта пропуск', () => {
  const product = ['js/app.js'];
  const j = (mine, base, p = product) => judgeVersion({ mine, base, product: p, baseRef: 'origin/main' });
  assert.equal(j('1.27.251', '1.27.250').status, 'pass');
  assert.equal(j('1.27.250', '1.27.250').status, 'fail', 'равна базе');
  assert.match(j('1.27.250', '1.27.250').message, /та же/);
  assert.equal(j('1.27.249', '1.27.250').status, 'fail', 'ниже базы');
  assert.match(j('1.27.249', '1.27.250').message, /НИЖЕ/);
  assert.equal(j(null, '1.27.250').status, 'fail', 'версия ветки не читается');
  assert.equal(j('1.27.250', '1.27.250', []).status, 'skip', 'без продуктового кода бамп не нужен');
  assert.equal(j('1.27.250', null).status, 'skip', 'нет базы — сравнивать не с чем');
});
