// @ts-check
/**
 * ISL-SLOT-A (флаг island-slot-a) — на тренировке от логотипа остаётся значок,
 * часы шапки прячутся, капсула по центру, имя в одну строку, счётчик подходов только в
 * раскрытом. Судим геометрией в браузере: unit-тесты CSS не видят.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
/** Длинное имя из сид-планов — на узком экране обрезается многоточием. */
const LONG_NAME = 'Chest-Supported T-Bar Row';
/** Зазор до значка и замка («воздух от 10px»). */
const MIN_GAP = 10;
/** Воздух над и под капсулой внутри шапки. */
const MIN_AIR = 4;

async function waitForBoot(page) {
  await page.waitForFunction(
    () => {
      const nav = document.getElementById('nav');
      return (nav && nav.offsetHeight > 0) || document.getElementById('loading')?.classList.contains('hidden');
    },
    { timeout: 12000 },
  );
}

async function openWorkout(page, { flag }) {
  await page.addInitScript((on) => localStorage.setItem('ap-flag-island-slot-a', on ? '1' : '0'), flag);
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
  await page.locator('button[data-s="s-train"]').click();
  await page.waitForFunction(() => typeof window.Workout?.selectType === 'function', { timeout: 10000 });
  await expect(async () => {
    await page.evaluate(() => window.Workout.selectType('push'));
    await page.waitForSelector('.set-row', { state: 'visible', timeout: 6000 });
  }).toPass({ timeout: 20000 });
  await expect(page.locator('#dynamic-island')).not.toHaveClass(/mode-idle/);
}

async function renameFirst(page, name) {
  await page.evaluate(async (n) => {
    const { State } = await import('/js/workout.store.js');
    State.plan[0].name = n;
  }, name);
}

function measure() {
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el || !el.getClientRects().length) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, h: r.height };
  };
  const label = /** @type {HTMLElement} */ (document.getElementById('di-min-label'));
  return {
    vw: document.documentElement.clientWidth,
    bar: box('#status-bar'),
    island: box('#dynamic-island'),
    logoImg: box('.status-logo-img'),
    logoText: box('.status-logo-text'),
    minSets: box('#di-min-sets'),
    right: [...document.querySelectorAll('.status-right > *')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => r.left),
    clock: box('#status-time'),
    labelHeight: label.getBoundingClientRect().height,
    textCenter: (label.getBoundingClientRect().left + label.getBoundingClientRect().right) / 2,
  };
}

test.describe('ISL-SLOT-A: капсула по центру, имя в одну строку', () => {
  for (const width of [320, 360, 375, 393, 412, 430, 768, 1280]) {
    test(`${width}px: длинное имя, воздух, без пересечений`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openWorkout(page, { flag: true });
      await renameFirst(page, LONG_NAME);
      await expect(page.locator('#di-min-label')).toHaveText(LONG_NAME);
      // Ширина острова анимируется (0.5s).
      await page.waitForTimeout(700);
      const m = await page.evaluate(measure);
      const isl = /** @type {NonNullable<typeof m.island>} */ (m.island);
      const bar = /** @type {NonNullable<typeof m.bar>} */ (m.bar);

      expect(m.logoText, 'слово логотипа скрыто').toBeNull();
      expect(m.minSets, 'счётчика в компактном нет').toBeNull();
      expect(isl.left - (m.logoImg?.right ?? 0), 'зазор до значка').toBeGreaterThanOrEqual(MIN_GAP);
      expect(Math.min(...m.right) - isl.right, 'зазор до замка').toBeGreaterThanOrEqual(MIN_GAP);
      expect(isl.top - bar.top, 'воздух сверху').toBeGreaterThanOrEqual(MIN_AIR);
      expect(bar.bottom - isl.bottom, 'воздух снизу').toBeGreaterThanOrEqual(MIN_AIR);
      expect(m.clock, 'часы шапки скрыты').toBeNull();
      expect(Math.abs((isl.left + isl.right) / 2 - m.vw / 2), 'капсула по центру экрана').toBeLessThanOrEqual(1);
      expect(Math.abs(m.textCenter - m.vw / 2), 'имя по центру капсулы').toBeLessThanOrEqual(1);
      expect(m.labelHeight, 'одна строка').toBeLessThan(20);
      expect(isl.h, 'высота капсулы').toBeLessThanOrEqual(40.5);
    });
  }

  test('раскрытый остров показывает счётчик подходов', async ({ page }) => {
    await openWorkout(page, { flag: true });
    await expect(page.locator('#di-min-sets')).toBeHidden();
    await page.locator('#dynamic-island').click();
    await expect(page.locator('#dynamic-island')).toHaveClass(/expanded/);
    await expect(page.locator('#di-sets')).toBeVisible();
    await expect(page.locator('#di-sets')).toHaveText(/^0\/\d+$/);
  });

  test('флаг OFF: слово логотипа на месте, капсула по центру, счётчик в компактном', async ({ page }) => {
    await openWorkout(page, { flag: false });
    await expect(page.locator('#dynamic-island')).not.toHaveClass(/slot-a/);
    await expect(page.locator('.status-logo-text')).toBeVisible();
    await expect(page.locator('#di-min-sets')).toBeVisible();
    await page.waitForTimeout(700);
    const m = await page.evaluate(measure);
    const isl = /** @type {NonNullable<typeof m.island>} */ (m.island);
    expect(Math.abs((isl.left + isl.right) / 2 - m.vw / 2)).toBeLessThanOrEqual(1);
  });
});

test('FAB-панда без точки статуса ИИ', async ({ page }) => {
  await openWorkout(page, { flag: false });
  await page.locator('button[data-s="s-home"]').click();
  await expect(page.locator('#claude-fab')).toBeAttached();
  await expect(page.locator('#claude-fab .ai-indicator')).toHaveCount(0);
});
