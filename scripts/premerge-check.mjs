#!/usr/bin/env node
// Предмёржевая сверка: `npm run premerge -- <PR>`. Только чтение, ненулевой exit при провале.
//
// Зачем. Зелёная галка PR отвечает на вопрос «прошёл ли CI», а мёрж по ритуалу
// (CLAUDE.md: `gh pr merge --rebase --match-head-commit <sha>`) требует четырёх других
// ответов, и каждый однажды стоил инцидента:
//   - версия ветки против свежего origin/main (#674, 22.11: два PR взяли один номер,
//     цена — два ребейза и два force-push; VER-1 ловит это только в CI после пуша);
//   - корзины чеков, а не слово «зелёный» (#499: cancel не равен fail, PR влит без e2e);
//   - тот ли коммит прогнан CI, что лежит в голове PR (прогон мог идти на предыдущий SHA);
//   - полный 40-символьный SHA для `--match-head-commit`.
// После снятия `strict` на main мёрж перестанет требовать свежую базу, и эта сверка
// остаётся единственным местом, где «свежесть» и корзины сходятся в один вывод.
//
// Порядок проверок: fetch; отставание; версия; корзины чеков; SHA прогона CI против
// headRefOid; состояние PR. Все вердикты — чистые функции (тест на JSON-фикстурах).
// gh вызывается через execFileSync без shell, как в scripts/preflight.mjs.
//
// Версия судится только когда PR правит js/ или css/ (как гард VER-1): иначе версия в
// диффе не участвует, и отставшая docs-ветка выглядела бы «ниже main» зря.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VERSION_FILE, isProduct, judgeVersion, parseVersion } from './version-bump-core.mjs';

const MAIN = 'origin/main';
const CI_WORKFLOW = 'ci.yml';
/** Корзины, с которыми мёрж допустим. Остальное (fail, cancel, pending, будущее) — красное. */
const OK_BUCKETS = new Set(['pass', 'skipping']);
const SHA40 = /^[0-9a-f]{40}$/;

// --- Чистые вердикты ----------------------------------------------------------

/** @returns {{status: 'pass'|'fail'|'warn', message: string}} */
export function judgeBehind(count) {
  if (!Number.isInteger(count) || count < 0) {
    return { status: 'fail', message: `отставание от ${MAIN} не посчитано` };
  }
  return {
    status: 'pass',
    message:
      count === 0
        ? `ветка на свежем ${MAIN}`
        : `отстаёт от ${MAIN} на ${count} коммит(ов) — для rebase-мёржа не блок, но версию см. ниже`,
  };
}

/** Корзины `gh pr checks --json bucket,name`: должны быть только pass и skipping, и хоть одна. */
export function judgeChecks(checks) {
  if (!Array.isArray(checks) || checks.length === 0) {
    return { status: 'fail', message: 'у PR нет ни одного чека — зелёного не из чего складывать' };
  }
  const tally = {};
  for (const c of checks) tally[c.bucket] = (tally[c.bucket] ?? 0) + 1;
  const bad = checks.filter((c) => !OK_BUCKETS.has(c.bucket));
  const summary = Object.entries(tally)
    .map(([b, n]) => `${b}=${n}`)
    .join(' ');
  if (bad.length === 0) return { status: 'pass', message: `все чеки зелёные (${summary})` };
  const names = bad.map((c) => `${c.name ?? '?'} [${c.bucket}]`).join(', ');
  return {
    status: 'fail',
    message: `не-pass корзин: ${bad.length} из ${checks.length} (${summary}): ${names}`,
  };
}

/** Последний прогон CI должен идти на тот коммит, что сейчас в голове PR. */
export function judgeRunSha(runs, headRefOid) {
  if (!SHA40.test(headRefOid ?? '')) {
    return { status: 'fail', message: `headRefOid PR не читается: ${headRefOid}` };
  }
  const run = Array.isArray(runs) ? runs[0] : null;
  if (!run?.headSha) {
    return {
      status: 'fail',
      message: 'прогонов CI для ветки PR нет — чеки могли относиться к чужому коммиту',
    };
  }
  if (run.headSha !== headRefOid) {
    return {
      status: 'fail',
      message: `последний прогон CI шёл на ${run.headSha.slice(0, 12)}, а голова PR — ${headRefOid.slice(0, 12)} (после допуша CI не перегнан)`,
    };
  }
  return { status: 'pass', message: `CI прогнан на голове PR (${headRefOid.slice(0, 12)})` };
}

/** Только OPEN и без конфликтов; UNKNOWN у mergeable — GitHub ещё считает, это WARN. */
export function judgePrState({ state, mergeable, mergedAt }) {
  const line = `state=${state} mergeable=${mergeable} mergedAt=${mergedAt || '-'}`;
  if (state !== 'OPEN') return { status: 'fail', message: `PR не открыт: ${line}` };
  if (mergeable === 'CONFLICTING') return { status: 'fail', message: `конфликт с базой: ${line}` };
  if (mergeable !== 'MERGEABLE')
    return { status: 'warn', message: `GitHub ещё не посчитал слияние: ${line}` };
  return { status: 'pass', message: line };
}

/** Строка отчёта. Без эмодзи: метка в квадратных скобках, как в preflight. */
export function formatLine({ status, name, message }) {
  const tag = { pass: 'PASS', fail: 'FAIL', warn: 'WARN' }[status] ?? status.toUpperCase();
  return `[${tag}] ${name}: ${message}`;
}

/** Итог: код выхода и текст про SHA. SHA печатается всегда, но «к мёржу» — только на зелёном. */
export function summarize(results, headRefOid, pr) {
  const failed = results.filter((r) => r.status === 'fail');
  const lines = [''];
  if (failed.length) {
    lines.push(
      `ИТОГ: к мёржу НЕ готово — провалов ${failed.length}: ${failed.map((r) => r.name).join(', ')}.`
    );
    lines.push(`SHA головы PR (для справки): ${headRefOid ?? '(не прочитан)'}`);
  } else {
    lines.push('ИТОГ: к мёржу готово.');
    lines.push(`gh pr merge ${pr} --rebase --match-head-commit ${headRefOid}`);
  }
  return { code: failed.length ? 1 : 0, text: lines.join('\n') };
}

// --- Сбор данных (git и gh инжектируются, чтобы прогнать оркестрацию без сети) -----

function realGit(args) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * gh без shell. Ненулевой код у `gh pr checks` — норма (8 = есть pending, 1 = есть fail),
 * а JSON при этом лежит в stdout, поэтому stdout отдаётся и при ошибке.
 */
function realGh(args) {
  try {
    const out = execFileSync('gh', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30000,
    });
    return { ok: true, out: out.trim(), err: '' };
  } catch (e) {
    return {
      ok: false,
      out: String(e.stdout ?? '').trim(),
      err: String(e.stderr ?? e.message ?? ''),
    };
  }
}

function ghJson(gh, args) {
  const r = gh(args);
  if (!r.out) return { ok: false, err: r.err || 'пустой ответ gh' };
  try {
    return { ok: true, data: JSON.parse(r.out) };
  } catch {
    return { ok: false, err: r.err || `gh вернул не JSON: ${r.out.slice(0, 120)}` };
  }
}

/**
 * @param {{pr: string, git?: Function, gh?: Function, cwd?: string}} p
 * @returns {{results: Array<{status: string, name: string, message: string}>, headRefOid: string|null, notes: string[]}}
 */
export function collect({ pr, git = realGit, gh = realGh }) {
  const results = [];
  const notes = [];
  const add = (name, verdict) => results.push({ name, ...verdict });
  const fail = (name, message) => add(name, { status: 'fail', message });

  // (а) fetch: без свежего origin/main оба следующих шага отвечают на вчерашний вопрос.
  if (git(['fetch', 'origin', '-q']) === null) {
    add('fetch', {
      status: 'warn',
      message: 'git fetch origin не удался — считаем по последнему известному origin/main',
    });
  } else {
    add('fetch', { status: 'pass', message: 'origin обновлён' });
  }

  // (е, часть 1) Голова PR нужна всем остальным шагам, поэтому читается первой.
  const view = ghJson(gh, [
    'pr',
    'view',
    pr,
    '--json',
    'headRefOid,headRefName,state,mergeable,mergedAt,files',
  ]);
  if (!view.ok) {
    fail('pr view', `gh pr view ${pr} не отработал: ${view.err.trim().slice(0, 200)}`);
    return { results, headRefOid: null, notes };
  }
  const { headRefOid, headRefName, files = [] } = view.data;

  // Ветка PR читается по SHA, а не по HEAD чекаута: скрипт можно запускать из любого дерева.
  const hasLocal = (sha) => git(['cat-file', '-e', `${sha}^{commit}`]) !== null;
  let headRef = headRefOid;
  if (!SHA40.test(headRefOid ?? '')) {
    fail('pr head', `headRefOid не читается: ${headRefOid}`);
    return { results, headRefOid: null, notes };
  }
  if (!hasLocal(headRefOid)) {
    // Только запись FETCH_HEAD: refs и дерево не трогаются.
    git(['fetch', 'origin', `pull/${pr}/head`, '-q']);
    headRef = hasLocal(headRefOid) ? headRefOid : null;
    if (!headRef)
      notes.push(
        `коммит ${headRefOid.slice(0, 12)} не получен локально — версия и отставание не проверены`
      );
  }
  const head = git(['rev-parse', 'HEAD']);
  if (head && head !== headRefOid) {
    notes.push(
      `HEAD чекаута (${head.slice(0, 12)}) не равен голове PR (${headRefOid.slice(0, 12)}) — судим по голове PR`
    );
  }

  // (б) отставание
  if (headRef) {
    const n = Number(git(['rev-list', '--count', `${headRef}..${MAIN}`]));
    add('отставание', judgeBehind(Number.isNaN(n) ? NaN : n));
  } else {
    fail('отставание', 'голова PR недоступна локально');
  }

  // (в) версия против origin/main; судится по продуктовым файлам PR
  const product = files.map((f) => f.path).filter(isProduct);
  if (files.length >= 100) notes.push('gh отдаёт не более 100 файлов PR — список мог обрезаться');
  const base = parseVersion(git(['show', `${MAIN}:${VERSION_FILE}`]) ?? '');
  const mine = headRef ? parseVersion(git(['show', `${headRef}:${VERSION_FILE}`]) ?? '') : null;
  add('версия', judgeVersion({ mine, base, product, baseRef: MAIN }));

  // (г) корзины чеков. exit-код gh здесь не судит: pending/fail дают ненулевой код вместе с JSON.
  const checks = ghJson(gh, ['pr', 'checks', pr, '--json', 'bucket,name']);
  if (checks.ok) add('чеки', judgeChecks(checks.data));
  else fail('чеки', `gh pr checks ${pr} не отдал JSON: ${checks.err.trim().slice(0, 200)}`);

  // (д) SHA последнего прогона CI == голова PR
  const runs = ghJson(gh, [
    'run',
    'list',
    '--workflow',
    CI_WORKFLOW,
    '--branch',
    headRefName,
    '--event',
    'pull_request',
    '--limit',
    '1',
    '--json',
    'headSha,status,conclusion',
  ]);
  if (runs.ok) add('SHA прогона CI', judgeRunSha(runs.data, headRefOid));
  else fail('SHA прогона CI', `gh run list не отработал: ${runs.err.trim().slice(0, 200)}`);

  // (е, часть 2) состояние PR
  add('состояние PR', judgePrState(view.data));

  return { results, headRefOid, notes };
}

function main(argv) {
  let pr = argv.find((a) => /^\d+$/.test(a));
  if (!pr) {
    const cur = ghJson(realGh, ['pr', 'view', '--json', 'number']);
    pr = cur.ok ? String(cur.data.number) : null;
  }
  if (!pr) {
    console.error(
      'Использование: npm run premerge -- <номер PR>   (без номера берётся PR текущей ветки)'
    );
    return 2;
  }
  const { results, headRefOid, notes } = collect({ pr });
  console.log(`premerge-check: PR ${pr}, база ${MAIN}`);
  for (const r of results) console.log(formatLine(r));
  for (const n of notes) console.log(`[NOTE] ${n}`);
  const { code, text } = summarize(results, headRefOid, pr);
  console.log(text);
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
