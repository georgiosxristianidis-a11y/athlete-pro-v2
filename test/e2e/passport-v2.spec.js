// @ts-check
import { test, expect } from '@playwright/test';
import path from 'node:path';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOT_DIR = process.env.PW_SHOT_DIR || '';

/** @param {import('@playwright/test').Page} page */
async function bootApp(page, { flagOn = true, seedWorkouts = false } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript((on) => {
    if (on) localStorage.setItem('ap-flag-passport-v2', '1');
    else localStorage.removeItem('ap-flag-passport-v2');
  }, flagOn);
  await page.goto(BASE);
  await page.waitForFunction(
    () =>
      (document.getElementById('nav')?.offsetHeight ?? 0) > 0 ||
      document.getElementById('loading')?.classList.contains('hidden') ||
      Boolean(document.getElementById('onboarding-overlay')),
    { timeout: 12000 },
  );

  await page.evaluate(
    async ({ seedWorkouts: seed }) => {
      const { DB } = await import('/js/db.js');
      await DB.Settings.set('onboarding-complete', true);
      await DB.Settings.set('profile.name', 'Gio');
      await DB.Settings.set('profile.sex', 'm');
      await DB.Settings.set('profile.dob', '1994-05-10');
      await DB.Settings.set('profile.experienceYears', 3);
      await DB.Settings.set('lang', 'ru');
      await DB.Metrics.save(82, 180);

      if (seed) {
        const now = Date.now();
        const DAY = 86400000;
        const sample = [
          {
            id: 'w-2025-1',
            timestamp: Date.UTC(2025, 9, 12, 10, 0),
            type: 'push',
            tonnage: 12000,
            duration: 3600000,
            prs: [{ exercise: 'Bench Press', weight: 95, reps: 5 }],
            exercises: [{ name: 'Bench Press', sets: [{ weight: 95, reps: 5, done: true }] }],
          },
          {
            id: 'w-2026-1',
            timestamp: now - 8 * DAY,
            type: 'push',
            tonnage: 14500,
            duration: 4200000,
            prs: [{ exercise: 'Bench Press', weight: 100, reps: 5 }],
            exercises: [{ name: 'Bench Press', sets: [{ weight: 100, reps: 5, done: true }] }],
          },
          {
            id: 'w-2026-2',
            timestamp: now - 7 * DAY,
            type: 'legs',
            tonnage: 18000,
            duration: 4500000,
            prs: [{ exercise: 'Squat', weight: 130, reps: 5 }],
            exercises: [{ name: 'Squat', sets: [{ weight: 130, reps: 5, done: true }] }],
          },
          {
            id: 'w-2026-3',
            timestamp: now - 1 * DAY,
            type: 'push',
            tonnage: 15500,
            duration: 3900000,
            prs: [{ exercise: 'Bench Press', weight: 105, reps: 4 }],
            exercises: [{ name: 'Bench Press', sets: [{ weight: 105, reps: 4, done: true }] }],
          },
          {
            id: 'w-2026-4',
            timestamp: now - 2 * 3600000,
            type: 'pull',
            tonnage: 13000,
            duration: 3600000,
            prs: [],
            exercises: [{ name: 'Barbell Row', sets: [{ weight: 85, reps: 8, done: true }] }],
          },
        ];
        for (const w of sample) await DB.Workouts.save(w);
      }
    },
    { seedWorkouts },
  );

  // WebKit при reload() иногда обрывает ленивый import() со старой pre-seed страницы:
  // очищаем буфер при старте нового документа, чтобы ловить только ошибки живой сессии.
  page.once('domcontentloaded', () => {
    errors.length = 0;
  });
  await page.reload();
  await page.waitForFunction(() => (document.getElementById('nav')?.offsetHeight ?? 0) > 0, { timeout: 12000 });
  await page.evaluate(() => /** @type {any} */ (window).Nav.go('s-profile'));
  await page.waitForSelector('#profile-passport > *', { timeout: 10000 });
  return errors;
}

test('passport-v2 OFF: легаси Профиль не сломан', async ({ page }) => {
  const errors = await bootApp(page, { flagOn: false, seedWorkouts: true });
  await expect(page.locator('.pp-hero-v2')).toBeVisible();
  await expect(page.locator('.pp-bento')).toBeVisible();
  await expect(page.locator('[data-passport-v2="1"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('passport-v2 ON + 0 тренировок: Чистый бланк паспорта и CTA в Train', async ({ page }) => {
  const errors = await bootApp(page, { flagOn: true, seedWorkouts: false });
  await expect(page.locator('.pp2-card--blank')).toBeVisible();
  const cta = page.locator('.pp2-cta');
  await expect(cta).toBeVisible();
  const box = await cta.boundingBox();
  expect(box && box.height >= 44).toBe(true);
  await cta.click();
  await expect(page.locator('#s-train')).toHaveClass(/active/);
  expect(errors).toEqual([]);
});

test('passport-v2 ON + данные 2025/2026: живой свитч без innerHTML, Dark/Light, тап-зоны ≥44px', async ({ page }) => {
  const errors = await bootApp(page, { flagOn: true, seedWorkouts: true });

  await expect(page.locator('[data-passport-v2="1"]')).toBeVisible();
  await expect(page.locator('.pp-bento')).toHaveCount(0);
  await expect(page.locator('.pp2-trophy-btn')).toHaveCount(3);
  await expect(page.locator('.pp2-trophy-btn use')).toHaveCount(0);
  await expect(page.locator('.pp2-bam-svg')).toBeVisible();

  // Нет горизонтального переполнения на 375px
  const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollW).toBeLessThanOrEqual(375);

  // Все ключевые кнопки ≥ 44px по высоте
  for (const sel of ['.pp2-kpi', '.pp2-scope-btn', '.pp2-crown', '.pp2-streak-chip', '.pp2-trophy-btn', '.pp2-vault-btn']) {
    const boxes = await page.locator(sel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    expect(boxes.length).toBeGreaterThan(0);
    for (const h of boxes) expect(h, `${sel} height`).toBeGreaterThanOrEqual(43.5);
  }

  if (SHOT_DIR) {
    await page.screenshot({ path: path.join(SHOT_DIR, 'passport-v2-dark.png'), fullPage: false });
  }

  // Motion Law #6: узел #pp2-kpi-workouts остаётся тем же DOM-объектом при смене периода
  await page.evaluate(() => {
    /** @type {any} */ (window).__kpiRef = document.getElementById('pp2-kpi-workouts');
  });
  await expect(page.locator('#pp2-kpi-workouts')).toHaveText('5');

  const yearBtn = page.locator('.pp2-scope-btn[data-scope="2026"]');
  await yearBtn.click();
  await expect(page.locator('#pp2-kpi-workouts')).toHaveText('4');
  await expect(page.locator('#pp2-pace')).toBeVisible();

  const sameNode = await page.evaluate(
    () => /** @type {any} */ (window).__kpiRef === document.getElementById('pp2-kpi-workouts'),
  );
  expect(sameNode).toBe(true);

  // Все 3 мини-кубка после смены периода остались настоящими видимыми SVG (namespace + размер ≥ 39px)
  const svgsAfterSwitch = await page.locator('.pp2-trophy-btn svg').evaluateAll((els) =>
    els.map((e) => ({
      ns: e.namespaceURI,
      w: e.getBoundingClientRect().width,
      h: e.getBoundingClientRect().height,
    })),
  );
  expect(svgsAfterSwitch).toHaveLength(3);
  for (const s of svgsAfterSwitch) {
    expect(s.ns).toBe('http://www.w3.org/2000/svg');
    expect(s.w).toBeGreaterThanOrEqual(39);
    expect(s.h).toBeGreaterThanOrEqual(39);
  }

  // Light Mode (#f5f6f8) — проверка живой перекраски --tr-rim и скриншот
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  const rim = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--tr-rim').trim(),
  );
  expect(rim).toContain('34, 51, 68');

  if (SHOT_DIR) {
    await page.screenshot({ path: path.join(SHOT_DIR, 'passport-v2-light.png'), fullPage: false });
  }

  // Zero Dead Taps: KPI «Тренировки» ведёт в журнал
  await page.locator('.pp2-kpi[data-action="pp2:openJournal"]').click();
  await expect(page.locator('#s-journal')).toHaveClass(/active/);

  expect(errors).toEqual([]);
});
