// @ts-check
/**
 * SHEET-W — геометрия нижнего листа на примере меню упражнения.
 *
 * 1) Десктоп (`min-width: 481px` + `hover: hover`): `#app` зажат в колонку
 *    412 px, а лист монтируется в `<body>` — без потолка он растягивался на
 *    всю ширину монитора (1990 px на 1990×970).
 * 2) Инлайн `padding: 16px` в `showExerciseMenu` затирал нижний отступ
 *    `.modal-sheet`, который компенсирует хвост `--sheet-tail` (MO-1), — и
 *    «Cancel» уезжала за нижний край экрана на 16 px. И на телефоне, и на десктопе.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';

async function waitForBoot(page) {
  await page.waitForFunction(
    () => {
      const nav = document.getElementById('nav');
      return (nav && nav.offsetHeight > 0) || document.getElementById('loading')?.classList.contains('hidden');
    },
    { timeout: 12000 }
  );
}

async function openApp(page) {
  await page.goto(BASE);
  await waitForBoot(page);
  const flagged = await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    if (await DB.Settings.get('onboarding-complete', false)) return false;
    await DB.Settings.set('onboarding-complete', true);
    return true;
  });
  if (flagged) {
    await page.reload();
    await waitForBoot(page);
  }
  await page.waitForFunction(() => !document.getElementById('onboarding-overlay'), { timeout: 8000 });
}

async function openExerciseMenu(page) {
  await page.locator('button[data-s="s-train"]').click();
  await expect(page.locator('#s-train')).toHaveClass(/active/, { timeout: 5000 });
  await page.waitForFunction(() => typeof window.Workout?.selectType === 'function', { timeout: 10000 });
  await expect(async () => {
    await page.evaluate(() => window.Workout.selectType('push'));
    await page.waitForSelector('.set-row', { state: 'visible', timeout: 6000 });
  }).toPass({ timeout: 20000 });
  await page.locator('#ex-card-0 [data-action="wo:exMenu"]').click();
  const sheet = page.locator('.modal-overlay .modal-sheet');
  await expect(sheet).toBeVisible();
  // Замер только после того, как sheet-in доехал: transform входит в rect.
  await page.waitForFunction(() => {
    const el = document.querySelector('.modal-overlay .modal-sheet');
    return !!el && el.getAnimations().every((a) => a.playState === 'finished');
  });
  return page.evaluate(() => {
    const sheetEl = /** @type {HTMLElement} */ (document.querySelector('.modal-overlay .modal-sheet'));
    const cancel = /** @type {HTMLElement} */ (sheetEl.querySelector('[data-action="wo:closeModal"]'));
    const app = /** @type {HTMLElement} */ (document.getElementById('app'));
    const r = (el) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width };
    };
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      desktop: matchMedia('(min-width: 481px) and (hover: hover)').matches,
      sheet: r(sheetEl),
      cancel: r(cancel),
      app: r(app),
    };
  });
}

test.describe('SHEET-W — меню упражнения', () => {
  test.use({ locale: 'en-US' });

  test('телефон: «Cancel» целиком во вьюпорте', async ({ page }) => {
    await openApp(page);
    const m = await openExerciseMenu(page);
    expect(m.desktop).toBe(false);
    expect(m.cancel.top).toBeGreaterThanOrEqual(0);
    expect(m.cancel.bottom).toBeLessThanOrEqual(m.vh);
  });
});

test.describe('SHEET-W — десктоп, колонка 412 px', () => {
  // Мышь, не тач: иначе медиа десктопной колонки не включится.
  test.use({ locale: 'en-US', viewport: { width: 1990, height: 970 }, isMobile: false, hasTouch: false });

  test('лист не шире колонки, по её центру; «Cancel» во вьюпорте', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'профиль iPhone — тач; десктопная медиа меряется в Chromium');
    await openApp(page);
    const m = await openExerciseMenu(page);
    expect(m.desktop).toBe(true);
    expect(m.sheet.width).toBeLessThanOrEqual(412);
    // Центр листа совпадает с центром колонки #app (±1 px на округление).
    const sheetMid = (m.sheet.left + m.sheet.right) / 2;
    const appMid = (m.app.left + m.app.right) / 2;
    expect(Math.abs(sheetMid - appMid)).toBeLessThanOrEqual(1);
    expect(m.cancel.top).toBeGreaterThanOrEqual(0);
    expect(m.cancel.bottom).toBeLessThanOrEqual(m.vh);
  });
});
