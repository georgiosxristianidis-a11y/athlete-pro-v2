/**
 * Гейт для `scripts/premerge-check.mjs` и `scripts/check-version-bump.mjs`
 * (карточка «предмёржевая сверка», 29.11).
 *
 * Что защищаем: четыре вопроса, на которые зелёная галка PR не отвечает.
 * Версия равна или ниже origin/main (#674: два PR взяли один номер); корзина
 * cancel/pending среди чеков (#499: cancel прошёл как «не fail», PR влит без e2e);
 * прогон CI шёл не на голову PR (допуш без перегона); PR закрыт или с конфликтом.
 * Вердикты — чистые функции, кормим их JSON-фикстурами `gh`; оркестрацию
 * (`collect`) гоняем на подставных git/gh без сети.
 *
 * Красный baseline: в `judgeChecks` заменить `OK_BUCKETS` на множество с 'cancel' —
 * кейс «cancel-корзина» краснеет; в `judgeRunSha` убрать сравнение SHA — краснеет
 * кейс расхождения; в `judgeVersion` ядра заменить `mine === base` на `false` —
 * краснеет кейс «равна main».
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  collect,
  formatLine,
  judgeBehind,
  judgeChecks,
  judgePrState,
  judgeRunSha,
  summarize,
} from '../scripts/premerge-check.mjs';
import { run as runVersionGuard } from '../scripts/check-version-bump.mjs';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

test('отставание: число сообщается, мусор красный', () => {
  assert.equal(judgeBehind(0).status, 'pass');
  assert.match(judgeBehind(7).message, /7 коммит/);
  assert.equal(judgeBehind(NaN).status, 'fail');
  assert.equal(judgeBehind(-1).status, 'fail');
});

test('чеки: pass и skipping зелёные', () => {
  const v = judgeChecks([
    { bucket: 'pass', name: 'test' },
    { bucket: 'pass', name: 'e2e' },
    { bucket: 'skipping', name: 'drift' },
  ]);
  assert.equal(v.status, 'pass');
});

test('чеки: cancel-корзина красная и названа по имени', () => {
  const v = judgeChecks([
    { bucket: 'pass', name: 'test' },
    { bucket: 'cancel', name: 'e2e' },
  ]);
  assert.equal(v.status, 'fail');
  assert.match(v.message, /e2e \[cancel\]/);
});

test('чеки: pending, fail и неизвестная корзина красные; пустой список красный', () => {
  assert.equal(judgeChecks([{ bucket: 'pending', name: 'test' }]).status, 'fail');
  assert.equal(judgeChecks([{ bucket: 'fail', name: 'test' }]).status, 'fail');
  assert.equal(
    judgeChecks([{ bucket: 'новая-корзина', name: 'x' }]).status,
    'fail',
    'неизвестное — не зелёное'
  );
  assert.equal(judgeChecks([]).status, 'fail', 'нет чеков — нечему быть зелёным');
  assert.equal(judgeChecks(undefined).status, 'fail');
});

test('SHA прогона CI: совпадение зелёное, расхождение красное', () => {
  assert.equal(judgeRunSha([{ headSha: SHA }], SHA).status, 'pass');
  const bad = judgeRunSha([{ headSha: OTHER }], SHA);
  assert.equal(bad.status, 'fail');
  assert.match(bad.message, /не перегнан/);
  assert.equal(judgeRunSha([], SHA).status, 'fail', 'прогонов нет');
  assert.equal(
    judgeRunSha([{ headSha: SHA }], 'abc').status,
    'fail',
    'укороченный headRefOid не принимаем'
  );
});

test('состояние PR: OPEN+MERGEABLE зелёное, закрытый и конфликтный красные, UNKNOWN предупреждение', () => {
  assert.equal(
    judgePrState({ state: 'OPEN', mergeable: 'MERGEABLE', mergedAt: null }).status,
    'pass'
  );
  assert.equal(
    judgePrState({ state: 'MERGED', mergeable: 'UNKNOWN', mergedAt: '2026-11-29T10:00:00Z' })
      .status,
    'fail'
  );
  assert.equal(
    judgePrState({ state: 'OPEN', mergeable: 'CONFLICTING', mergedAt: null }).status,
    'fail'
  );
  assert.equal(
    judgePrState({ state: 'OPEN', mergeable: 'UNKNOWN', mergedAt: null }).status,
    'warn'
  );
});

test('итог: SHA печатается полностью; команда мёржа только на зелёном', () => {
  const ok = summarize([{ name: 'a', status: 'pass', message: '' }], SHA, '701');
  assert.equal(ok.code, 0);
  assert.ok(ok.text.includes(`gh pr merge 701 --rebase --match-head-commit ${SHA}`));
  assert.equal(SHA.length, 40);

  const red = summarize([{ name: 'чеки', status: 'fail', message: '' }], SHA, '701');
  assert.equal(red.code, 1);
  assert.doesNotMatch(red.text, /gh pr merge/);
  assert.ok(red.text.includes(SHA), 'SHA есть и в красном отчёте');
  assert.match(formatLine({ status: 'fail', name: 'чеки', message: 'x' }), /^\[FAIL\] чеки: x$/);
});

// --- Оркестрация на подставных git/gh ------------------------------------------

/** Фабрика подставных git/gh: всё зелёное, поля переопределяются по месту. */
function fakes(over = {}) {
  const o = {
    headRefOid: SHA,
    files: [{ path: 'js/app.js' }],
    mine: '1.27.251',
    base: '1.27.250',
    behind: '3',
    checks: [{ bucket: 'pass', name: 'test' }],
    checksOk: false, // gh pr checks с pending/fail выходит ненулевым кодом, JSON в stdout
    runs: [{ headSha: SHA }],
    state: 'OPEN',
    mergeable: 'MERGEABLE',
    ...over,
  };
  const git = (args) => {
    const a = args.join(' ');
    if (a.startsWith('fetch')) return '';
    if (a.startsWith('cat-file')) return '';
    if (a === 'rev-parse HEAD') return SHA;
    if (a.startsWith('rev-list --count')) return o.behind;
    if (a === 'show origin/main:js/version.js') return `export const VERSION = '${o.base}';`;
    if (a === `show ${SHA}:js/version.js`) return `export const VERSION = '${o.mine}';`;
    return null;
  };
  const gh = (args) => {
    if (args[1] === 'view') {
      return {
        ok: true,
        out: JSON.stringify({
          headRefOid: o.headRefOid,
          headRefName: 'claude/x',
          state: o.state,
          mergeable: o.mergeable,
          mergedAt: null,
          files: o.files,
        }),
        err: '',
      };
    }
    if (args[1] === 'checks')
      return { ok: o.checksOk, out: JSON.stringify(o.checks), err: 'exit 8' };
    if (args[0] === 'run') return { ok: true, out: JSON.stringify(o.runs), err: '' };
    return { ok: false, out: '', err: 'неожиданный вызов' };
  };
  return { git, gh };
}

const statusOf = (res, name) => res.results.find((r) => r.name === name)?.status;

test('collect: полностью зелёный PR даёт exit 0 и команду мёржа', () => {
  const res = collect({ pr: '701', ...fakes() });
  assert.deepEqual(
    res.results.filter((r) => r.status === 'fail'),
    []
  );
  assert.equal(summarize(res.results, res.headRefOid, '701').code, 0);
});

test('collect: версия равна main — красный', () => {
  const res = collect({ pr: '701', ...fakes({ mine: '1.27.250', base: '1.27.250' }) });
  assert.equal(statusOf(res, 'версия'), 'fail');
  assert.equal(summarize(res.results, res.headRefOid, '701').code, 1);
});

test('collect: версия ниже main — красный', () => {
  const res = collect({ pr: '701', ...fakes({ mine: '1.27.249', base: '1.27.250' }) });
  assert.equal(statusOf(res, 'версия'), 'fail');
});

test('collect: docs-PR без продуктовых файлов версию не требует', () => {
  const res = collect({
    pr: '701',
    ...fakes({ files: [{ path: 'docs/RULES.md' }], mine: '1.27.250', base: '1.27.250' }),
  });
  assert.equal(statusOf(res, 'версия'), 'skip');
  assert.equal(summarize(res.results, res.headRefOid, '701').code, 0);
});

test('collect: cancel-корзина красная, хотя gh вернул JSON с ненулевым кодом', () => {
  const res = collect({
    pr: '701',
    ...fakes({
      checks: [
        { bucket: 'pass', name: 'test' },
        { bucket: 'cancel', name: 'e2e' },
      ],
    }),
  });
  assert.equal(statusOf(res, 'чеки'), 'fail');
});

test('collect: расхождение SHA прогона и головы PR — красный', () => {
  const res = collect({ pr: '701', ...fakes({ runs: [{ headSha: OTHER }] }) });
  assert.equal(statusOf(res, 'SHA прогона CI'), 'fail');
});

test('collect: gh недоступен — красный, а не молчаливый зелёный', () => {
  const dead = () => ({ ok: false, out: '', err: 'gh: command not found' });
  const res = collect({ pr: '701', git: fakes().git, gh: dead });
  assert.equal(statusOf(res, 'pr view'), 'fail');
  assert.equal(summarize(res.results, res.headRefOid, '701').code, 1);
});

// --- pre-push гард версии на живом git ----------------------------------------------

/** Мини-репо: origin/main с версией base, ветка feature с версией mine и правкой js/. */
function sandboxRepo({ base, mine, touchProduct = true }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ver-guard-'));
  const g = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  g('config', 'commit.gpgsign', 'false');
  mkdirSync(path.join(dir, 'js'));
  writeFileSync(path.join(dir, 'js', 'version.js'), `export const VERSION = '${base}';\n`);
  writeFileSync(path.join(dir, 'js', 'app.js'), 'export {};\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'base');
  g('update-ref', 'refs/remotes/origin/main', 'HEAD');
  g('checkout', '-q', '-b', 'claude/feature');
  writeFileSync(path.join(dir, 'js', 'version.js'), `export const VERSION = '${mine}';\n`);
  if (touchProduct) writeFileSync(path.join(dir, 'js', 'app.js'), 'export const x = 1;\n');
  g('add', '-A');
  g('commit', '-q', '--allow-empty', '-m', 'feature');
  return dir;
}

function guard(dir, env = {}) {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  try {
    return {
      code: runVersionGuard({
        cwd: dir,
        env: {
          ...process.env,
          VERSION_BUMP_OK: '',
          GUARD_BASE_REF: '',
          GITHUB_BASE_REF: '',
          ...env,
        },
      }),
      out: lines.join('\n'),
    };
  } finally {
    console.log = orig;
  }
}

test('pre-push гард: версия равна main при правке js/ — блок, выше — пропуск, обход работает', (t) => {
  const dirs = [];
  t.after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const make = (opts) => {
    const d = sandboxRepo(opts);
    dirs.push(d);
    return d;
  };

  const same = guard(make({ base: '1.27.250', mine: '1.27.250' }));
  assert.equal(same.code, 1);
  assert.match(same.out, /Version Block/);

  const lower = guard(make({ base: '1.27.250', mine: '1.27.249' }));
  assert.equal(lower.code, 1);
  assert.match(lower.out, /НИЖЕ/);

  const bumped = guard(make({ base: '1.27.250', mine: '1.27.251' }));
  assert.equal(bumped.code, 0);

  const noProduct = guard(make({ base: '1.27.250', mine: '1.27.250', touchProduct: false }));
  assert.equal(noProduct.code, 0, 'версия не менялась и js/ не тронут — бамп не нужен');

  const bypass = guard(make({ base: '1.27.250', mine: '1.27.250' }), { VERSION_BUMP_OK: '1' });
  assert.equal(bypass.code, 0);
  assert.match(bypass.out, /VERSION_BUMP_OK/);
});
