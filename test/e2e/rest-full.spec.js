// @ts-check
/** REST-FULL — полноэкранный отсчёт отдыха: вход, три способа свернуть, перебор, v1 и отдельный флаг v2. */
import { test, expect } from '@playwright/test';
const BASE = process.env.E2E_BASE || 'http://localhost:3000';
test.use({ locale: 'ru-RU', viewport: { width: 360, height: 740 } });

/** @param {import('@playwright/test').Page} page */
async function rest(page, { secs = 60, on = true, auto = false, v2 = false, theme = 'dark' } = {}) {
  const boot = () => page.waitForFunction(() => (document.getElementById('nav')?.offsetHeight || 0) > 0);
  await page.goto(BASE);
  await boot();
  await page.evaluate(async ([s, f, a, f2]) => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('rest-duration', s);
    await DB.Settings.set('onboarding-complete', true);
    localStorage.setItem('ap-flag-rest-fullscreen', f ? '1' : '0');
    localStorage.setItem('ap-flag-rest-fullscreen-auto', a ? '1' : '0');
    localStorage.setItem('ap-flag-rest-fullscreen-v2', f2 ? '1' : '0');
  }, /** @type {const} */ ([secs, on, auto, v2]));
  await page.reload();
  await boot();
  await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
  await page.locator('button[data-s="s-train"]').click();
  await page.waitForFunction(() => typeof window.Workout?.selectType === 'function');
  await expect(async () => {
    await page.evaluate(() => window.Workout.selectType('push'));
    await page.waitForSelector('.set-row', { state: 'visible', timeout: 6000 });
  }).toPass({ timeout: 20000 });
  await page.locator('#chk-0-0').click();
  await expect(page.locator('#dynamic-island')).toHaveClass(/timer-mode/);
}
const full = (/** @type {import('@playwright/test').Page} */ p) => p.locator('#rest-full');
const tapIsland = (/** @type {import('@playwright/test').Page} */ p) => p.locator('#dynamic-island').click({ position: { x: 14, y: 14 } });

test('тап открывает; кольцо, «назад» и свайп сворачивают, отдых идёт (v2 OFF — легаси побитно)', async ({ page }) => {
  await rest(page);
  const ways = [
    () => page.locator('.rf-ring').click(),
    () => page.evaluate(() => history.back()),
    async () => {
      await page.mouse.move(180, 300);
      await page.mouse.down();
      await page.mouse.move(180, 480, { steps: 6 });
      await page.mouse.up();
    },
  ];
  for (const way of ways) {
    await tapIsland(page);
    await expect(full(page)).toHaveClass(/is-in/);
    await expect(full(page)).not.toHaveClass(/rf-v2/);
    await expect(page.locator('.rf-breath-btn')).toHaveCount(0);
    await expect(page.locator('.rf-set')).toContainText('2/');
    await way();
    await expect(full(page)).toHaveCount(0);
    await expect(page.locator('#dynamic-island')).toHaveClass(/timer-mode/);
    await expect(page.locator('#s-train')).toHaveClass(/active/);
    await page.waitForFunction(() => !history.state?.overlay);
  }
});

test('отметка подхода не закрывает экран, «Пропустить» закрывает без перебора', async ({ page }) => {
  await rest(page);
  await tapIsland(page);
  await expect(full(page)).toHaveClass(/is-in/);
  await page.evaluate(() => window.Workout.toggleSet(0, 1));
  await expect(page.locator('.rf-set')).toContainText('3/');
  await expect(full(page)).toHaveAttribute('data-phase', 'rest');
  await page.locator('.rf-skip').click();
  await expect(full(page)).toHaveCount(0);
  await expect(page.locator('#dynamic-island')).not.toHaveClass(/timer-mode/);
});

test('автооткрытие, последние секунды, перебор и «Закрыть»; светлая тема', async ({ page }, info) => {
  await rest(page, { secs: 13, auto: true, theme: 'light' });
  await expect(full(page)).toHaveClass(/is-in/);
  await expect(full(page)).toHaveCSS('background-color', 'rgb(5, 5, 7)');
  // <button> не наследует шрифт сам: на WebKit цифра была антиквой.
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  for (const c of ['.rf-num', '.rf-skip']) await expect(page.locator(c)).toHaveCSS('font-family', font);
  const shot = (/** @type {string} */ n) => page.screenshot({ path: info.outputPath(`${n}.png`), scale: 'css' });
  await page.waitForTimeout(400);
  await shot('rest');
  await expect(full(page)).toHaveAttribute('data-phase', 'last');
  await page.waitForTimeout(400);
  await shot('last');
  await expect(full(page)).toHaveAttribute('data-phase', 'over', { timeout: 15000 });
  await expect(page.locator('.rf-num')).toHaveText('+0:02', { timeout: 4000 });
  await expect(page.locator('.rf-plus')).toBeHidden();
  await shot('over');
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(full(page)).toHaveCount(0);
});

test('флаг OFF: тап раскрывает карточку, как раньше', async ({ page }) => {
  await rest(page, { on: false, auto: true });
  await tapIsland(page);
  await expect(page.locator('#dynamic-island')).toHaveClass(/expanded/);
  await expect(full(page)).toHaveCount(0);
});

test('REST-FULL v2 (флаг rest-fullscreen-v2 ON): FLIP от Острова, дыхание 4-2-6, +15 kick и fling', async ({ page }) => {
  await rest(page, { v2: true });
  await tapIsland(page);
  await expect(full(page)).toHaveClass(/rf-v2/);
  await expect(full(page)).toHaveClass(/is-in/);

  // FLIP-вектор указывает вверх на Остров (отрицательный --rf-from-y)
  const fromY = await full(page).evaluate((el) => parseFloat(el.style.getPropertyValue('--rf-from-y')));
  expect(fromY).toBeLessThan(-100);

  // Breath Pacer 4-2-6: включён по умолчанию, тумблер переключает и сохраняется
  await expect(full(page)).toHaveAttribute('data-breath', 'on');
  await expect(page.locator('.rf-breath-cue')).toContainText(/Вдох|Пауза|Выдох/);
  await page.locator('.rf-breath-btn').click();
  await expect(full(page)).toHaveAttribute('data-breath', 'off');
  await expect(page.locator('.rf-breath-btn')).toHaveAttribute('aria-pressed', 'false');

  // +15 запускает кинетический импульс кольца без закрытия экрана
  await page.locator('.rf-plus').click();
  await expect(page.locator('.rf-ring')).toHaveClass(/is-kick/);

  // Быстрый короткий бросок вниз (45px < 80px за ~16ms → v > 0.5 px/ms) закрывает экран по velocity fling
  await full(page).evaluate(async (el) => {
    const fire = (type, clientY) =>
      el.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: 180, clientY, bubbles: true }));
    fire('pointerdown', 300);
    await new Promise((r) => setTimeout(r, 16));
    fire('pointermove', 345);
    fire('pointerup', 345);
  });
  await expect(full(page)).toHaveCount(0);

  // Выбор дыхания переживает повторное открытие
  await tapIsland(page);
  await expect(full(page)).toHaveAttribute('data-breath', 'off');
});
