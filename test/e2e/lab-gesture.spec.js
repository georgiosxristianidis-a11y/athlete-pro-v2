// @ts-check
/**
 * UX-2j — Лаборатория скрыта, пока 5 тапов по строке версии не откроют её.
 * Переустановка SW — кнопка внутри Лаборатории. Кнопку не нажимаем:
 * forceUpdate перезагрузит страницу, это проверяет unit-тест по исходнику.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';

async function openProfile(page) {
  await page.goto(BASE);
  await page.waitForFunction(() => {
    const nav = document.getElementById('nav');
    return (nav && nav.offsetHeight > 0) || document.getElementById('loading')?.classList.contains('hidden');
  }, { timeout: 12000 });
  const flagged = await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    if (await DB.Settings.get('onboarding-complete', false)) return false;
    await DB.Settings.set('onboarding-complete', true);
    return true;
  });
  if (flagged) {
    await page.reload();
    await page.waitForFunction(() => !!document.getElementById('nav')?.offsetHeight, { timeout: 12000 });
  }
  await page.waitForFunction(() => !document.getElementById('onboarding-overlay'), { timeout: 8000 });
  await page.locator('button[data-s="s-profile"]').click();
  await expect(page.locator('#s-profile')).toHaveClass(/active/, { timeout: 10000 });
  await page.waitForSelector('#app-build-stamp', { state: 'attached', timeout: 10000 });
}

test.describe('UX-2j — жест Лаборатории', () => {
  test('скрыта по умолчанию, 4 тапа не открывают, 5-й открывает', async ({ page }) => {
    await openProfile(page);
    const lab = page.locator('#profile-lab-block');
    const stamp = page.locator('#app-build-stamp');
    await expect(lab).toBeHidden();
    for (let i = 0; i < 4; i++) await stamp.click();
    await expect(lab).toBeHidden();
    await stamp.click();
    await expect(lab).toBeVisible();
    await expect(page.locator('#profile-lab')).toHaveJSProperty('open', true);
    await expect(page.locator('#lab-sw-reinstall')).toBeVisible();
  });

  test('«Снаряды» в Лаборатории скрыты, пока флаг gym-equipment выключен', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ap-flag-gym-equipment', '0'));
    await openProfile(page);
    for (let i = 0; i < 5; i++) await page.locator('#app-build-stamp').click();
    await expect(page.locator('#profile-lab')).toHaveJSProperty('open', true);
    await expect(page.locator('#lab-equipment')).toBeHidden();
  });

  test('«Снаряды» в Лаборатории видны по умолчанию (gym-equipment ON с пачкой B)', async ({ page }) => {
    await openProfile(page);
    for (let i = 0; i < 5; i++) await page.locator('#app-build-stamp').click();
    await expect(page.locator('#lab-equipment')).toBeVisible();
  });

  test('селектор рендера панды, три Core-флага и кнопка Safe Mode работают вживую', async ({ page }) => {
    await openProfile(page);
    for (let i = 0; i < 5; i++) await page.locator('#app-build-stamp').click();

    await expect(page.locator('#lab-var-panda-renderer')).toBeVisible();
    await expect(page.locator('#sw-lab-core-ready-strip')).toBeVisible();
    await expect(page.locator('#sw-lab-core-composer-dock')).toBeVisible();
    await expect(page.locator('#sw-lab-core-on-device')).toBeVisible();
    await expect(page.locator('#lab-flags-reset')).toBeVisible();

    // Переключаем рендер панды на SVG — FAB пересобирается без <video>.
    await page.locator('[data-variant="panda-renderer"][data-value="svg"]').click();
    await expect(page.locator('[data-variant="panda-renderer"][data-value="svg"]')).toHaveClass(/active/);
    await expect(page.locator('[data-lab-var-changed="panda-renderer"]')).toBeVisible();
    await expect(page.locator('#claude-fab-video')).toHaveCount(0);
    await expect(page.locator('#claude-fab .fab-content svg')).toHaveCount(1);

    // Переключаем рендер панды на video-atlas — монтируется .panda-atlas-stage, сохраняя .fab-close-btn!
    await page.locator('[data-variant="panda-renderer"][data-value="video-atlas"]').click();
    await expect(page.locator('[data-variant="panda-renderer"][data-value="video-atlas"]')).toHaveClass(/active/);
    await expect(page.locator('#claude-fab .panda-atlas-stage')).toHaveCount(1);
    await expect(page.locator('#claude-fab-container .fab-close-btn')).toHaveCount(1);
    await expect(page.locator('#claude-fab-video')).toHaveCount(1);

    // Включаем один из Core-флагов и проверяем Safe Mode сброс.
    await page.locator('[data-action="settings:toggleLab"][data-flag="core-ready-strip"]').click();
    await expect(page.locator('#sw-lab-core-ready-strip')).toHaveClass(/on/);

    await page.locator('#lab-flags-reset').click();
    await expect(page.locator('#sw-lab-core-ready-strip')).not.toHaveClass(/on/);
    await expect(page.locator('[data-variant="panda-renderer"][data-value="auto"]')).toHaveClass(/active/);
    await expect(page.locator('[data-lab-var-changed="panda-renderer"]')).toBeHidden();
    await expect(page.locator('#claude-fab .panda-rig-canvas')).toHaveCount(1);
  });

  test('panda-rig-fab: дефолт ON монтирует .panda-rig-canvas, kill-switch OFF откатывает на видео, Safe Mode возвращает дефолт', async ({ page }) => {
    await openProfile(page);
    for (let i = 0; i < 5; i++) await page.locator('#app-build-stamp').click();

    await expect(page.locator('#sw-lab-panda-rig-fab')).toHaveClass(/on/);
    await expect(page.locator('#claude-fab .panda-rig-canvas')).toHaveCount(1);
    await expect(page.locator('#claude-fab .panda-rig-canvas')).toBeVisible();
    await expect(page.locator('#claude-fab-container .fab-sound-btn')).toBeHidden();
    await expect(page.locator('#claude-fab-video')).toHaveCount(0);

    // Kill-switch OFF в Лаборатории откатывает FAB на видео-маскот.
    await page.locator('[data-action="settings:toggleLab"][data-flag="panda-rig-fab"]').click();
    await expect(page.locator('#sw-lab-panda-rig-fab')).not.toHaveClass(/on/);
    await expect(page.locator('#claude-fab .panda-rig-canvas')).toHaveCount(0);
    await expect(page.locator('#claude-fab-video')).toHaveCount(1);

    // Safe Mode возвращает дефолт (panda-rig-fab ON).
    await page.locator('#lab-flags-reset').click();
    await expect(page.locator('#sw-lab-panda-rig-fab')).toHaveClass(/on/);
    await expect(page.locator('#claude-fab .panda-rig-canvas')).toHaveCount(1);
    await expect(page.locator('#claude-fab-video')).toHaveCount(0);
  });

  test('URL Safe Mode (?flags=reset) сбрасывает флаги и чистит адресную строку', async ({ page }) => {
    await openProfile(page);
    await page.evaluate(() => {
      localStorage.setItem('ap-flag-core-ready-strip', '1');
      localStorage.setItem('ap-var-panda-renderer', 'svg');
    });
    await page.goto(`${BASE}/?flags=reset`);
    await page.waitForFunction(() => !!document.getElementById('nav')?.offsetHeight, { timeout: 12000 });
    const state = await page.evaluate(() => ({
      search: location.search,
      flagVal: localStorage.getItem('ap-flag-core-ready-strip'),
      varVal: localStorage.getItem('ap-var-panda-renderer'),
    }));
    expect(state.search).toBe('');
    expect(state.flagVal).toBeNull();
    expect(state.varVal).toBeNull();
  });
});
