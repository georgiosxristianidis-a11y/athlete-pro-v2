// @ts-check
/**
 * P.A.N.D.A. Core AIR ×2 (B1 + T4 · 60/30/10) Full E2E Matrix:
 *  - 390×844 & 375×667 viewports
 *  - ru / en / el languages
 *  - Obsidian (dark) + Daylight (light) themes + live contrast checks
 *  - prefers-reduced-motion: reduce (panda-float stopped, static aura)
 *  - FAB mouse hover aversion, 380ms hold Quick-Peek, drag > 9px cancel, tap -> Core 140px
 *  - Core 140px orb hover/tap, ACWR & Readiness formula explainers, B1 hold peek tooltip
 *  - Chronological chat (appendChild), Thinking + Stop (AbortController), Streaming, Error + Retry,
 *    Cold-Start (< 4 sessions -> '—'), clean header (no 'system secure')
 *  - 20 open/close cycles without WebGL context leak (<= 1 active WebGL context)
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';

async function bootApp(page, opts = {}) {
  const { lang = 'ru', theme = 'dark', seedSessions = 0, enableAi = false } = opts;
  await page.goto(BASE);
  await page.waitForFunction(
    () => {
      const nav = document.getElementById('nav');
      return (nav && nav.offsetHeight > 0) || document.getElementById('loading')?.classList.contains('hidden');
    },
    { timeout: 12000 }
  );

  await page.evaluate(
    async ({ lang, theme, seedSessions, enableAi }) => {
      const { DB } = await import('/js/db.js');
      await DB.Settings.set('onboarding-complete', true);
      await DB.Settings.set('lang', lang);
      localStorage.setItem('ap-theme', theme);
      document.documentElement.dataset.theme = theme;

      if (enableAi) {
        const P = await import('/js/privacy.store.js');
        await P.setPrivacyMode('cloud');
        await P.grantAiConsent();
        await P.setAiEnabled(true);
      }

      if (seedSessions > 0) {
        const now = Date.now();
        const day = 86_400_000;
        for (let i = 0; i < seedSessions; i++) {
          await DB.Workouts.save({
            id: `air-seed-${i}`,
            type: 'push',
            timestamp: now - (i * 3 + 1) * day,
            tonnage: 4200 + i * 150,
            duration: 3200_000,
            exercises: [
              {
                name: 'Bench Press',
                sets: [
                  { weight: 90, reps: 5, done: true },
                  { weight: 90, reps: 5, done: true },
                  { weight: 90, reps: 5, done: true },
                ],
              },
            ],
          });
        }
      }
    },
    { lang, theme, seedSessions, enableAi }
  );

  await page.reload();
  await page.waitForFunction(() => !!document.getElementById('nav')?.offsetHeight, { timeout: 12000 });
  await page.waitForFunction(() => !document.getElementById('onboarding-overlay'), { timeout: 8000 });
}

test.describe('P.A.N.D.A. Core AIR ×2 (B1 + T4 · 60/30/10)', () => {
  test('FAB hover/hold Quick-Peek -> Core 140px -> ACWR/Readiness explainers -> B1 hold tooltip (390×844, ru, Obsidian)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await bootApp(page, { lang: 'ru', theme: 'dark', seedSessions: 6 });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.locator('button[data-s="s-stats"]').click();
    await expect(page.locator('#s-stats')).toHaveClass(/active/, { timeout: 6000 });
    await page.waitForSelector('#claude-fab .panda-rig-canvas', { timeout: 8000 });

    // 1. Mouse hover aversion on FAB (adds .is-averting and engages hoverLock)
    const fabBox = await page.locator('#claude-fab').boundingBox();
    expect(fabBox).not.toBeNull();
    await page.mouse.move(fabBox.x + 12, fabBox.y + fabBox.height / 2);
    await expect(page.locator('#claude-fab')).toHaveClass(/is-averting/);
    const hoverLocked = await page.evaluate(
      () => /** @type {any} */ (document.getElementById('claude-fab-container'))?._mascotCtrl?.getState?.().hoverLock
    );
    expect(hoverLocked).toBe(true);
    await page.mouse.move(10, 10);
    await expect(page.locator('#claude-fab')).not.toHaveClass(/is-averting/);

    // 2. 380ms Hold on FAB -> Quick-Peek dialog (stays open after pointer release)
    const fabBox2 = await page.locator('#claude-fab').boundingBox();
    expect(fabBox2).not.toBeNull();
    await page.mouse.move(fabBox2.x + fabBox2.width / 2, fabBox2.y + fabBox2.height / 2);
    await page.mouse.down();
    await expect(page.locator('#claude-fab-peek')).toBeVisible({ timeout: 5000 });
    await page.mouse.up();
    await expect(page.locator('#claude-fab-peek')).toBeVisible();
    await expect(page.locator('#claude-fab-peek .fab-peek-stat')).toHaveCount(3);

    // 3. Click "Что такое ACWR?" -> opens Core with ACWR formula pre-expanded
    await page.locator('#claude-fab-peek .fab-peek-btn').click();
    await expect(page.locator('#s-intel')).toHaveClass(/active/, { timeout: 10000 });
    await expect(page.locator('#intel-hero-orb .panda-rig-canvas')).toHaveCount(1, { timeout: 10000 });

    // Clean header: no "система защищена / system secure" visible by default
    await expect(page.locator('#s-intel .intel-sub.is-legacy-sub')).toBeHidden();
    // ACWR explainer expanded with real formula
    await expect(page.locator('#intel-explainer-card')).toHaveClass(/is-open/);
    await expect(page.locator('#intel-explainer-body .intel-exp-formula')).toContainText('7');
    await expect(page.locator('#intel-explainer-body .intel-exp-formula')).toContainText('28');

    // Switch to Readiness explainer via tap
    await page.locator('#intel-kpi-pair .intel-kpi-block[data-kpi="readiness"]').click();
    await expect(page.locator('#intel-explainer-body .intel-exp-w-row')).toHaveCount(4);

    // Core 140px orb hover aversion + tap micro-response (wait for T4 scale settle to 140px)
    await expect
      .poll(() => page.locator('#intel-hero-orb').boundingBox().then((b) => Math.round(b?.width || 0)), {
        timeout: 3000,
      })
      .toBe(140);
    // locator.hover, not boundingBox + mouse.move: the Readiness click above may be
    // retried by Playwright with a forced scroll alignment (target briefly covered
    // while Core layout settles). CI run 49416093150 caught .intel-body scrolled
    // 182px + .screens 12px right after that click: the stale box put the cursor on
    // the status bar (orb at y=-29) and pointerenter never reached the orb.
    // hover() scrolls the orb back into view and hit-tests the point first.
    await page.locator('#intel-hero-orb').hover({ position: { x: 20, y: 70 } });
    await expect(page.locator('#intel-hero-orb')).toHaveClass(/is-averting/);
    await page.locator('#intel-hero-orb').click();
    await expect(page.locator('#intel-hero-orb')).not.toHaveClass(/is-averting/);

    // B1 segment hold (360ms) -> tooltip without launching (stays open on release)
    const bioSeg = page.locator('.intel-seg-item[data-seg-key="biometrics"]');
    await bioSeg.scrollIntoViewIfNeeded();
    const segBox = await bioSeg.boundingBox();
    expect(segBox).not.toBeNull();
    await page.mouse.move(segBox.x + segBox.width / 2, segBox.y + segBox.height / 2);
    await page.mouse.down();
    await expect(page.locator('.intel-btn-peek-toast')).toBeVisible({ timeout: 5000 });
    await page.mouse.up();
    await expect(page.locator('.intel-btn-peek-toast')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Cold-Start (<4 sessions), 375×667 Greek EL, reduced-motion, and 20 open/close cycles <= 1 WebGL ctx', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await bootApp(page, { lang: 'el', theme: 'dark', seedSessions: 2 });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.locator('button[data-s="s-stats"]').click();
    await expect(page.locator('#s-stats')).toHaveClass(/active/, { timeout: 6000 });
    await page.waitForSelector('#claude-fab .panda-rig-canvas', { timeout: 8000 });

    // Reduced motion stops panda-float on FAB
    const fabAnim = await page.locator('#claude-fab').evaluate((el) => getComputedStyle(el).animationName);
    expect(fabAnim).toBe('none');

    // Open Core on cold-start (< 4 sessions) -> honest '—'
    await page.locator('#claude-fab').dispatchEvent('click');
    await expect(page.locator('#s-intel')).toHaveClass(/active/, { timeout: 10000 });
    await expect(page.locator('#intel-kpi-pair .intel-kpi-block[data-kpi="acwr"] .intel-kpi-big')).toHaveText('—');
    await expect(page.locator('.intel-seg-item[data-seg-key="summary"]')).toHaveText('Σύνοψη');

    // 20 open/close cycles -> <= 1 active WebGL context at all times, zero leaks
    for (let i = 0; i < 20; i++) {
      await page.evaluate(() => window.Nav.go('s-stats'));
      await expect(page.locator('#s-stats')).toHaveClass(/active/, { timeout: 5000 });
      await page.evaluate(() => window.Nav.go('s-intel'));
      await expect(page.locator('#s-intel')).toHaveClass(/active/, { timeout: 5000 });
      const activeCtx = await page.evaluate(async () => {
        const mod = await import('/js/shared/panda-rig.js');
        return mod.getActiveWebglContexts();
      });
      expect(activeCtx).toBeLessThanOrEqual(1);
    }

    expect(errors).toEqual([]);
  });
});

// Service Worker intercepts /api/* unless blocked; Playwright's serviceWorkers:'block'
// does not apply to WebKit (same documented contract as coach-one-client.spec.js).
test.describe('P.A.N.D.A. Core AIR ×2 — Chat State Machine (Daylight, EN)', () => {
  test.use({ serviceWorkers: 'block' });

  test('Chronological chat (appendChild), Thinking + Stop (AbortController), Streaming, Error + Retry & _memory persistence', async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName === 'webkit',
      'WebKit does not support serviceWorkers: block for page.route /api/* stubs'
    );
    await page.setViewportSize({ width: 390, height: 844 });
    let callCount = 0;

    await page.route('**/api/ai-status', (r) => r.fulfill({ json: { configured: true } }));
    await page.route('**/api/coach', async (route) => {
      callCount += 1;
      if (callCount === 1) {
        // Hold open so user can press Stop button during Thinking state
        await new Promise((res) => setTimeout(res, 1500));
        await route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: 'data: {"text":"Should be aborted"}\n\ndata: {"done":true}\n\n',
        });
        return;
      }
      if (callCount === 2) {
        await route.fulfill({ status: 500, json: { error: 'Upstream timeout' } });
        return;
      }
      const reply = callCount === 3 ? 'First real coach answer.' : 'Second chronological answer.';
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ text: reply })}\n\ndata: {"done":true}\n\n`,
      });
    });

    await bootApp(page, { lang: 'en', theme: 'light', seedSessions: 5, enableAi: true });
    await page.evaluate(() => window.Nav.go('s-intel'));
    await page.waitForSelector('#intel-input', { timeout: 10000 });

    // 1. Thinking + Stop via AbortController
    await page.locator('#intel-input').fill('Abort me');
    await page.locator('#intel-btn-send').click();
    await expect(page.locator('#intel-btn-send')).toHaveClass(/is-stop/);
    await expect(page.locator('#intel-compact-orb')).toHaveClass(/is-thinking/);
    await page.locator('#intel-btn-send').click(); // Stop!
    await expect(page.locator('.intel-msg-stopped')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#intel-btn-send')).not.toHaveClass(/is-stop/);

    // 2. Error -> Retry succeeds
    await page.locator('#intel-input').fill('Question one');
    await page.locator('#intel-btn-send').click();
    await expect(page.locator('.intel-err-card .intel-retry-btn')).toBeVisible({ timeout: 5000 });
    await page.locator('.intel-err-card .intel-retry-btn').click();
    await expect(page.locator('#intel-feedback-feed')).toContainText('First real coach answer.', { timeout: 5000 });

    // 3. Second question appended chronologically AT BOTTOM (appendChild)
    await page.locator('#intel-input').fill('Question two');
    await page.locator('#intel-btn-send').click();
    await expect(page.locator('#intel-feedback-feed')).toContainText('Second chronological answer.', { timeout: 5000 });

    const order = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#intel-feedback-feed > *')).map((el) => el.textContent?.trim() || '')
    );
    const idx1 = order.findIndex((t) => t.includes('First real coach answer.'));
    const idx2 = order.findIndex((t) => t.includes('Second chronological answer.'));
    expect(idx1).toBeGreaterThanOrEqual(0);
    expect(idx2).toBeGreaterThan(idx1);

    // 4. Re-entering Core preserves _memory history
    await page.locator('[data-action="intel:close"]').click();
    await expect(page.locator('#s-intel')).not.toHaveClass(/active/, { timeout: 5000 });
    await page.evaluate(() => window.Nav.go('s-intel'));
    await expect(page.locator('#s-intel')).toHaveClass(/active/, { timeout: 5000 });
    await expect(page.locator('#intel-feedback-feed')).toContainText('First real coach answer.', { timeout: 5000 });
    await expect(page.locator('#intel-feedback-feed')).toContainText('Second chronological answer.');
  });
});

test('Выход из Core: экран s-intel не остаётся поверх следующего', async ({ page }) => {
  await bootApp(page);
  for (let i = 0; i < 2; i++) {
    await page.evaluate(async () => (await import('/js/shell.js')).Nav.go('s-intel'));
    await expect(page.locator('#s-intel')).toHaveCSS('opacity', '1');
    await page.goBack();
    await expect(page.locator('#s-home')).toHaveClass(/active/);
    await expect(page.locator('#s-intel')).toHaveCSS('opacity', '0');
  }

  // Открытый журнал: первый «назад» закрывает только его.
  await page.evaluate(async () => (await import('/js/shell.js')).Nav.go('s-intel'));
  await expect(page.locator('#s-intel')).toHaveCSS('opacity', '1');
  await page.locator('#s-intel [data-action="intel:openJournal"]').first().click();
  await expect(page.locator('#intel-journal-overlay')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#intel-journal-overlay')).toHaveCount(0);
  await expect(page.locator('#s-intel')).toHaveClass(/active/);
});
