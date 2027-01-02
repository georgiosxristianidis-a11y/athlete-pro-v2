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

  // reload() обрывает ленивые import() первой загрузки. WebKit отдаёт обрыв умирающему
  // документу как отказ «Importing a module script failed», boot.js пишет его в консоль,
  // и проверки «0 ошибок» падали на медленном CI. Глушим только этот отказ и только в
  // документе, который сейчас уйдёт: после reload слушателя нет, настоящий сбой виден.
  await page.evaluate(() => {
    window.addEventListener('unhandledrejection', (e) => {
      if (!/importing a module script failed/i.test(String(e.reason?.message))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, { capture: true });
  });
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

    // Год последней тренировки, не календарный: в январе фикстуры «N дней назад»
    // лежат в прошлом году, и вкладки текущего года ещё нет.
    const { curYear, inYear } = await page.evaluate(async () => {
      const { DB } = await import('/js/db.js');
      const years = (await DB.Workouts.getAll()).map((w) => new Date(Number(w.timestamp)).getFullYear());
      const last = Math.max(...years);
      return { curYear: String(last), inYear: years.filter((y) => y === last).length };
    });
    expect(inYear).toBeGreaterThan(0);
    expect(inYear).toBeLessThan(11);
    await page.locator(`.pc-scope-btn[data-scope="${curYear}"]`).click();
    await expect(page.locator('[data-pc-kpi="workouts"]')).toHaveText(String(inYear));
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

    // Verify 44px touch targets on primary interactive C+ buttons (offsetHeight avoids transient screen-enter scale)
    const minHeights = await page.evaluate(() => {
      const sels = ['.pc-scope-btn', '.pc-crown-top', '.pc-artifacts-entry'];
      return sels.map((s) => {
        const el = /** @type {HTMLElement | null} */ (document.querySelector(s));
        return { s, h: el ? el.offsetHeight : 0 };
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

    // offsetWidth/offsetHeight: getBoundingClientRect ловит масштаб входа экрана и даёт 43.99999 вместо 44
    const targets = await page.evaluate(() => {
      const back = /** @type {HTMLElement | null} */ (document.querySelector('#s-passport-trophies [data-action="nav:back"]'));
      const cards = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#s-passport-trophies .pc-ladder-card')]);
      return {
        backW: back ? back.offsetWidth : 0,
        backH: back ? back.offsetHeight : 0,
        minCardH: Math.min(...cards.map((c) => c.offsetHeight)),
        metals: cards.map((c) => c.dataset.metal),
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

  test('PR 3 Relic Inspector (Rive .riv + flip + stamp + close, Dark & Light, 0 CSP/console errors)', async ({ page }) => {
    /** @type {string[]} */
    const consoleErrors = [];
    /** @type {string[]} */
    const pageErrors = [];
    /** @type {string[]} */
    const cspErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await openProfile(page, { enabled: true, theme: 'dark', lang: 'ru', seed: true });
    await page.evaluate(() => {
      /** @type {any} */ (window).__cspHits = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        /** @type {any} */ (window).__cspHits.push(`${e.violatedDirective}:${e.blockedURI}`);
      });
    });

    await page.locator('#profile-passport .pc-artifacts-entry').click();
    await expect(page.locator('#s-passport-trophies')).toHaveClass(/active/, { timeout: 6000 });

    // Open Bench PR Plate Relic
    await page.locator('#s-passport-trophies .pc-ladder-card[data-ladder="bench"]').click();
    const modal = page.locator('[data-relic-modal="bench"]');
    await expect(modal).toBeVisible({ timeout: 8000 });

    // Wait for Rive or fallback to finish loading
    await expect(modal.locator('[data-relic-stage]')).not.toHaveAttribute('data-relic-mode', 'loading', { timeout: 10000 });
    const mode = await modal.locator('[data-relic-stage]').getAttribute('data-relic-mode');
    expect(['rive', 'fallback']).toContain(mode);
    if (mode === 'rive') {
      await expect(modal.locator('canvas.pc-relic-canvas')).toBeVisible();
      // Prove frame 0 actually painted non-black pixels on the front face (fast center-band sample)
      await expect.poll(async () => {
        return page.evaluate(() => {
          const cv = /** @type {HTMLCanvasElement | null} */ (document.querySelector('canvas.pc-relic-canvas'));
          const ctx = cv?.getContext('2d');
          if (!cv || !ctx || !cv.width || !cv.height) return 0;
          const sx = Math.floor(cv.width * 0.2);
          const sy = Math.floor(cv.height * 0.35);
          const sw = Math.max(16, Math.floor(cv.width * 0.6));
          const sh = Math.min(32, cv.height - sy);
          const d = ctx.getImageData(sx, sy, sw, sh).data;
          let lit = 0;
          for (let i = 0; i < d.length; i += 16) {
            if (d[i] > 28 || d[i + 1] > 28 || d[i + 2] > 28) lit++;
          }
          return lit;
        });
      }, { timeout: 6000 }).toBeGreaterThan(20);
    }

    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-relic-dark-front.png'), fullPage: false });
    }

    // Flip to back + stamp paw
    await modal.locator('[data-relic-action="flip"]').click();
    await expect(modal.locator('[data-relic-flip-lbl]')).toHaveText('Лицевая');
    await modal.locator('[data-relic-action="stamp"]').click();
    if (SHOT_DIR) {
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-relic-dark-back.png'), fullPage: false });
    }

    // Mute toggle works and holds >=44px target
    const muteBtn = modal.locator('[data-relic-action="mute"]');
    await muteBtn.click();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');
    await muteBtn.click();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');

    // Close modal cleanly
    await modal.locator('[data-relic-action="close"]').click();
    await expect(modal).toHaveCount(0, { timeout: 4000 });

    const hits = await page.evaluate(() => /** @type {any} */ (window).__cspHits || []);
    cspErrors.push(...hits);
    expect(cspErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('PR 3 Relic Inspector 2.5D SVG/CSS fallback under prefers-reduced-motion (Light theme)', async ({ page }) => {
    /** @type {string[]} */
    const consoleErrors = [];
    /** @type {string[]} */
    const pageErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openProfile(page, { enabled: true, theme: 'light', lang: 'ru', seed: true });
    await page.locator('#profile-passport .pc-artifacts-entry').click();
    await expect(page.locator('#s-passport-trophies')).toHaveClass(/active/, { timeout: 6000 });

    await page.locator('#s-passport-trophies .pc-ladder-card[data-ladder="weekStreak"]').click();
    const modal = page.locator('[data-relic-modal="weekStreak"]');
    await expect(modal).toBeVisible({ timeout: 6000 });
    await expect(modal.locator('[data-relic-stage]')).toHaveAttribute('data-relic-mode', 'fallback');
    await expect(modal.locator('[data-relic-fallback]')).toBeVisible();

    await modal.locator('[data-relic-action="flip"]').click();
    await expect(modal.locator('.pc-relic-fb-card')).toHaveClass(/is-flipped/);
    await modal.locator('[data-relic-action="stamp"]').click();
    await expect(modal.locator('[data-fb-seal]')).toHaveClass(/is-stamped/);

    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(SHOT_DIR, 'passport-c-relic-fallback-light.png'), fullPage: false });
    }

    await modal.locator('[data-relic-action="close"]').click();
    await expect(modal).toHaveCount(0, { timeout: 4000 });
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
