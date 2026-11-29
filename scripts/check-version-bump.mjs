#!/usr/bin/env node
// Гард бампа версии для pre-push: ветка, правящая js/ или css/, обязана нести номер
// выше `origin/main:js/version.js`.
//
// Зачем ещё одна копия гарда VER-1 (`test/version-bump-required.test.js`): тот ловит
// коллизию версий только в CI, после ребейза и пуша — цикл 316-411 с на каждом круге.
// Кейс #674 (22.11): два параллельных PR взяли один номер, цена — два ребейза и два
// force-push. Здесь тот же вопрос задаётся за секунду до пуша. Копии формулы нет:
// вердикт выносит `version-bump-core.mjs`, состав ветки — `branch-scope.mjs`, тот же
// код, что у гарда.
//
// Сети здесь нет: свежесть origin/main обеспечивает `check-branch-drift.mjs`, который
// хук вызывает перед этим скриптом и который делает `git fetch`.
//
// Осознанный обход: VERSION_BUMP_OK=1 git push (тот же ключ, что у VER-1).
// Код выхода: 0 — можно (в том числе «проверять нечего»), 1 — версия не выросла.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { branchScope, fileAtRef } from './branch-scope.mjs';
import { VERSION_FILE, isProduct, judgeVersion, parseVersion } from './version-bump-core.mjs';

const red = (s) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s) => `\x1b[33m${s}\x1b[0m`;
const green = (s) => `\x1b[32m${s}\x1b[0m`;
const bold = (s) => `\x1b[1m${s}\x1b[0m`;

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function run({ cwd = REPO_ROOT, env = process.env } = {}) {
  if (env.VERSION_BUMP_OK === '1') {
    console.log(yellow('[Version] Проверка бампа отключена через VERSION_BUMP_OK=1.'));
    return 0;
  }

  const scope = branchScope({ cwd });
  if ('skip' in scope) {
    console.log(green(`[Version] Пропущено: ${scope.skip}.`));
    return 0;
  }

  const product = scope.paths.filter(isProduct).sort();
  let mine = null;
  try {
    mine = parseVersion(readFileSync(path.join(cwd, VERSION_FILE), 'utf8'));
  } catch {
    // нет файла версии — вердикт fail «не удалось прочитать», если есть продуктовый код
  }
  const base = parseVersion(fileAtRef(scope.ref, VERSION_FILE, { cwd }) ?? '');

  const verdict = judgeVersion({ mine, base, product, baseRef: scope.ref });
  if (verdict.status === 'fail') {
    console.log(red(bold('\n[Version Block] Бамп версии не прошёл.\n')));
    console.log(`   ${verdict.message}`);
    console.log('\n   Осознанный обход: VERSION_BUMP_OK=1 git push\n');
    return 1;
  }
  console.log(green(`[Version] ${verdict.message}.`));
  return 0;
}

// Прямой запуск: импорт из теста не должен ничего исполнять и звать process.exit().
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(run());
}
