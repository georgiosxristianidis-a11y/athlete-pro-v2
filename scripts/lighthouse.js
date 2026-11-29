#!/usr/bin/env node
/**
 * scripts/lighthouse.js — local Lighthouse CI runner (ESM — package is type:module)
 *
 * Usage: node scripts/lighthouse.js [--url <address>] [--runs <N>]
 *   or:  npm run lhci
 *        npm run lhci -- --url https://athlete-pro.vercel.app
 *
 * What it does:
 *   1. Starts Express server on port 3333 (only when no external --url).
 *   2. Runs `npx lighthouse` N times (default 5) against the target.
 *   3. Prints a table of runs (perf / LCP / TBT / benchmarkIndex), the median,
 *      and a bench verdict: «стенд шумит» when the median benchmarkIndex
 *      < 2500 or the TBT spread (max − min) > 100 ms (PERF-0b, разбор 29.11).
 *   4. Checks score thresholds on the MEDIAN; prints PASS / FAIL per category.
 *   5. Saves each run to test-results/lighthouse-<i>.json and the median-perf
 *      run to test-results/lighthouse.json.
 *   6. Exits 0 on pass, 1 on any threshold failure (a noisy bench is a
 *      warning, not a failure — the number is just not to be trusted).
 *
 * Thresholds:
 *   performance    >= 70  (warn — mobile PWA perf varies by machine)
 *   accessibility  >= 95  (error — hard-won WCAG AA)
 *   best-practices >= 90
 *   seo            >= 90
 */

import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname   = path.dirname(fileURLToPath(import.meta.url));
const ROOT        = path.join(__dirname, '..');
const PORT        = 3333;
const REPORT_DIR  = path.join(ROOT, 'test-results');
const REPORT_PATH = path.join(REPORT_DIR, 'lighthouse.json');
const DEFAULT_RUNS = 5;

const THRESHOLDS = {
  performance:      70,
  accessibility:    95,
  'best-practices': 90,
  seo:              90,
};

// Пороги вердикта стенда (PERF-0b). Живые данные 29.11: шумные прогоны —
// bench 1250–1944, TBT 144–1060 мс; тихие — bench 2510–2890, TBT 14–52 мс.
export const NOISE_BENCH_MIN       = 2500;
export const NOISE_TBT_SPREAD_MAX  = 100;

/** Медиана числового ряда; null/NaN выкидываются; пустой ряд → null. */
export function median(values) {
  const xs = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (xs.length === 0) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

/** Из отчёта Lighthouse (lhr) — то, что нужно сводке. Баллы 0–100, LCP/TBT в мс. */
export function extractRun(lhr) {
  const cats = lhr?.categories || {};
  const audits = lhr?.audits || {};
  const score = (k) => (typeof cats[k]?.score === 'number' ? Math.round(cats[k].score * 100) : null);
  const num = (k) => (typeof audits[k]?.numericValue === 'number' ? audits[k].numericValue : null);
  const bench = lhr?.environment?.benchmarkIndex;
  return {
    performance:      score('performance'),
    accessibility:    score('accessibility'),
    'best-practices': score('best-practices'),
    seo:              score('seo'),
    lcp:   num('largest-contentful-paint'),
    tbt:   num('total-blocking-time'),
    bench: typeof bench === 'number' ? bench : null,
  };
}

/**
 * Сводка прогонов: медианы, разброс TBT и вердикт стенда.
 * runs — массив результатов extractRun().
 * Возвращает { median: {...}, tbtSpread, noisy, reasons: string[] }.
 */
export function summarizeRuns(runs, {
  benchMin = NOISE_BENCH_MIN,
  tbtSpreadMax = NOISE_TBT_SPREAD_MAX,
} = {}) {
  const keys = ['performance', 'accessibility', 'best-practices', 'seo', 'lcp', 'tbt', 'bench'];
  const med = {};
  for (const k of keys) med[k] = median(runs.map((r) => r[k]));

  const tbts = runs.map((r) => r.tbt).filter((v) => typeof v === 'number' && Number.isFinite(v));
  const tbtSpread = tbts.length ? Math.max(...tbts) - Math.min(...tbts) : null;

  const reasons = [];
  if (med.bench === null) {
    reasons.push('benchmarkIndex нет в отчётах — стенд не проверить');
  } else if (med.bench < benchMin) {
    reasons.push(`медиана benchmarkIndex ${Math.round(med.bench)} < ${benchMin}`);
  }
  if (tbtSpread !== null && tbtSpread > tbtSpreadMax) {
    reasons.push(`разброс TBT ${Math.round(tbtSpread)} мс > ${tbtSpreadMax} мс`);
  }
  return { median: med, tbtSpread, noisy: reasons.length > 0, reasons };
}

/** Текст таблицы прогонов + медианы + строки вердикта. */
export function formatSummary(runs, summary) {
  const fmtS  = (ms) => (ms === null ? '   —  ' : `${(ms / 1000).toFixed(2)} с`);
  const fmtMs = (ms) => (ms === null ? '    —' : `${String(Math.round(ms)).padStart(5)}`);
  const fmtN  = (n) => (n === null ? '  —' : String(Math.round(n)).padStart(3));
  const fmtB  = (b) => (b === null ? '    —' : String(Math.round(b)).padStart(5));
  const row = (label, r) =>
    `  ${label.padEnd(7)} ${fmtN(r.performance)}   ${fmtS(r.lcp)}  ${fmtMs(r.tbt)} мс  ${fmtB(r.bench)}`;
  const lines = ['  прогон  perf   LCP      TBT        bench'];
  runs.forEach((r, i) => lines.push(row(String(i + 1), r)));
  lines.push(row('медиана', summary.median));
  const spread = summary.tbtSpread === null ? '—' : `${Math.round(summary.tbtSpread)} мс`;
  lines.push(`  разброс TBT (max−min): ${spread}`);
  lines.push(summary.noisy
    ? `  СТЕНД ШУМИТ — балл не принимать: ${summary.reasons.join('; ')}`
    : `  стенд тихий (bench ≥${NOISE_BENCH_MIN}, разброс TBT ≤${NOISE_TBT_SPREAD_MAX} мс) — балл можно принимать`);
  return lines.join('\n');
}

/** Значение флага `--name value` или `--name=value` (значение может содержать `=`). */
export function argValue(argv, name) {
  const idx = argv.findIndex((a) => a === name || a.startsWith(`${name}=`));
  if (idx === -1) return null;
  const a = argv[idx];
  return a.includes('=') ? a.slice(a.indexOf('=') + 1) : (argv[idx + 1] ?? null);
}

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

function runLighthouse(targetUrl, outPath) {
  const lhArgs = [
    '--yes',
    'lighthouse',
    targetUrl,
    '--output=json',
    `--output-path=${outPath}`,
    '--chrome-flags="--headless --no-sandbox --disable-gpu"',
    '--only-categories=performance,accessibility,best-practices,seo',
    '--quiet',
  ];
  return new Promise((resolve) => {
    const lh = spawn('npx', lhArgs, { cwd: ROOT, stdio: 'inherit', shell: true });
    lh.on('close', resolve);
  });
}

async function run() {
  const targetUrl = argValue(process.argv, '--url') || `http://localhost:${PORT}`;
  const runsArg = Number.parseInt(argValue(process.argv, '--runs') ?? '', 10);
  const runCount = Number.isInteger(runsArg) && runsArg > 0 ? runsArg : DEFAULT_RUNS;
  const isLocal = targetUrl.includes(`localhost:${PORT}`) || targetUrl.includes(`127.0.0.1:${PORT}`);

  // ── 1. Start server (if local) ──────────────────────────
  let server = null;
  if (isLocal) {
    console.log(`[lhci] Starting server on http://localhost:${PORT} ...`);
    server = spawn(
      process.execPath,
      ['server.js'],
      {
        env:   { ...process.env, PORT: String(PORT) },
        cwd:   ROOT,
        stdio: 'ignore',
      }
    );
    server.on('error', (err) => console.error('[lhci] server error:', err.message));

    // Give server time to bind
    await wait(2500);
  }

  // ── 2. Run Lighthouse N times ────────────────────────────
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const runs = [];
  const paths = [];
  try {
    for (let i = 1; i <= runCount; i++) {
      const outPath = path.join(REPORT_DIR, `lighthouse-${i}.json`);
      console.log(`[lhci] Run ${i}/${runCount} against ${targetUrl}...`);
      const lhExit = await runLighthouse(targetUrl, outPath);
      if (lhExit !== 0 || !fs.existsSync(outPath)) {
        console.error(`\n[lhci] lighthouse run ${i} failed (exit ${lhExit})`);
        return 1;
      }
      runs.push(extractRun(JSON.parse(fs.readFileSync(outPath, 'utf8'))));
      paths.push(outPath);
    }
  } finally {
    // ── 3. Stop server ─────────────────────────────────────
    if (server) server.kill();
  }

  // ── 4. Summary + bench verdict ───────────────────────────
  const summary = summarizeRuns(runs);
  console.log(`\n[lhci] ${runCount} прогонов, ${targetUrl}:`);
  console.log(formatSummary(runs, summary));
  if (isLocal) console.log('  (локально HTTP/1.1 — сравнивать только дельту, не балл)');

  // Отчёт медианного по perf прогона — в lighthouse.json (как раньше один файл)
  const byPerf = runs.map((r, i) => [r.performance ?? -1, i]).sort((a, b) => a[0] - b[0]);
  const medianIdx = byPerf[Math.floor((byPerf.length - 1) / 2)][1];
  fs.copyFileSync(paths[medianIdx], REPORT_PATH);

  // ── 5. Thresholds on the median ──────────────────────────
  let failed = false;
  console.log('\n[lhci] Scores (median):');
  for (const [key, min] of Object.entries(THRESHOLDS)) {
    const score = summary.median[key] ?? 0;
    const pass  = score >= min;
    const mark  = pass ? 'PASS' : 'FAIL';
    console.log(`  ${mark}  ${key.padEnd(18)} ${String(Math.round(score)).padStart(3)}  (threshold: ${min})`);
    if (!pass) failed = true;
  }

  console.log(`\n[lhci] Reports: ${REPORT_DIR}${path.sep}lighthouse-1..${runCount}.json; median run → ${REPORT_PATH}`);
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error('[lhci] Fatal:', err.message);
      process.exit(1);
    });
}
