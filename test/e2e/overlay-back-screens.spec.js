// @ts-check
/**
 * BACK-1, часть 2 — «назад» закрывает листы вне тренировки, а экран под ними
 * остаётся. Регистрацию каждого листа держит test/overlay-back.test.js.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';

async function boot(page) {
  await page.waitForFunction(() => (document.getElementById('nav')?.offsetHeight ?? 0) > 0, { timeout: 12000 });
}

/** Экран под листом — Stats: на корневом s-home «назад» и так никуда не ведёт. */
async function openStats(page) {
  await page.goto(BASE);
  await boot(page);
  await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('onboarding-complete', true);
    const day = 86400000;
    for (const [i, kg] of [60, 65, 70, 75].entries()) {
      await DB.Workouts.save({
        type: 'push', timestamp: Date.now() - (40 - i * 10) * day, duration: 1800, tonnage: kg * 15,
        exercises: [{ name: 'Bench Press', sets: [5, 5, 5].map((reps) => ({ weight: kg, reps, done: true })) }],
      });
    }
  });
  await page.reload();
  await boot(page);
  await page.locator('button[data-s="s-stats"]').click();
  await expect(page.locator('#s-stats')).toHaveClass(/active/);
  await expect(page.locator('#an-period-btn')).toBeVisible();
}

const back = (page) => page.evaluate(() => history.back());
const onStats = (page) => expect(page.locator('#s-stats')).toHaveClass(/active/);
/** Делегированное действие без кнопки на экране. */
const act = (page, action, data = {}) =>
  page.evaluate(([a, d]) => {
    const b = document.createElement('button');
    b.dataset.action = a;
    Object.assign(b.dataset, d);
    document.body.appendChild(b);
    b.click();
    b.remove();
  }, /** @type {[string, Record<string, string>]} */ ([action, data]));

/** @type {[string, string, (page: import('@playwright/test').Page) => Promise<unknown>][]} */
const SHEETS = [
  ['период', '#an-period-apply', (p) => act(p, 'analytics:periodMenu')],
  ['индекс силы', '#idx-close', (p) => act(p, 'analytics:openIndex')],
  ['история упражнения', '#ex-history-close', (p) => act(p, 'analytics:openExercise', { exercise: 'Bench Press' })],
  ['все упражнения', '[data-allex-close]', (p) => act(p, 'analytics:allExercises')],
  ['недельная сводка', '[data-action="dash:closeModal"]', (p) => act(p, 'dash:weeklySummary')],
  ['замеры', '.bs-overlay', (p) => p.evaluate(() => import('/js/body-stats.js')).then(() => act(p, 'bs:edit'))],
  ['запись журнала', '.jr-overlay', async (p) => {
    const id = await p.evaluate(async () => {
      await import('/js/journal.view.js');
      const s = await import('/js/journal.store.js');
      return String((await s.loadWorkouts())[0].id);
    });
    await act(p, 'journal:open', { id });
  }],
  ['паспорт данных', '#data-passport-overlay', (p) => p.evaluate(async () => (await import('/js/privacy.view.js')).openDataPassport())],
  ['журнал запросов', '#audit-overlay', (p) => p.evaluate(async () => (await import('/js/privacy.view.js')).openAuditLog())],
  ['настройки ИИ', '#ai-settings-overlay', (p) => p.evaluate(async () => (await import('/js/ai-settings.view.js')).openAiSettings())],
  ['согласие на ИИ', '.ai-consent-overlay.visible', (p) => p.evaluate(async () => {
    const m = await import('/js/ai-consent.view.js');
    void m.requestAiConsent().then((r) => { /** @type {any} */ (window).__consent = r; });
  })],
];

test.describe('BACK-1 — «назад» в листах вне тренировки', () => {
  test.use({ locale: 'en-US' });
  test.beforeEach(async ({ page }) => openStats(page));

  for (const [name, sel, open] of SHEETS) {
    test(`${name}: «назад» закрывает лист, экран на месте`, async ({ page }) => {
      await open(page);
      await expect(page.locator(sel).first()).toBeVisible();
      await back(page);
      await expect(page.locator(sel)).toHaveCount(0);
      await onStats(page);
      if (name === 'согласие на ИИ') {
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__consent)).toBe(false);
      }
    });
  }

  test('все упражнения + история: одна «назад» снимает только верхний', async ({ page }) => {
    await act(page, 'analytics:allExercises');
    await page.locator('.an-allex-meta').first().click();
    await expect(page.locator('#ex-history-close')).toBeVisible();
    await back(page);
    await expect(page.locator('#ex-history-close')).toHaveCount(0);
    await expect(page.locator('[data-allex-close]')).toBeVisible();
    await back(page);
    await expect(page.locator('[data-allex-close]')).toHaveCount(0);
    await onStats(page);
  });

  test('закрыли кнопкой: следующая «назад» уходит с экрана', async ({ page }) => {
    await act(page, 'analytics:periodMenu');
    await page.locator('#an-period-close').click();
    await expect(page.locator('#an-period-close')).toHaveCount(0);
    await page.waitForFunction(() => !history.state?.overlay);
    await onStats(page);
    await back(page);
    await expect(page.locator('#s-stats')).not.toHaveClass(/active/);
  });

  test('настройки ИИ: тон, сдвинутый до «назад», сохраняется', async ({ page }) => {
    const open = () => page.evaluate(async () => (await import('/js/ai-settings.view.js')).openAiSettings());
    await open();
    await page.evaluate(() => { /** @type {any} */ (document.getElementById('intel-tone-slider')).value = '83'; });
    await back(page);
    await expect(page.locator('#ai-settings-overlay')).toHaveCount(0);
    await open();
    await expect(page.locator('#intel-tone-slider')).toHaveValue('83');
  });
});
