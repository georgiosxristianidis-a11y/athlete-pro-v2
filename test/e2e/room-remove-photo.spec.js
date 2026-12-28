// @ts-check
// «Убрать фото» в комнате атлета: кнопка лежит на аватаре, удаление — только после подтверждения.
import { test, expect } from '@playwright/test';
const BASE = process.env.E2E_BASE || 'http://localhost:3000';

test('удаление фото: бейдж на аватаре, отмена сохраняет, подтверждение удаляет', async ({ page }) => {
  await page.goto(BASE);
  await page.waitForFunction(
    () => document.getElementById('loading')?.classList.contains('hidden') || document.getElementById('onboarding-overlay')
  );
  await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    c.getContext('2d')?.fillRect(0, 0, 40, 40);
    await DB.Settings.set('onboarding-complete', true);
    await DB.Settings.set('athlete-photo', c.toDataURL('image/jpeg'));
  });
  await page.reload();
  await page.waitForFunction(() => (document.getElementById('nav')?.offsetHeight ?? 0) > 0);
  await page.evaluate(() => /** @type {any} */ (window).AthleteRoom.open());

  const btn = page.locator('.ar-remove-photo');
  await expect(btn).toBeVisible();
  const photo = () =>
    page.evaluate(async () => (await import('/js/db.js')).DB.Settings.get('athlete-photo', null));
  await expect
    .poll(async () => {
      const [b, a] = await Promise.all([btn.boundingBox(), page.locator('#ar-avatar-circle').boundingBox()]);
      return !!a && !!b && b.y < a.y + a.height / 2 && b.x > a.x + a.width / 2 && b.x < a.x + a.width;
    })
    .toBe(true);

  await btn.click();
  await page.locator('.confirm-overlay [data-act="cancel"]').click();
  await expect(page.locator('.confirm-overlay')).toHaveCount(0);
  expect(await photo()).toBeTruthy();

  await btn.click();
  await page.locator('.confirm-overlay [data-act="ok"]').click();
  await expect(btn).toHaveCount(0);
  expect(await photo()).toBeNull();
});
