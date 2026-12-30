/**
 * LAUNCH-7: e2e must run in WebKit as well as Chromium. The chromium project
 * stays; webkit is a second project, not a rename. CI must install both
 * browsers — a chromium-only Playwright cache is a silent miss.
 *
 * Reads files as text on purpose: importing playwright.config.js loads
 * `@playwright/test` into the unit runner and collides when local
 * node_modules drift from the lockfile.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pwConfig = readFileSync(path.join(ROOT, 'playwright.config.js'), 'utf8');
const ciYml = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');

test('LAUNCH-7: chromium project remains', () => {
  assert.match(pwConfig, /name:\s*'chromium'/);
  assert.match(pwConfig, /devices\['Pixel 7'\]/);
});

test('LAUNCH-7: webkit project exists alongside chromium', () => {
  assert.match(pwConfig, /name:\s*'webkit'/);
  assert.match(pwConfig, /devices\['iPhone 13'\]/);
});

test('LAUNCH-7: webkit is added, not a rename of chromium', () => {
  const chromium = [...pwConfig.matchAll(/name:\s*'chromium'/g)];
  const webkit = [...pwConfig.matchAll(/name:\s*'webkit'/g)];
  assert.equal(chromium.length, 1);
  assert.equal(webkit.length, 1);
});

test('LAUNCH-7: CI installs chromium and webkit, not chromium alone', () => {
  assert.match(ciYml, /playwright install --with-deps chromium webkit/);
  assert.match(ciYml, /playwright install-deps chromium webkit/);
  assert.equal(
    [...ciYml.matchAll(/playwright install --with-deps chromium(?! webkit)/g)].length,
    0,
    'chromium-only install would skip webkit on a fresh runner'
  );
});

test('LAUNCH-7: Playwright cache key names both browsers', () => {
  assert.match(ciYml, /chromium-webkit/);
});

// CI-CACHE (07.10): ключ от хеша всего локфайла бился каждым бампом версии
// приложения (`"version"` в package-lock.json) — каждый релизный PR качал
// браузеры заново, а без таймаута зависшая загрузка висела до 6 ч (дефолт
// GitHub). Комментарии YAML вырезаются: гард не должен зеленеть на тексте.
const ciCode = ciYml
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n');

/** Блок шага `- name: <name>` до следующего шага. */
function stepBlock(name) {
  const start = ciCode.indexOf(`- name: ${name}`);
  assert.ok(start >= 0, `в ci.yml нет шага «${name}»`);
  const next = ciCode.indexOf('\n      - name:', start + 1);
  return ciCode.slice(start, next === -1 ? undefined : next);
}

test('CI-CACHE: ключ кеша браузеров — версия playwright-core, не хеш всего локфайла', () => {
  const key = (stepBlock('Cache Playwright browsers').match(/key:\s*(.+)/) || [])[1] || '';
  assert.doesNotMatch(key, /hashFiles\('package-lock\.json'\)/,
    'бамп версии приложения меняет локфайл и бьёт кеш браузеров каждым релизным PR');
  assert.match(key, /steps\.pw-version\.outputs\.version/);
  assert.doesNotMatch(key, /\d+\.\d+\.\d+/,
    'версия, вписанная руками, переживает бамп Playwright и даёт hit со старыми браузерами');
  // PW-KEY: версия раннера (`npx playwright --version`), не корневой playwright-core —
  // при расхождении @playwright/test и overrides они различаются (#586).
  assert.match(stepBlock('Playwright version'), /npx playwright --version/);
  assert.doesNotMatch(stepBlock('Playwright version'), /node_modules\/playwright-core/);
});

/** Блок задачи `  <id>:` до следующей задачи верхнего уровня. */
function jobBlock(id) {
  const start = ciCode.indexOf(`\n  ${id}:`);
  assert.ok(start >= 0, `в ci.yml нет задачи «${id}»`);
  const rest = ciCode.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[\w-]+:/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

/** Шапка задачи до `steps:` — здесь живут timeout-minutes, needs, if, strategy. */
const jobHead = (id) => jobBlock(id).split('\n    steps:')[0];

test('CI-CACHE: установка браузеров и e2e-задачи ограничены по времени', () => {
  assert.match(stepBlock('Install Playwright browsers'), /timeout-minutes:\s*\d+/);
  assert.match(stepBlock('Install Playwright OS dependencies'), /timeout-minutes:\s*\d+/);
  // CI-SHARD: шарды и агрегатор — разные задачи, потолок нужен каждой.
  for (const id of ['e2e-shard', 'e2e']) {
    assert.match(jobHead(id), /timeout-minutes:\s*\d+/,
      `без таймаута задачи «${id}» зависший шаг держит чек до 6 часов`);
  }
});

// CI-SHARD (30.12): e2e идёт четырьмя шардами, обязательный чек `e2e` — агрегатор.
// Пропущенную (skipped) обязательную проверку GitHub засчитывает зелёной. Без
// `if: always()` агрегатор при упавшем шарде уходит в skipped, а с `!cancelled()` —
// в skipped на отменённом прогоне: мёрж без e2e, класс #499.
test('CI-SHARD: обязательный e2e — агрегатор шардов, вердикт выносит всегда', () => {
  const head = jobHead('e2e');
  assert.match(head, /needs:\s*e2e-shard\b/);
  assert.match(head, /if:\s*(\$\{\{\s*)?always\(\)/);
  const name = head.match(/^ {4}name:\s*(.+)$/m);
  assert.ok(!name || name[1].trim() === 'e2e',
    'имя агрегатора и есть обязательный чек `e2e` в защите main — другое имя повесит PR в ожидании');
  const verdict = stepBlock('Вердикт шардов');
  assert.match(verdict, /if:\s*(\$\{\{\s*)?always\(\)/);
  assert.match(verdict, /needs\.e2e-shard\.result/);
  assert.match(verdict, /exit 1/);
  assert.match(jobHead('e2e-shard'), /fail-fast:\s*false/,
    'упавший шард не должен отменять соседей — иначе в отчёте не весь список падений');
  assert.match(jobBlock('e2e-shard'), /playwright test[^\n]*--shard=/);
});

test('CI-PERMS: ci.yml ограничивает GITHUB_TOKEN строго permissions: contents: read без повышения прав', () => {
  const lines = ciCode.replace(/\r/g, '').split('\n');
  const jobsLine = lines.indexOf('jobs:');
  const permLine = lines.indexOf('permissions:');
  assert.ok(permLine >= 0 && permLine < jobsLine, 'в шапке ci.yml нет блока permissions:');
  const rules = [];
  for (let i = permLine + 1; i < jobsLine; i++) {
    if (!lines[i].trim()) continue;
    if (!lines[i].startsWith('  ')) break;
    rules.push(lines[i].trim());
  }
  assert.deepEqual(rules, ['contents: read'], 'в шапке ci.yml должны быть только права contents: read');
  assert.equal(lines.slice(jobsLine + 1).some((l) => /^ {4}permissions:/.test(l)), false,
    'задачи ci.yml не должны расширять права GITHUB_TOKEN локальным блоком permissions:');
});
