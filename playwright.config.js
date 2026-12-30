// @ts-check
import { defineConfig, devices } from '@playwright/test';

// E2E-1: один адрес на всё — и `page.goto(BASE)` в спеках, и `request.*` через
// `use.baseURL`. Тот же дефолт, что у `const BASE` в test/e2e/*.spec.js.
// 20.09 `request.get('/sw.js')` при `E2E_BASE=…:3001` ушёл на прибитый :3000
// и получил HTML чужого приложения.
const E2E_BASE = process.env.E2E_BASE || '';
const BASE_URL = E2E_BASE || 'http://localhost:3000';

/**
 * Безопасный разбор PW_WORKERS: Number('abc')/'50%' даёт NaN, на котором цикл
 * создания слотов в Playwright даёт 0 воркеров (зависание), а 0/-1 роняет конфиг.
 * @param {string|undefined} raw
 * @param {string|undefined} isCi
 * @returns {number|string|undefined}
 */
export function resolveWorkers(raw = process.env.PW_WORKERS, isCi = process.env.CI) {
  const trimmed = String(raw ?? '').trim();
  if (trimmed) {
    const pct = trimmed.match(/^(\d+)%$/);
    if (pct && Number(pct[1]) > 0) return trimmed;
    const n = Number(trimmed);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return isCi ? undefined : 3;
}

export default defineConfig({
  testDir: './test/e2e',
  timeout: 30000,
  retries: 1,
  // На многоядерной локальной машине (16 потоков → 8 воркеров) запись zip-трейсов
  // retain-on-first-failure на каждом тесте роняет teardown контекста по 30-с таймауту.
  // В CI раннер 2–4 ядра; локально ограничиваем до 3 (переопределяется PW_WORKERS).
  workers: resolveWorkers(),
  // JSON — для scripts/e2e-flaky-summary.mjs (сводка флаков в CI). Лежит в outputDir,
  // не в папке html-отчёта: html-репортер чистит свою папку в onEnd.
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'test/e2e/report' }],
    ['json', { outputFile: 'test-results/e2e-results.json' }],
  ],
  use: {
    baseURL: BASE_URL,
    headless: true,
    viewport: { width: 412, height: 915 }, // Pixel 7 — mobile form factor
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    ignoreHTTPSErrors: true,
    // Трейс пишется на первой попытке каждого теста и остаётся, только если она
    // упала — у флака это и есть момент падения (on-first-retry давал трейс
    // ретрая, который часто проходит). Ретраи трейс не пишут. html-репортер
    // копирует его в test/e2e/report/data/ — уезжает в артефакт playwright-report.
    trace: 'retain-on-first-failure',
  },
  // `E2E_BASE` задан → сервер держит человек, свой не поднимаем вовсе.
  // Не задан → поднимаем СВОЙ на :3000. `reuseExistingServer: false`: занятый
  // порт = громкий отказ «http://localhost:3000 is already used», а не молчаливый
  // прогон против чужого (20.09 там сидел Work Tracker Pro — 25 красных из мусора).
  // `!process.env.CI` из доки Playwright здесь не годится: локально CI не задан →
  // true → тот самый реюз. В CI порт свободен, поведение прежнее.
  webServer: E2E_BASE ? undefined : {
    command: 'node server.js',
    env: { PORT: '3000' }, // e2e stays isolated on 3000; dev/phone default is 3001
    url: 'http://localhost:3000',
    reuseExistingServer: false,
    timeout: 10000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Pixel 7'] },
    },
    // LAUNCH-7: second engine, not a replacement. iPhone 13 is a mobile
    // WebKit profile (Safari UA, 390×664 chrome-aware viewport). Pixel 7
    // on WebKit would still be an Android UA and miss the iPhone layout.
    {
      name: 'webkit',
      use: { ...devices['iPhone 13'] },
    },
  ],
});
