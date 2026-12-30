// @ts-check
/**
 * BACK-1 — системная «назад» закрывает верхний лист (часть 2 — вне тренировки),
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

/* ── Часть 2: листы вне тренировки ── */

/** Экран под листом — Stats: на корневом s-home «назад» и так никуда не ведёт. */
async function openStats(page) {
  await page.goto(BASE);
  await waitForBoot(page);
  await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('onboarding-complete', true);
    localStorage.setItem('ap-flag-stats-premium-header', '0'); // старая шапка
    const day = 86400000;
    for (const [i, kg] of [60, 65, 70, 75].entries()) {
      await DB.Workouts.save({
        type: 'push', timestamp: Date.now() - (40 - i * 10) * day, duration: 1800, tonnage: kg * 15,
        exercises: [{ name: 'Bench Press', sets: [5, 5, 5].map((reps) => ({ weight: kg, reps, done: true })) }],
      });
    }
  });
  await page.reload();
  await waitForBoot(page);
  await page.locator('button[data-s="s-stats"]').click();
  await expect(page.locator('#s-stats')).toHaveClass(/active/);
  await expect(page.locator('#an-period-btn')).toBeVisible();
  // Пока идёт View Transition смены экрана, elementFromPoint отдаёт <html>, и shell
  // не видит лист перекрывающим. Ждём конца самого перехода, а не точки: в WebKit
  // между классом active и заморозкой ~200 мс, и проверка точки проскакивала.
  await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
}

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
    await (await import('/js/privacy.store.js')).setPrivacyMode('cloud');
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
