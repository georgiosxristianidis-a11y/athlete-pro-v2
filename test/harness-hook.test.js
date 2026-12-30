import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WIP_LIMIT,
  STAGE_PCT,
  isDependabot,
  extractPrVersion,
  summarizeChecks,
  judgeWip,
  parsePorcelain,
  formatBoardTable,
  formatPreCompact,
  formatStopBadge,
  buildPreCompactPayload,
  buildStopPayload,
} from '../scripts/harness-hook.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'harness-hook.mjs');

test('isDependabot & extractPrVersion ignore non-parenthesized dep semvers', () => {
  assert.equal(isDependabot({ headRefName: 'dependabot/npm_and_yarn/helmet-8.3.1' }), true);
  assert.equal(isDependabot({ headRefName: 'claude/cloud2-sync-guards' }), false);
  assert.equal(extractPrVersion('fix(sync): CLOUD-2 (1.27.329)'), '1.27.329');
  assert.equal(extractPrVersion('fix(deps): ws 8.18.1 and js-yaml 4.1.1'), null);
  assert.equal(extractPrVersion('chore(deps): bump helmet from 8.3.0 to 8.3.1'), null);
  assert.equal(STAGE_PCT['Gate+Bump'], 80);
  assert.equal(WIP_LIMIT, 2);
});

test('summarizeChecks compacts rollup buckets', () => {
  assert.equal(summarizeChecks([]), '-');
  assert.equal(
    summarizeChecks([
      { conclusion: 'SUCCESS' },
      { conclusion: 'NEUTRAL' },
      { status: 'IN_PROGRESS', conclusion: '' },
      { conclusion: 'FAILURE' },
    ]),
    'pass=2 pend=1 fail=1'
  );
});

test('judgeWip: ok at <=2 active PRs with <=1 product PR (ignores dependabot)', () => {
  const res = judgeWip([
    { number: 790, headRefName: 'dependabot/npm_and_yarn/helmet-8.3.1', title: 'bump helmet' },
    { number: 869, headRefName: 'claude/cloud2', title: 'fix(sync): CLOUD-2 (1.27.329)' },
    { number: 872, headRefName: 'agy/harness', title: 'fix(deps): ws 8.18.1' },
  ]);
  assert.equal(res.status, 'ok');
  assert.equal(res.openCount, 2);
  assert.equal(res.productCount, 1);
  assert.deepEqual(res.warnings, []);
});

test('judgeWip: warns on WIP>2, concurrent product PRs, and duplicate version claim', () => {
  const res = judgeWip([
    { number: 869, headRefName: 'claude/cloud2', title: 'fix(sync): CLOUD-2 (1.27.328)' },
    { number: 871, headRefName: 'claude/flags-d', title: 'feat(flags): D (1.27.328)' },
    { number: 872, headRefName: 'claude/sca', title: 'fix(deps): ws 8.18.1' },
  ]);
  assert.equal(res.status, 'warn');
  assert.equal(res.openCount, 3);
  assert.equal(res.productCount, 2);
  assert.equal(res.duplicateVersions.length, 1);
  assert.deepEqual(res.duplicateVersions[0], { version: '1.27.328', prs: [869, 871] });
  assert.ok(res.warnings.some((w) => w.startsWith('WIP>2:')));
  assert.ok(res.warnings.some((w) => w.startsWith('VERSION_QUEUE:')));
  assert.ok(res.warnings.some((w) => w.startsWith('VERSION_CLASH:')));
});

test('judgeWip: detects product PR via files list even without title version', () => {
  const res = judgeWip([
    { number: 1, headRefName: 'claude/a', title: 'wip a', files: [{ path: 'js/sync.js' }] },
    { number: 2, headRefName: 'agy/b', title: 'wip b', files: [{ path: 'css/base.css' }] },
  ]);
  assert.equal(res.status, 'warn');
  assert.equal(res.productCount, 2);
});

test('parsePorcelain handles dotfiles, renames, and quoted paths', () => {
  const out = parsePorcelain(
    ' M .claude/settings.json\nR  old/a.js -> new/b.js\n?? "docs/тест файл.md"\n\n'
  );
  assert.deepEqual(out, ['.claude/settings.json', 'new/b.js', 'docs/тест файл.md']);
});

test('formatBoardTable renders markdown tables and warnings', () => {
  const prs = [
    {
      number: 869,
      headRefName: 'claude/cloud2',
      title: 'fix(sync) | a (1.27.329)',
      statusCheckRollup: [{ conclusion: 'SUCCESS' }],
    },
  ];
  const wip = judgeWip(prs);
  const md = formatBoardTable({
    branch: 'agy/harness-board-hooks',
    baseSha: '84321500',
    dirtyFiles: ['CLAUDE.md'],
    worktreeCount: 4,
    prs,
    wip,
    ghError: null,
  });
  assert.match(md, /\| Branch \| origin\/main \| Dirty \| Worktrees \| Active PRs \| Gate \|/);
  assert.match(
    md,
    /\| #869 \| `claude\/cloud2` \| 1\.27\.329 \| pass=1 \| fix\(sync\) \/ a \(1\.27\.329\) \|/
  );
});

test('hook payload builders emit Claude Code JSON contract and silence clean stop', () => {
  assert.equal(formatStopBadge({ branch: 'agy/test', dirtyFiles: [] }), '');
  assert.equal(buildStopPayload({ branch: 'agy/test', dirtyFiles: [] }), null);

  const stop = buildStopPayload({
    branch: 'agy/test',
    dirtyFiles: ['a.js', 'b.js', 'c.js', 'd.js'],
  });
  assert.match(
    stop.systemMessage,
    /^\[Harness WIP\] agy\/test: 4 uncommitted \(a\.js, b\.js, c\.js \(\+1\)\)/
  );

  const pre = buildPreCompactPayload({
    branch: 'agy/test',
    headSha: 'abc1234',
    behindCount: 0,
    dirtyFiles: ['CLAUDE.md'],
  });
  assert.equal(pre.hookSpecificOutput.hookEventName, 'PreCompact');
  assert.equal(pre.hookSpecificOutput.additionalContext, pre.systemMessage);
  assert.ok(
    formatPreCompact({ branch: 'agy/test', headSha: 'a', behindCount: 0, dirtyFiles: [] }).split(
      '\n'
    ).length <= 6
  );
});

test('CLI precompact and stop read stdin.cwd and emit valid hook JSON without network', () => {
  const preOut = execFileSync(process.execPath, [SCRIPT, 'precompact'], {
    cwd: os.tmpdir(),
    input: JSON.stringify({ cwd: ROOT }),
    encoding: 'utf8',
  });
  const preJson = JSON.parse(preOut);
  assert.equal(preJson.hookSpecificOutput.hookEventName, 'PreCompact');
  assert.match(preJson.systemMessage, /\[Harness PreCompact Checkpoint\]/);
  if (preJson.systemMessage.includes('settings.json')) {
    assert.ok(preJson.systemMessage.includes('.claude/settings.json'));
  }

  // Stop on a clean temporary git dir must stay silent (empty stdout) and exit 0.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-clean-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: tmpDir });
    const cleanStop = execFileSync(process.execPath, [SCRIPT, 'stop'], {
      cwd: os.tmpdir(),
      input: JSON.stringify({ cwd: tmpDir }),
      encoding: 'utf8',
    });
    assert.equal(cleanStop, '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
