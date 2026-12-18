// @ts-check
/**
 * UX-ISL-C — остров в шапке строго по центру экрана и ни с кем не пересекается.
 *
 * Причина бага: `#status-island-container` — absolute-слой на всю ширину шапки,
 * остров в нём по центру экрана. Логотип же — обычный flex-элемент ~161px и
 * центральный слот не освобождает: на ширине < ~394px «PRO» уходит под остров
 * (360px — на 16.7px). Судим геометрией видимого содержимого, не CSS:
 * `.status-logo` растянут flex:1 до правого блока и пересекает остров всегда.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const WIDTHS = [320, 360, 375, 393, 412, 430];
/** Минимальный зазор между островом и соседями, px. */
const MIN_GAP = 4;

async function waitForBoot(page) {
  await page.waitForFunction(
    () => {
      const nav = document.getElementById('nav');
      return (nav && nav.offsetHeight > 0) || document.getElementById('loading')?.classList.contains('hidden');
    },
    { timeout: 12000 },
  );
}

/** Рамки видимого содержимого шапки: остров, значок/буквы логотипа, правый блок. */
function measure() {
  const visible = (el) =>
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== 'hidden' &&
    Number(getComputedStyle(el).opacity) > 0;
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width };
  };
  // Логотип: значок + каждое видимое слово (листья), не растянутый контейнер.
  const logo = [
    ...document.querySelectorAll('.status-logo-img, .status-logo-text .logo-w1, .status-logo-text .logo-w2'),
  ]
    .filter(visible)
    .map(box)
    .filter((b) => b.w > 0);
  const right = [...document.querySelectorAll('.status-right > *')]
    .filter(visible)
    .map(box)
    .filter((b) => b.w > 0);
  const island = document.getElementById('dynamic-island');
  return {
    vw: document.documentElement.clientWidth,
    island: island ? box(island) : null,
    cls: island?.className || '',
    logo,
    right,
  };
}

async function openApp(page) {
  await page.addInitScript(() => localStorage.setItem('ap-flag-header-island-safe', '1'));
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
  await page.waitForFunction(() => document.getElementById('dynamic-island')?.classList.contains('mode-idle'), {
    timeout: 8000,
  });
}

test.describe('Шапка: остров по центру, без пересечений (флаг header-island-safe)', () => {
  for (const width of WIDTHS) {
    test(`${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openApp(page);
      // Ширина острова анимируется (0.5s) — ждём, пока рамка устоится.
      await page.waitForTimeout(700);
      const m = await page.evaluate(measure);

      expect(m.island, 'остров смонтирован').not.toBeNull();
      const isl = /** @type {NonNullable<typeof m.island>} */ (m.island);
      const islCenter = (isl.left + isl.right) / 2;
      expect(Math.abs(islCenter - m.vw / 2), `центр острова ${islCenter} vs центр экрана ${m.vw / 2}`).toBeLessThanOrEqual(1);

      expect(m.logo.length, 'хотя бы значок логотипа виден').toBeGreaterThan(0);
      for (const b of m.logo) {
        expect(isl.left - b.right, `логотип [${b.left}..${b.right}] заходит на остров [${isl.left}..${isl.right}]`).toBeGreaterThanOrEqual(MIN_GAP);
      }
      for (const b of m.right) {
        expect(b.left - isl.right, `правый блок [${b.left}..${b.right}] заходит на остров [${isl.left}..${isl.right}]`).toBeGreaterThanOrEqual(MIN_GAP);
      }
    });
  }
});
