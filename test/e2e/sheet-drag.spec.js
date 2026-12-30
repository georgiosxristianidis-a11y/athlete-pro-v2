// @ts-check
/**
 * SHEET-DRAG — лист тянется вниз за содержимое, пока оно прокручено в самый верх,
 * из прокрученного положения тот же жест только листает. Ручку и фон держит
 * skip-exercise.spec.js (UX-2f). Настоящий тач — CDP, он есть только у Chromium.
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

/** Онбординг пройден, в истории 12 жимов: меньше — и индекс силы не из чего строить. */
async function openApp(page) {
  await page.goto(BASE);
  await waitForBoot(page);
  await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('onboarding-complete', true);
    for (let i = 0; i < 12; i++) {
      const sets = [5, 5, 5].map((reps) => ({ weight: 90 - i * 2.5, reps, done: true }));
      await DB.Workouts.save({
        type: 'push',
        timestamp: Date.now() - (i * 3 + 1) * 86400000,
        duration: 1800,
        tonnage: (90 - i * 2.5) * 15,
        exercises: [{ name: 'Bench Press', sets }],
      });
    }
  });
  await page.reload();
  await waitForBoot(page);
}

async function openTab(page, id) {
  await page.locator(`#nav button[data-s="${id}"]`).click();
  await expect(page.locator(`#${id}`)).toHaveClass(/active/, { timeout: 5000 });
}

async function startWorkout(page) {
  await openTab(page, 's-train');
  await page.waitForFunction(() => typeof window.Workout?.selectType === 'function', { timeout: 10000 });
  await expect(async () => {
    await page.evaluate(() => window.Workout.selectType('push'));
    await page.waitForSelector('.set-row', { state: 'visible', timeout: 6000 });
  }).toPass({ timeout: 20000 });
}

const openStats = async (page) => {
  await openTab(page, 's-stats');
  await page.locator('.an-hero-period-lbl').waitFor();
};

/** Тот же делегированный клик, что у настоящих кнопок. */
const act = (page, action, data = {}) =>
  page.evaluate(
    ([a, d]) => {
      const b = document.createElement('button');
      b.dataset.action = a;
      Object.assign(b.dataset, d);
      document.body.appendChild(b);
      b.click();
      b.remove();
    },
    [action, data]
  );

const sheet = (page) => page.locator('.modal-overlay .modal-sheet');

/** Вход листа (sheet-in) должен доехать: иначе целимся в середину анимации. */
async function settled(page) {
  await expect(sheet(page)).toBeVisible();
  await page.waitForFunction(() =>
    document.querySelector('.modal-overlay .modal-sheet')?.getAnimations().every((a) => a.playState !== 'running')
  );
}

/** Точка в середине листа — содержимое, не ручка, не шапка и не поле ввода. */
async function contentPoint(page) {
  const p = await page.evaluate(() => {
    const s = document.querySelector('.modal-overlay .modal-sheet');
    const r = s.getBoundingClientRect();
    const x = r.x + r.width / 2;
    const y = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2;
    const hit = document.elementFromPoint(x, y);
    const ok = !!hit && s.contains(hit) && !hit.closest('.modal-handle, [data-sheet-drag], input, textarea, select');
    return { x, y, ok };
  });
  expect(p.ok, 'в середине листа — содержимое').toBe(true);
  return p;
}

async function swipe(page, x, y, dy, { steps = 10 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [{ x, y, id: 1 }]);
  for (let i = 1; i <= steps; i++) await send('touchMove', [{ x, y: y + (dy * i) / steps, id: 1 }]);
  await send('touchEnd', []);
  await cdp.detach();
}

const SHEETS = [
  ['exercise-hint', startWorkout, (p) => act(p, 'wo:hint', { ei: '0' })],
  ['stats-period', openStats, (p) => act(p, 'analytics:periodMenu')],
  ['strength-index', openStats, (p) => act(p, 'analytics:openIndex')],
  ['exercise-history', openStats, (p) => act(p, 'analytics:openExercise', { exercise: 'Bench Press' })],
  ['all-exercises', openStats, (p) => act(p, 'analytics:allExercises')],
  ['weekly-summary', openStats, (p) => act(p, 'dash:weeklySummary')],
  [
    'journal-detail',
    openStats,
    async (p) => {
      const id = await p.evaluate(async () => {
        await import('/js/journal.view.js');
        const store = await import('/js/journal.store.js');
        return String((await store.loadWorkouts())[0].id);
      });
      await act(p, 'journal:open', { id });
    },
  ],
];

test.describe('SHEET-DRAG — свайп за содержимое', () => {
  test.use({ locale: 'en-US' });
  test.skip(({ browserName }) => browserName !== 'chromium', 'CDP есть только у Chromium');

  for (const [id, prep, open] of SHEETS) {
    test(`${id}: свайп вниз по содержимому закрывает, запись history снята`, async ({ page }) => {
      await openApp(page);
      await prep(page);
      await open(page);
      await expect(page.locator(`.modal-overlay[data-sheet="${id}"]`)).toBeVisible();
      await settled(page);
      const { x, y } = await contentPoint(page);
      await swipe(page, x, y, 160);
      await expect(page.locator('.modal-overlay')).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => history.state?.overlay ?? null)).toBeNull();
    });
  }

  test('низкий экран: из прокрученного положения свайп вниз листает, а не закрывает', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 500 });
    await openApp(page);
    await startWorkout(page);
    await act(page, 'wo:hint', { ei: '0' });
    await settled(page);
    const scrollTop = () => sheet(page).evaluate((s) => s.scrollTop);
    expect(await sheet(page).evaluate((s) => s.scrollHeight - s.clientHeight)).toBeGreaterThan(100);

    let p = await contentPoint(page);
    await swipe(page, p.x, p.y, -200);
    await expect.poll(scrollTop).toBeGreaterThan(50);

    const before = await scrollTop();
    p = await contentPoint(page);
    await swipe(page, p.x, p.y, 120);
    await expect.poll(scrollTop).toBeLessThan(before);
    await page.waitForTimeout(400);
    await expect(sheet(page)).toBeVisible();

    // Доехали до верха — тот же жест снова закрывает.
    await sheet(page).evaluate((s) => s.scrollTo({ top: 0, behavior: 'instant' }));
    p = await contentPoint(page);
    await swipe(page, p.x, p.y, 160);
    await expect(page.locator('.modal-overlay')).toHaveCount(0);
  });

  test('бросок одним движением короче порога тоже закрывает', async ({ page }) => {
    await openApp(page);
    await startWorkout(page);
    await act(page, 'wo:hint', { ei: '0' });
    await settled(page);
    const { x, y } = await contentPoint(page);
    const cdp = await page.context().newCDPSession(page);
    const t = Date.now() / 1000;
    const send = (type, touchPoints, ms) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints, timestamp: t + ms / 1000 });
    await send('touchStart', [{ x, y, id: 1 }], 0);
    await send('touchMove', [{ x, y: y + 60, id: 1 }], 40);
    await send('touchEnd', [], 45);
    await cdp.detach();
    await expect(page.locator('.modal-overlay')).toHaveCount(0);
  });

  test('лист с вводом (prompt) свайпом не закрывается', async ({ page }) => {
    await openApp(page);
    await page.evaluate(async () => {
      const { promptDialog } = await import('/js/shared/confirm.js');
      void promptDialog({ title: 'Name', label: 'Name', value: 'x' });
    });
    await settled(page);
    // Тянем за заголовок: в середине этого листа поле ввода.
    const b = await sheet(page).locator('.modal-title').boundingBox();
    await swipe(page, b.x + b.width / 2, b.y + b.height / 2, 160);
    await page.waitForTimeout(400);
    await expect(sheet(page)).toBeVisible();
  });
});
