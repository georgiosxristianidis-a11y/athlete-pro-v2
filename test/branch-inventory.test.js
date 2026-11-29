/**
 * Гард отчёта `npm run inventory` (прополка 29.11).
 *
 * Решение Gio: ветки `gemini/*` и любые `*panda*` агент не удаляет никогда —
 * влиты они или нет. Группа «ВЛИТО (безопасно удалять)» читается как список
 * на удаление, поэтому такая ветка в ней — уже мина: следующий, кто
 * прогонит `git branch -D` по списку, снесёт линию Gemini вместе с мусором.
 * Отдельный блок «GEMINI/PANDA» держит их на виду, но вне этого списка.
 *
 * Два слоя, как у гарда префикса:
 *   - ЛОГИКА (`isProtectedBranch`, `groupRows`, `formatReport`) — без git;
 *   - ПРОВОДКА — скрипт на синтетическом репо, где `gemini/x` честно влита.
 *
 * Красный baseline: откатить scripts/branch-inventory.mjs к origin/main —
 * импорт падает, а в старом выводе `gemini/x` стоит под «ВЛИТО».
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { formatReport, groupRows, isProtectedBranch } from '../scripts/branch-inventory.mjs';
import { sandboxGit } from './git-sandbox.js';

const SCRIPT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'scripts',
  'branch-inventory.mjs'
);

const row = (branch, extra = {}) => ({
  branch,
  remote: false,
  ahead: 0,
  novel: [],
  age: 1,
  author: 'x',
  heldByWorktree: false,
  verdict: 'shipped',
  ...extra,
});

/** Строки отчёта между заголовком группы и следующей пустой строкой. */
function section(lines, header) {
  const text = lines.join('\n').split('\n');
  const start = text.findIndex((l) => l.startsWith(header));
  assert.notEqual(start, -1, `нет блока «${header}»`);
  const body = [];
  for (const l of text.slice(start + 1)) {
    if (!l.startsWith('  ')) break;
    body.push(l.trim());
  }
  return body;
}

test('isProtectedBranch: gemini/* и *panda* — да, остальное — нет', () => {
  for (const b of [
    'gemini/x',
    'origin/gemini/x',
    'fix/panda-core',
    'claude/panda-c-tts-note',
    'feat/PANDA-3',
  ])
    assert.equal(isProtectedBranch(b), true, b);
  for (const b of ['claude/x', 'origin/claude/gemini-notes', 'fix/pandemic'])
    assert.equal(isProtectedBranch(b), false, b);
});

test('groupRows: влитая gemini/x не попадает в удаляемые', () => {
  const g = groupRows([
    row('gemini/x'),
    row('claude/done'),
    row('origin/gemini/x', { remote: true }),
  ]);
  assert.deepEqual(
    g.shipped.map((r) => r.branch),
    ['claude/done']
  );
  assert.deepEqual(
    g.protectedRows.map((r) => r.branch),
    ['gemini/x', 'origin/gemini/x']
  );
});

test('groupRows: невлитая panda-ветка тоже только в защищённом блоке', () => {
  const g = groupRows([
    row('fix/panda-core', { ahead: 6, verdict: 'carries-new-files', novel: ['a.js'] }),
  ]);
  assert.equal(g.carrying.length, 0);
  assert.equal(g.protectedRows.length, 1);
});

test('formatReport: защищённый блок несёт имя, +N, возраст и [worktree]', () => {
  const lines = formatReport(
    [
      row('gemini/x', { ahead: 3, age: 65, heldByWorktree: true, verdict: 'edits-only' }),
      row('claude/done'),
    ],
    'abc1234'
  );
  assert.deepEqual(section(lines, 'GEMINI/PANDA — не трогать, только уведомить Gio'), [
    'gemini/x — +3, 65 дн. [worktree]',
  ]);
  assert.deepEqual(section(lines, 'ВЛИТО'), ['claude/done — +0, 1 дн.']);
});

test('проводка: скрипт на репо, где gemini/x влита, не кладёт её в ВЛИТО', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'inventory-'));
  try {
    const git = (args) => sandboxGit(args, { cwd: dir });
    git(['init', '-q', '-b', 'main']);
    git(['config', 'user.email', 't@t']);
    git(['config', 'user.name', 't']);
    writeFileSync(path.join(dir, 'a.txt'), 'a\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'init']);
    git(['branch', 'gemini/x']);
    git(['branch', 'claude/done']);
    git(['branch', 'feat/panda-art']);
    writeFileSync(path.join(dir, 'b.txt'), 'b\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'later']);
    git(['update-ref', 'refs/remotes/origin/main', 'main']);

    const out = execFileSync('node', [SCRIPT], { cwd: dir, encoding: 'utf8' }).split('\n');
    assert.deepEqual(
      section(out, 'ВЛИТО').map((l) => l.split(' ')[0]),
      ['claude/done']
    );
    assert.deepEqual(
      section(out, 'GEMINI/PANDA').map((l) => l.split(' ')[0]),
      ['feat/panda-art', 'gemini/x']
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
