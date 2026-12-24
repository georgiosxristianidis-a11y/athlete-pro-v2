// @ts-check
/**
 * UX-1e — остров на концах сессии.
 *  №5: «Финиш» гас за ~0.7 с в каждой тренировке с пропущенными упражнениями:
 *      toggleSet решает «сессия закрыта» по isPending (пропуск не ждёт), а
 *      update() острова сбрасывал finish-mode по done !== total, где total
 *      считал и подходы пропущенных.
 *  №12: сброс и сохранение прятали остров, но RestTimer тикал дальше и раз в
 *      секунду возвращал timer-mode («+15» / «пропустить») на пустой остров.
 */
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
import { test, expect } from '@playwright/test';

async function waitForBoot(page) {
  await page.waitForFunction(
    () => {
      const nav = document.getElementById('nav');
      return (nav && nav.offsetHeight > 0) || document.getElementById('loading')?.classList.contains('hidden');
    },
    { timeout: 12000 },
  );
}

async function openApp(page) {
  await page.goto(BASE);
  await waitForBoot(page);
  const flagged = await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('rest-duration', 30);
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

async function startWorkout(page) {
  await page.locator('button[data-s="s-train"]').click();
  await expect(page.locator('#s-train')).toHaveClass(/active/, { timeout: 5000 });
  await page.waitForFunction(() => typeof window.Workout?.selectType === 'function', { timeout: 10000 });
  await expect(async () => {
    await page.evaluate(() => window.Workout.selectType('push'));
    await page.waitForSelector('.set-row', { state: 'visible', timeout: 6000 });
  }).toPass({ timeout: 20000 });
}

test.describe('UX-1e — остров на концах сессии', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await startWorkout(page);
  });

  test('№5: «Финиш» держится, когда в плане есть пропущенное упражнение', async ({ page }) => {
    const island = page.locator('#dynamic-island');
    // Пропуск ставится явно, не только PLAN-1-редкими: тест не зависит от пресета.
    await page.evaluate(() => window.Workout.skipExerciseToday(0));
    const last = await page.evaluate(async () => {
      const { State, isPending } = await import('/js/workout.store.js');
      // Закрыть всё, что ждёт, кроме последнего подхода — его закроет toggleSet.
      const pending = State.plan.map((ex, ei) => ({ ex, ei })).filter(({ ex }) => isPending(ex));
      for (const { ex } of pending) for (const s of ex.sets) s.done = true;
      const { ex, ei } = pending[pending.length - 1];
      const si = ex.sets.length - 1;
      ex.sets[si].done = false;
      return { ei, si, skipped: State.plan.filter((e) => e.skipped).length };
    });
    expect(last.skipped).toBeGreaterThan(0);

    await page.evaluate(({ ei, si }) => window.Workout.toggleSet(ei, si), last);
    await expect(island).toHaveClass(/finish-mode/, { timeout: 3000 });
    // Старый код снимал finish-mode на первом же update() (тик 1 Гц) — ждём больше двух.
    await page.waitForTimeout(2500);
    await expect(island).toHaveClass(/finish-mode/);
  });

  test('№12: «Отменить тренировку» гасит идущий отдых', async ({ page }) => {
    const island = page.locator('#dynamic-island');
    await page.locator('#chk-0-0').click();
    await expect(island).toHaveClass(/timer-mode/, { timeout: 3000 });

    await page.evaluate(() => {
      void window.Workout.cancelSession();
    });
    await page.locator('.confirm-ok').click();
    await expect(island).toHaveClass(/mode-idle/, { timeout: 3000 });
    // Старый код: интервал отдыха через секунду возвращал timer-mode.
    await page.waitForTimeout(2500);
    await expect(island).not.toHaveClass(/timer-mode/);
    await expect(island).toHaveClass(/mode-idle/);
  });

  test('№12: сохранение тренировки гасит идущий отдых', async ({ page }) => {
    const island = page.locator('#dynamic-island');
    await page.locator('#chk-0-0').click();
    await expect(island).toHaveClass(/timer-mode/, { timeout: 3000 });

    // Один подход закрыт → completeSession сразу открывает сводку, без confirm.
    await page.evaluate(() => {
      void window.Workout.completeSession();
    });
    await page.locator('#btn-summ-save').click();
    await expect(island).toHaveClass(/mode-idle/, { timeout: 3000 });
    await page.waitForTimeout(2500);
    await expect(island).not.toHaveClass(/timer-mode/);
  });
});

/**
 * REST-HOME — старт с Главной («Начать») шёл мимо `_loadWorkout()`: модуль
 * тренировки сам ставил `window.Workout`, загрузчик выходил на первой строке, и
 * `window.RestTimer` не появлялся. «+15» и «Пропустить» молча ничего не делали.
 * Важен холодный путь: заход на вкладку Train до старта ставит глобал и прячет баг.
 */
test.describe('REST-HOME — отдых после старта с Главной', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    // Пустая база ведёт «Начать» через вкладку Train — нужна одна запись в истории.
    await page.evaluate(async () => {
      const { DB } = await import('/js/db.js');
      const sets = [1, 2, 3].map(() => ({ weight: 100, reps: 8, done: true }));
      await DB.Workouts.save({
        type: 'push',
        timestamp: Date.now() - 2 * 86_400_000,
        tonnage: 2400,
        duration: 3_600_000,
        exercises: [{ name: 'Bench Press', sets }],
      });
    });
    await page.reload();
    await waitForBoot(page);
    await page.locator('#s-home [data-action="dash:directLaunch"]:visible').first().click();
    await expect(page.locator('#s-train')).toHaveClass(/active/, { timeout: 10000 });
    await page.locator('#chk-0-0').click();
    await expect(page.locator('#dynamic-island')).toHaveClass(/timer-mode/, { timeout: 3000 });
  });

  test('«+15» продлевает отдых', async ({ page }) => {
    await page.evaluate(() => {
      const DI = window.DynamicIsland;
      const orig = DI.setRestProgress;
      DI.setRestProgress = (rem, total) => {
        window.__restTotal = total;
        return orig.call(DI, rem, total);
      };
    });
    const total = () => page.evaluate(() => window.__restTotal);
    await expect.poll(total, { timeout: 3000 }).toBeGreaterThan(0); // тик 1 Гц
    const before = await total();
    await page.locator('#di-rest-plus').click();
    await expect.poll(total, { timeout: 3000 }).toBe(before + 15);
  });

  test('«Пропустить» снимает отдых', async ({ page }) => {
    const island = page.locator('#dynamic-island');
    await page.locator('#di-rest-skip').click();
    await expect(island).not.toHaveClass(/timer-mode/, { timeout: 3000 });
    await page.waitForTimeout(1500); // тик 1 Гц не возвращает отсчёт
    await expect(island).not.toHaveClass(/timer-mode/);
  });

  test('«Отменить тренировку» гасит отдых', async ({ page }) => {
    const island = page.locator('#dynamic-island');
    await page.evaluate(() => {
      void window.Workout.cancelSession();
    });
    await page.locator('.confirm-ok').click();
    await expect(island).toHaveClass(/mode-idle/, { timeout: 3000 });
    await page.waitForTimeout(1500);
    // mode-idle остаётся и при вернувшемся отсчёте — судить только по timer-mode.
    await expect(island).not.toHaveClass(/timer-mode/);
  });
});
