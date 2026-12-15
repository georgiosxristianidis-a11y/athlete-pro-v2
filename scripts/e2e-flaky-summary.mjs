#!/usr/bin/env node
// Сводка флаков e2e: тесты, прошедшие только с ретрая (status 'flaky' в JSON-репортере
// Playwright). Пишет таблицу в $GITHUB_STEP_SUMMARY, ::warning на каждый флак и
// `count=<N>` в $GITHUB_OUTPUT. Всегда exit 0: флак сообщает, job не красит.
//
//   node scripts/e2e-flaky-summary.mjs [test-results/e2e-results.json]
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { relative, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

/** Плоский список флаков из отчёта JSON-репортера. */
export function collectFlaky(report, cwd = process.cwd()) {
  const out = [];
  // spec.file относителен testDir; ::warning и таблице нужен путь от корня репо.
  const root = report.config?.rootDir || cwd;
  const repoPath = f => relative(cwd, resolve(root, f)).replace(/\\/g, '/');
  const walk = (suite, titles) => {
    const path = suite.title ? [...titles, suite.title] : titles;
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        if (t.status !== 'flaky') continue;
        const results = t.results || [];
        const firstErr = results.find(r => r.status !== 'passed' && r.status !== 'skipped');
        const msg = firstErr?.error?.message || firstErr?.errors?.[0]?.message || '';
        out.push({
          file: repoPath(spec.file),
          line: spec.line,
          title: [...path.slice(1), spec.title].join(' › '),
          project: t.projectName,
          attempts: results.length,
          error: stripVTControlCharacters(msg).split('\n')[0].slice(0, 160),
        });
      }
    }
    for (const s of suite.suites || []) walk(s, path);
  };
  for (const s of report.suites || []) walk(s, []);
  return out;
}

export function renderSummary(flaky) {
  if (!flaky.length) return '### E2E flaky: 0\n\nНи один тест не прошёл только с ретрая.\n';
  const cell = s => String(s).replace(/\|/g, '\\|');
  const rows = flaky.map(f =>
    `| \`${cell(f.file)}:${f.line}\` | ${cell(f.title)} | ${f.project} | ${f.attempts} | ${cell(f.error)} |`);
  return [
    `### E2E flaky: ${flaky.length}`,
    '',
    'Прошли только с ретрая — job зелёный, но тест нестабилен. Трейс первого ретрая (`trace: on-first-retry`) — в артефакте `playwright-report`: скачать, `npx playwright show-report <папка>` → тест → Retry #1 → Traces. Попыток 2 = ретрай прошёл, трейс показывает удачный прогон; 3 = трейс у упавшей попытки.',
    '',
    '| Тест | Название | Проект | Попыток | Первая ошибка |',
    '|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const file = process.argv[2] || 'test-results/e2e-results.json';
  if (!existsSync(file)) {
    console.log(`e2e-flaky-summary: ${file} нет — e2e не дошёл до репортера, сводки нет.`);
    process.exit(0);
  }
  let flaky = [];
  try {
    flaky = collectFlaky(JSON.parse(readFileSync(file, 'utf8')));
  } catch (e) {
    console.log(`e2e-flaky-summary: не разобрать ${file}: ${e.message}`);
    process.exit(0);
  }
  const md = renderSummary(flaky);
  console.log(md);
  for (const f of flaky) {
    console.log(`::warning file=${f.file},line=${f.line},title=E2E flaky (${f.project})::${f.title} — прошёл с попытки ${f.attempts}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `count=${flaky.length}\n`);
}
