// @ts-check
/**
 * BACK-1, часть 1 — системная «назад» закрывает верхний лист тренировки,
 * а не листает экран под ним. Реестр, стопку и
 * регистрацию каждого листа держит test/overlay-back.test.js; здесь — живой браузер.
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

async function openTrain(page) {
  await page.locator('button[data-s="s-train"]').click();
  await expect(page.locator('#s-train')).toHaveClass(/active/, { timeout: 5000 });
  await page.waitForFunction(() => typeof window.Workout?.selectType === 'function', { timeout: 10000 });
}

async function startWorkout(page) {
  await openTrain(page);
  await expect(async () => {
    await page.evaluate(() => window.Workout.selectType('push'));
    await page.waitForSelector('.set-row', { state: 'visible', timeout: 6000 });
  }).toPass({ timeout: 20000 });
}

const back = (page) => page.evaluate(() => history.back());
const onTrain = (page) => expect(page.locator('#s-train')).toHaveClass(/active/);

test.describe('BACK-1 — «назад» в листах тренировки', () => {
  test.use({ locale: 'en-US' });

  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('выбор упражнения: «назад» закрывает лист, тренировка на месте', async ({ page }) => {
    await startWorkout(page);
    await page.locator('[data-action="wo:addLiveEx"]').click();
    await expect(page.locator('#add-ex-overlay')).toBeVisible();
    await back(page);
    await expect(page.locator('#add-ex-overlay')).toHaveCount(0);
    await onTrain(page);
  });

  test('закрыли кнопкой: лишней записи нет, следующая «назад» уходит с экрана', async ({ page }) => {
    await startWorkout(page);
    await page.locator('[data-action="wo:addLiveEx"]').click();
    await page.locator('#add-ex-close').click();
    await expect(page.locator('#add-ex-overlay')).toHaveCount(0);
    await page.waitForFunction(() => !history.state?.overlay);
    await onTrain(page);
    await back(page);
    await expect(page.locator('#s-train')).not.toHaveClass(/active/);
  });

  test('редактор плана + выбор: одна «назад» снимает только верхний', async ({ page }) => {
    await openTrain(page);
    await page.evaluate(() => window.Workout.openPlanEditor());
    await page.locator('#plan-editor-overlay [data-action="wo:planAddEx"]').click();
    await expect(page.locator('#add-ex-overlay')).toBeVisible();
    await back(page);
    await expect(page.locator('#add-ex-overlay')).toHaveCount(0);
    await expect(page.locator('#plan-editor-overlay')).toBeVisible();
    await back(page);
    await expect(page.locator('#plan-editor-overlay')).toHaveCount(0);
    await onTrain(page);
  });

  test('редактор плана + подтверждение: «назад» = отмена, редактор жив', async ({ page }) => {
    await openTrain(page);
    await page.evaluate(() => window.Workout.openPlanEditor());
    await page.locator('#plan-editor-overlay [data-preset="ppl-hybrid"]').click();
    await expect(page.locator('.confirm-overlay.visible')).toBeVisible();
    await back(page);
    await expect(page.locator('.confirm-overlay')).toHaveCount(0);
    await expect(page.locator('#plan-editor-overlay')).toBeVisible();
    await onTrain(page);
  });

  test('редактор плана: имя, набранное до «назад», сохраняется', async ({ page }) => {
    await openTrain(page);
    await page.evaluate(() => window.Workout.openPlanEditor());
    const name = page.locator('#plan-editor-overlay [data-change="wo:planName"]').first();
    await name.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Back Test Press');
    await back(page);
    await expect(page.locator('#plan-editor-overlay')).toHaveCount(0);
    await page.evaluate(() => window.Workout.openPlanEditor());
    await expect(name).toHaveValue('Back Test Press');
  });

  test('Escape закрывает лист ровно один раз', async ({ page }) => {
    await openTrain(page);
    await page.evaluate(() => window.Workout.openPlanEditor());
    await page.locator('#plan-editor-overlay [data-action="wo:planAddEx"]').click();
    await expect(page.locator('#add-ex-search')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#add-ex-overlay')).toHaveCount(0);
    await expect(page.locator('#plan-editor-overlay')).toBeVisible();
    await onTrain(page);
  });

  test('сводка: «назад» возвращает в тренировку и не сохраняет', async ({ page }) => {
    await startWorkout(page);
    await page.evaluate(async () => {
      const { renderSummaryModal } = await import('/js/workout.view/summary.js');
      renderSummaryModal(
        { type: 'push', timeStr: '1m', totalTonnage: 0, shownTonnage: 0, totalReps: 0, setsDone: 0, blocks: [], prs: [] },
        () => { /** @type {any} */ (window).__saved = true; }
      );
    });
    await expect(page.locator('#btn-summ-back')).toBeVisible();
    await back(page);
    await expect(page.locator('#btn-summ-back')).toHaveCount(0);
    await onTrain(page);
    expect(await page.evaluate(() => /** @type {any} */ (window).__saved)).toBeUndefined();
  });
});
