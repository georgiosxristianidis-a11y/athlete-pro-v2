// Сводка флаков e2e (scripts/e2e-flaky-summary.mjs): из отчёта JSON-репортера
// берёт только status 'flaky', путь — от корня репо, пустой отчёт = «0».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectFlaky, renderSummary } from '../scripts/e2e-flaky-summary.mjs';

const report = {
  config: { rootDir: '/repo/test/e2e' },
  suites: [{
    title: 'a.spec.js',
    specs: [
      { title: 'стабильный', file: 'a.spec.js', line: 3, tests: [{ status: 'expected', projectName: 'chromium', results: [{ status: 'passed' }] }] },
      { title: 'мигает', file: 'a.spec.js', line: 9, tests: [{ status: 'flaky', projectName: 'webkit', results: [
        { status: 'failed', error: { message: '\u001b[31mTimeout 5000ms\u001b[39m\nстек' } },
        { status: 'passed' },
      ] }] },
      { title: 'красный', file: 'a.spec.js', line: 15, tests: [{ status: 'unexpected', projectName: 'chromium', results: [{ status: 'failed' }] }] },
    ],
    suites: [],
  }],
};

test('берёт только flaky, путь от корня репо, ошибка без ANSI', () => {
  const f = collectFlaky(report, '/repo');
  assert.equal(f.length, 1);
  assert.deepEqual(f[0], { file: 'test/e2e/a.spec.js', line: 9, title: 'мигает', project: 'webkit', attempts: 2, error: 'Timeout 5000ms' });
  assert.match(renderSummary(f), /E2E flaky: 1/);
});

test('нет флаков — сводка «0»', () => {
  assert.match(renderSummary([]), /E2E flaky: 0/);
});
