// @ts-check
/**
 * ANL-CAL-SHEET — календарь Stats в нижнем листе (флаг `cal-sheet`).
 * Главное здесь history: лист дня лежит поверх листа календаря, и «назад»
 * обязана снимать их по одному, не листая экран под ними.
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

/** Флаги, одна тренировка сегодня с подходом, открытая вкладка Stats. */
async function openStats(page, flags) {
  await page.addInitScript((names) => {
    localStorage.setItem('ap-flag-stats-premium-header', '0'); // старая шапка, если тест не просит новую
    for (const n of names) localStorage.setItem('ap-flag-' + n, '1');
  }, flags);
  await page.goto(BASE);
  await waitForBoot(page);
  await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('onboarding-complete', true);
    await DB.Workouts.save({
      type: 'push',
      timestamp: Date.now(),
      tonnage: 640,
      duration: 3_600_000,
      exercises: [{ name: 'Bench Press', sets: [{ weight: 80, reps: 8, done: true }] }],
    });
  });
  await page.reload();
  await waitForBoot(page);
  await page.waitForFunction(() => !document.getElementById('onboarding-overlay'), { timeout: 8000 });
  await page.locator('button[data-s="s-stats"]').click();
  await expect(page.locator('#s-stats')).toHaveClass(/active/, { timeout: 5000 });
}

const calSheet = (page) => page.locator('.modal-sheet.cal-sheet');
const picker = (page) => page.locator('#cal-pick-close');

async function openSheetAndDay(page, button) {
  await button.click();
  await expect(calSheet(page)).toBeVisible();
  await calSheet(page).locator('.cal-cell.cal-today').click();
  await expect(picker(page)).toBeVisible();
}

async function expectBackTwice(page) {
  await page.goBack();
  await expect(picker(page)).toHaveCount(0);
  await expect(calSheet(page)).toBeVisible();
  await page.goBack();
  await expect(calSheet(page)).toHaveCount(0);
  await expect(page.locator('#s-stats')).toHaveClass(/active/);
}

test.describe('ANL-CAL-SHEET', () => {
  test.use({ locale: 'en-US' });

  test('иконка шапки → лист → день → picker → «назад» ×2', async ({ page }) => {
    await openStats(page, ['cal-sheet']);
    await expect(page.locator('#an-legacy-cal')).toBeHidden();
    await openSheetAndDay(page, page.locator('#an-cal-btn'));
    await expectBackTwice(page);
  });

  test('то же с кнопки stats-premium-header', async ({ page }) => {
    await openStats(page, ['cal-sheet', 'stats-premium-header']);
    await openSheetAndDay(page, page.locator('.an-hero-cal-btn'));
    await expectBackTwice(page);
  });

  test('«Открыть в журнале»: листы сняты, «назад» возвращает на Stats', async ({ page }) => {
    await openStats(page, ['cal-sheet']);
    await openSheetAndDay(page, page.locator('#an-cal-btn'));
    await page.locator('#cal-pick-journal').click();
    await expect(page.locator('#s-journal')).toHaveClass(/active/, { timeout: 5000 });
    await expect(page.locator('.modal-overlay')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('#s-stats')).toHaveClass(/active/, { timeout: 5000 });
    await expect(page.locator('.modal-overlay')).toHaveCount(0);
  });
});
