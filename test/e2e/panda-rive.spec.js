// @ts-check
/** PANDA-RIVE с флагом ON: кнопка, P.A.N.D.A. Core, пустой главный; паузы; откат на видео. */
import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
// WebKit: запросы через service worker идут мимо page.route, перехват рантайма не срабатывал.
test.use({ serviceWorkers: 'block' });
const LIVE = '.panda-rive-canvas:not([style*="hidden"])';

async function boot(page, { sessions = 0 } = {}) {
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('request', (r) => {
    const url = r.url();
    if (/^https?:/.test(url) && new URL(url).origin !== new URL(BASE).origin) problems.push(`external: ${url}`);
  });
  await page.addInitScript(() => localStorage.setItem('ap-flag-panda-rive', '1'));
  await page.goto(BASE);
  await page.waitForFunction(() => document.getElementById('nav')?.offsetHeight || document.getElementById('loading')?.classList.contains('hidden'), null, { timeout: 12000 });
  await page.evaluate(async (n) => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('onboarding-complete', true);
    for (let i = 0; i < n; i++) {
      await DB.Workouts.save({
        id: `rive-${i}`, type: 'push', timestamp: Date.now() - (i * 3 + 1) * 86_400_000, tonnage: 4200, duration: 3_200_000,
        exercises: [{ name: 'Bench Press', sets: [{ weight: 90, reps: 5, done: true }] }],
      });
    }
  }, sessions);
  await page.reload();
  // Перезагрузка обрывает импорты первой, подготовительной страницы; WebKit пишет это как ошибку.
  problems.length = 0;
  await page.waitForFunction(() => document.getElementById('nav')?.offsetHeight, null, { timeout: 12000 });
  return problems;
}

/** Доля непрозрачных пикселей: 0 = пустой canvas. */
const painted = (page, sel) => page.evaluate((s) => {
  const src = /** @type {HTMLCanvasElement|null} */ (document.querySelector(s));
  if (!src?.width) return 0;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
  ctx.drawImage(src, 0, 0, 64, 64);
  const { data } = ctx.getImageData(0, 0, 64, 64);
  let lit = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] && data[i] + data[i + 1] + data[i + 2] > 60) lit++;
  return lit / 4096;
}, sel);

test('пустой главный: Rive вместо видео, кнопка спрятана', async ({ page }) => {
  const problems = await boot(page);
  await expect(page.locator(`.empty-dash-mascot ${LIVE}`)).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.empty-dash-mascot video')).toHaveCount(0);
  await expect(page.locator('#claude-fab')).toBeHidden();
  await expect.poll(() => painted(page, '.empty-dash-mascot .panda-rive-canvas')).toBeGreaterThan(0.1);
  expect(problems).toEqual([]);
});

test('кнопка и Core: морда нарисована, зеркало шапки тоже, кнопка в Core на паузе', async ({ page }) => {
  const problems = await boot(page, { sessions: 6 });
  await expect(page.locator(`#claude-fab ${LIVE}`)).toBeVisible({ timeout: 15000 });
  await expect.poll(() => painted(page, '#claude-fab .panda-rive-canvas')).toBeGreaterThan(0.1);
  await page.evaluate(() => /** @type {any} */ (window).Nav.go('s-intel'));
  await expect(page.locator(`#intel-hero-orb ${LIVE}`)).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#intel-hero-orb .panda-rig-canvas')).toHaveCount(0);
  await expect.poll(() => painted(page, '#intel-hero-orb .panda-rive-canvas')).toBeGreaterThan(0.1);
  await expect.poll(() => painted(page, '#intel-compact-canvas')).toBeGreaterThan(0.1);
  const fabPaused = () => page.evaluate(() => /** @type {any} */ (document.getElementById('claude-fab-container'))._mascotCtrl.isPaused());
  expect(await fabPaused()).toBe(true);
  await page.evaluate(() => /** @type {any} */ (window).Nav.go('s-stats'));
  await expect.poll(fabPaused).toBe(false);
  expect(problems).toEqual([]);
});

test('рантайм не загрузился: на пустом главном возвращается прежний маскот', async ({ page }) => {
  await page.route('**/assets/panda-rive/*.js', (r) => r.abort());
  await boot(page);
  await expect(page.locator('.empty-dash-mascot video')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.panda-rive-canvas')).toHaveCount(0);
});
