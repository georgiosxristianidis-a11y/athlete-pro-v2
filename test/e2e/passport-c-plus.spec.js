// @ts-check
/**
 * PASSPORT-C+ Core (PR 1, flag: `passport-c-plus`, default OFF).
 * Проверки на 375×812:
 *  - flag OFF: легаси-Профиль (`.pp-hero-v2`), `.pc-root` отсутствует, 0 ошибок, overflowX = 0
 *  - flag ON Dark: обложка Flighty, кривая тоннажа, смена периода без пересборки DOM, скрин
 *  - flag ON Light Paper: корректная тема `:root[data-theme='light']`, overflowX = 0, скрин
 *  - Лаборатория: `passport-c-plus` первый тумблер (индекс 0), живое переключение без релоада
 */
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SHOT_DIR = process.env.PC_SHOT_DIR || '';

/** @param {import('@playwright/test').Page} page */
async function waitForBoot(page) {
  await page.waitForFunction(
    () => {
      const nav = document.getElementById('nav');
      return (nav && nav.offsetHeight > 0) || document.getElementById('loading')?.classList.contains('hidden');
    },
    { timeout: 12000 }
  );
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ enabled: boolean, theme?: 'dark'|'light', lang?: 'ru'|'en'|'el', seed?: boolean }} opts
 */
async function openProfile(page, opts) {
  const { enabled, theme = 'dark', lang = 'ru', seed = true } = opts;
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(
    ({ on, th }) => {
      localStorage.setItem('ap-flag-passport-c-plus', on ? '1' : '0');
      localStorage.setItem('ap-theme', th);
    },
    { on: enabled, th: theme }
  );

  await page.goto(BASE);
  await waitForBoot(page);

  await page.evaluate(
    async ({ l, th, doSeed }) => {
      const { DB } = await import('/js/db.js');
      await DB.Settings.set('onboarding-complete', true);
      await DB.Settings.set('lang', l);
      await DB.Settings.set('profile.name', 'Александр');
      await DB.Settings.set('profile.dob', '1993-05-14');
      await DB.Settings.set('profile.sex', 'm');
      await DB.Settings.set('profile.experienceYears', 4);
      await DB.Settings.set('profile.goal', 'strength');
      await DB.Metrics.save(82, 181);
      await DB.OneRM.update('Barbell Bench Press', 120, 1);
      await DB.OneRM.update('Barbell Back Squat', 155, 1);
      await DB.OneRM.update('Deadlift (Conventional)', 190, 1);
      localStorage.setItem('ap-theme', th);
      document.documentElement.dataset.theme = th;

      if (doSeed) {
        const now = Date.now();
        const day = 86_400_000;
        const curYear = new Date(now).getFullYear();
        const fixtures = [
          { id: 'pc-y-prev2', ts: Date.UTC(curYear - 2, 5, 10, 10, 0), ton: 9400, dur: 3600_000, prs: [], w: 95 },
          { id: 'pc-y-prev1-a', ts: Date.UTC(curYear - 1, 3, 12, 10, 0), ton: 11800, dur: 3900_000, prs: [{ exercise: 'Bench Press', weight: 105, reps: 3 }], w: 105 },
          { id: 'pc-y-prev1-b', ts: Date.UTC(curYear - 1, 9, 20, 10, 0), ton: 12600, dur: 4100_000, prs: [], w: 107.5 },
          { id: 'pc-c-1', ts: now - 35 * day, ton: 13200, dur: 4000_000, prs: [], w: 110 },
          { id: 'pc-c-2', ts: now - 28 * day, ton: 14100, dur: 4200_000, prs: [], w: 112.5 },
          { id: 'pc-c-3', ts: now - 21 * day, ton: 13600, dur: 3800_000, prs: [], w: 112.5 },
          { id: 'pc-c-4', ts: now - 16 * day, ton: 15200, dur: 4300_000, prs: [{ exercise: 'Squat', weight: 145, reps: 3 }], w: 115 },
          { id: 'pc-c-5', ts: now - 14 * day, ton: 14800, dur: 4100_000, prs: [], w: 115 },
          { id: 'pc-c-6', ts: now - 9 * day, ton: 16400, dur: 4400_000, prs: [], w: 117.5 },
          { id: 'pc-c-7', ts: now - 7 * day, ton: 15900, dur: 3900_000, prs: [], w: 117.5 },
          { id: 'pc-c-8', ts: now - 2 * day, ton: 17100, dur: 4500_000, prs: [{ exercise: 'Bench Press', weight: 120, reps: 3 }], w: 120 },
        ];
        for (const f of fixtures) {
          await DB.Workouts.save({
            id: f.id,
            type: 'push',
            timestamp: f.ts,
            tonnage: f.ton,
            duration: f.dur,
            prs: f.prs,
            exercises: [{ name: 'Bench Press', sets: [{ weight: f.w, reps: 3, done: true }] }],
          });
        }
      }
    },
    { l: lang, th: theme, doSeed: seed }
  );

  await page.reload();
  await waitForBoot(page);
  await page.waitForFunction(() => !document.getElementById('onboarding-overlay'), { timeout: 20000 });
  await page.locator('button[data-s="s-profile"]').click();
  await expect(page.locator('#s-profile')).toHaveClass(/active/, { timeout: 6000 });
}

test.describe('Passport C+ Core (PR 1)', () => {
  test('flag OFF parity: legacy hero rendered, no .pc-root, 0 errors, no overflow', async ({ page }) => {
    /** @type {string[]} */
    const consoleErrors = [];
    /** @type {string[]} */
    const pageErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await openProfile(page, { enabled: false, theme: 'dark', lang: 'ru', seed: true });
    await expect(page.locator('#profile-passport .pp-hero-v2')).toBeVisible({ timeout: 6000 });
    await expect(page.locator('#profile-passport .pp-bento')).toBeVisible();
    await expect(page.locator('#profile-passport .pc-root')).toHaveCount(0);

    const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowX).toBeLessThanOrEqual(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('flag ON Dark (375x812): Passport C+, in-place period switch, 0 errors, screenshot', async ({ page }) => {
    /** @type {string[]} */
    const consoleErrors = [];
    /** @type {string[]} */
    const pageErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await openProfile(page, { enabled: true, theme: 'dark', lang: 'ru', seed: true });
    const root = page.locator('#profile-passport .pc-root');
    await expect(page.locator('#profile-passport .pp-hero-v2')).toBeVisible({ timeout: 6000 });
    await expect(page.locator('#profile-passport .pp-bento')).toHaveCount(0);
    await expect(root).toBeVisible({ timeout: 6000 });
    await expect(page.locator('#profile-passport .pc-curve-svg')).toBeVisible();
    await expect(page.locator('#profile-passport .pc-art-tile')).toHaveCount(3);
    await expect(page.locator('#profile-passport .pc-day-dot')).toHaveCount(7);

    // Record live DOM node identity and "All" workouts count
    await page.evaluate(() => {
      /** @type {any} */ (window).__pcRootRef = document.querySelector('#profile-passport .pc-root');
      /** @type {any} */ (window).__pcKpiRef = document.querySelector('[data-pc-kpi="workouts"]');
    });
    const allWorkouts = await page.locator('[data-pc-kpi="workouts"]').textContent();
    expect(Number(allWorkouts)).toBe(11);

    const curYear = String(new Date().getFullYear());
    await page.locator(`.pc-scope-btn[data-scope="${curYear}"]`).click();
    await expect(page.locator('[data-pc-kpi="workouts"]')).toHaveText('8');
    await expect(page.locator(`.pc-scope-btn[data-scope="${curYear}"]`)).toHaveAttribute('aria-selected', 'true');

    // Verify DOM node identity preserved (no innerHTML rebuild!)
    const sameNodes = await page.evaluate(() => ({
      rootSame: /** @type {any} */ (window).__pcRootRef === document.querySelector('#profile-passport .pc-root'),
      kpiSame: /** @type {any} */ (window).__pcKpiRef === document.querySelector('[data-pc-kpi="workouts"]'),
    }));
    expect(sameNodes).toEqual({ rootSame: true, kpiSame: true });

    // Switch back to "All" before capture
    await page.locator('.pc-scope-btn[data-scope="all"]').click();
    await expect(page.locator('[data-pc-kpi="workouts"]')).toHaveText('11');

    // Verify 44px touch targets on primary interactive C+ buttons
    const minHeights = await page.evaluate(() => {
      const sels = ['.pc-scope-btn', '.pc-crown-top', '.pc-artifacts-entry'];
      return sels.map((s) => {
        const el = document.querySelector(s);
        return { s, h: el ? el.getBoundingClientRect().height : 0 };
      });
    });
    for (const item of minHeights) {
      expect(item.h, `${item.s} touch height`).toBeGreaterThanOrEqual(44);
    }

    const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowX).toBeLessThanOrEqual(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-plus-dark.png'), fullPage: false });
      await page.evaluate(() => document.querySelector('#s-profile')?.scrollTo(0, 500));
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-plus-dark-lower.png'), fullPage: false });
    }
  });

  test('flag ON Light Paper (375x812): light tokens applied, 0 errors, no overflow, screenshot', async ({ page }) => {
    /** @type {string[]} */
    const consoleErrors = [];
    /** @type {string[]} */
    const pageErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await openProfile(page, { enabled: true, theme: 'light', lang: 'ru', seed: true });
    await expect(page.locator('#profile-passport .pc-root')).toBeVisible({ timeout: 6000 });
    const themeAttr = await page.evaluate(() => document.documentElement.dataset.theme);
    expect(themeAttr).toBe('light');

    const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowX).toBeLessThanOrEqual(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-plus-light.png'), fullPage: false });
      await page.evaluate(() => document.querySelector('#s-profile')?.scrollTo(0, 500));
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-plus-light-lower.png'), fullPage: false });
    }
  });

  test('Lab drawer: passport-c-plus is first toggle (index 0) and switches Passport live', async ({ page }) => {
    await openProfile(page, { enabled: false, theme: 'dark', lang: 'ru', seed: true });
    await expect(page.locator('#profile-passport .pc-root')).toHaveCount(0);

    // 5 taps on version stamp unlock Lab drawer
    const stamp = page.locator('#app-build-stamp');
    await stamp.scrollIntoViewIfNeeded();
    for (let i = 0; i < 5; i++) await stamp.click();
    await expect(page.locator('#profile-lab-block')).toBeVisible({ timeout: 5000 });

    const firstSwitchId = await page.locator('#profile-lab [id^="sw-lab-"]').first().getAttribute('id');
    expect(firstSwitchId).toBe('sw-lab-passport-c-plus');

    await page.locator('[data-action="settings:toggleLab"][data-flag="passport-c-plus"]').click();
    await expect(page.locator('#profile-passport .pc-root')).toBeVisible({ timeout: 6000 });
    await expect(page.locator('#profile-passport .pp-bento')).toHaveCount(0);

    await page.locator('[data-action="settings:toggleLab"][data-flag="passport-c-plus"]').click();
    await expect(page.locator('#profile-passport .pp-bento')).toBeVisible({ timeout: 6000 });
    await expect(page.locator('#profile-passport .pc-root')).toHaveCount(0);
  });

  test('PR 2 Trophies screen (Dark + Light, 375x812): 7 week dots, curve, 6 ladders, nav:back, >=44px targets', async ({ page }) => {
    /** @type {string[]} */
    const consoleErrors = [];
    /** @type {string[]} */
    const pageErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await openProfile(page, { enabled: true, theme: 'dark', lang: 'ru', seed: true });
    await expect(page.locator('#profile-passport .pc-artifacts-entry')).toBeVisible({ timeout: 6000 });

    await page.locator('#profile-passport .pc-artifacts-entry').click();
    await expect(page.locator('#s-passport-trophies')).toHaveClass(/active/, { timeout: 6000 });
    await expect(page.locator('#s-passport-trophies .pc-trophies-root')).toBeVisible();
    await expect(page.locator('#s-passport-trophies .pc-day-dot')).toHaveCount(7);
    await expect(page.locator('#s-passport-trophies .pc-curve-svg')).toBeVisible();
    await expect(page.locator('#s-passport-trophies .pc-ladder-card')).toHaveCount(6);

    const targets = await page.evaluate(() => {
      const back = document.querySelector('#s-passport-trophies [data-action="nav:back"]');
      const cards = [...document.querySelectorAll('#s-passport-trophies .pc-ladder-card')];
      return {
        backW: back ? back.getBoundingClientRect().width : 0,
        backH: back ? back.getBoundingClientRect().height : 0,
        minCardH: Math.min(...cards.map((c) => c.getBoundingClientRect().height)),
        metals: cards.map((c) => /** @type {HTMLElement} */ (c).dataset.metal),
      };
    });
    expect(targets.backW).toBeGreaterThanOrEqual(44);
    expect(targets.backH).toBeGreaterThanOrEqual(44);
    expect(targets.minCardH).toBeGreaterThanOrEqual(44);
    for (const m of targets.metals) {
      expect(['graphite', 'silver', 'steel', 'platinum', 'gold']).toContain(m);
    }

    const overflowDark = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowDark).toBeLessThanOrEqual(0);

    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-trophies-dark.png'), fullPage: false });
      await page.evaluate(() => document.querySelector('#s-passport-trophies')?.scrollTo(0, 420));
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-trophies-dark-ladders.png'), fullPage: false });
    }

    // Verify Light theme on Trophies screen
    await page.evaluate(() => {
      localStorage.setItem('ap-theme', 'light');
      document.documentElement.dataset.theme = 'light';
    });
    const overflowLight = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowLight).toBeLessThanOrEqual(0);

    if (SHOT_DIR) {
      await page.evaluate(() => document.querySelector('#s-passport-trophies')?.scrollTo(0, 0));
      await page.waitForTimeout(120);
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-trophies-light.png'), fullPage: false });
    }

    // Verify nav:back returns to Profile
    await page.locator('#s-passport-trophies [data-action="nav:back"]').click();
    await expect(page.locator('#s-profile')).toHaveClass(/active/, { timeout: 6000 });
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
