import { test, expect } from '@playwright/test';

// CI webServer listens on 3000 (playwright.config.js); 3003 was local-only.
const BASE = process.env.E2E_BASE || 'http://localhost:3000';

async function reachBioStep(page) {
  await page.locator('.ob-card[data-key="strength"]').click();
  await page.locator('#ob-next-btn').click();
  await page.locator('.ob-card[data-key="beginner"]').click();
  await page.locator('#ob-next-btn').click();
  await expect(
    page.getByRole('heading', { name: /tell us about you|немного о тебе/i })
  ).toBeVisible();
}

async function reachMetricsStep(page) {
  await reachBioStep(page);
  await page.locator('.ob-btn-tab[data-value="f"]').click();
  await page.locator('select[data-part="y"]').selectOption('1990');
  await page.locator('select[data-part="m"]').selectOption('05');
  await page.locator('select[data-part="d"]').selectOption('15');
  await page.locator('#ob-next-btn').click();
}

async function reachPrivacyStep(page) {
  await reachMetricsStep(page);
  await page.locator('input[data-key="height"]').fill('170');
  await page.locator('input[data-key="weight"]').fill('65');
  await page.locator('#ob-next-btn').click();
  await expect(page.getByRole('heading', { name: /privacy first|приватность/i })).toBeVisible();
}

test.describe('F-7/F-8 explicit onboarding choices', () => {
  test.use({ locale: 'en-US' });

  test('bio step requires sex tap even after DOB', async ({ page }) => {
    await page.goto(BASE);
    await expect(page.locator('#onboarding-overlay')).toBeVisible({ timeout: 8000 });
    await reachBioStep(page);

    await expect(page.locator('.ob-btn-tab[data-value="m"]')).not.toHaveClass(/active/);
    await expect(page.locator('.ob-btn-tab[data-value="f"]')).not.toHaveClass(/active/);
    await expect(page.locator('#ob-next-btn')).toBeDisabled();

    await page.locator('select[data-part="y"]').selectOption('1990');
    await page.locator('select[data-part="m"]').selectOption('05');
    await page.locator('select[data-part="d"]').selectOption('15');
    await expect(page.locator('#ob-next-btn')).toBeDisabled();

    await page.locator('.ob-btn-tab[data-value="f"]').click();
    await expect(page.locator('#ob-next-btn')).toBeEnabled();
  });

  test('privacy step requires card tap before continue', async ({ page }) => {
    await page.goto(BASE);
    await expect(page.locator('#onboarding-overlay')).toBeVisible({ timeout: 8000 });
    await reachPrivacyStep(page);

    await expect(page.locator('.ob-card[data-key="airgap"]')).not.toHaveClass(/active/);
    await expect(page.locator('.ob-card[data-key="cloud"]')).not.toHaveClass(/active/);
    await expect(page.locator('#ob-next-btn')).toBeDisabled();

    await page.locator('.ob-card[data-key="cloud"]').click();
    await expect(page.locator('#ob-next-btn')).toBeEnabled();
  });

  // Пилот P1: каждый ввод пересобирал шаг, поле теряло фокус и «180» превращалось в «1».
  // Набор именно клавишами: fill() ставит значение разом и бага не видит.
  test('height and weight typed key by key keep value, focus and draft', async ({ page }) => {
    await page.goto(BASE);
    await expect(page.locator('#onboarding-overlay')).toBeVisible({ timeout: 8000 });
    await reachMetricsStep(page);
    const height = page.locator('input[data-key="height"]');
    const weight = page.locator('input[data-key="weight"]');
    const next = page.locator('#ob-next-btn');

    await height.click();
    await page.keyboard.type('180', { delay: 40 });
    await expect(height).toHaveValue('180');
    await expect(height).toBeFocused();
    await expect(next).toBeDisabled();

    await weight.click();
    await page.keyboard.type('82.5', { delay: 40 });
    await expect(weight).toHaveValue('82.5');
    await expect(weight).toBeFocused();
    await expect(next).toBeEnabled();
    await expect(next).toHaveCSS('opacity', '1');

    for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
    await expect(next).toBeDisabled();
    await expect(next).toHaveCSS('opacity', '0.4');
    await page.keyboard.type('82.5', { delay: 40 });

    // Черновик пишется в IndexedDB асинхронно — ждём запись, потом перезагрузка.
    await expect.poll(() => page.evaluate(async () => {
      const { DB } = await import('/js/db.js');
      const d = await DB.Settings.get('ap-onboarding-draft', null);
      return `${d?.data?.height}/${d?.data?.weight}`;
    })).toBe('180/82.5');
    await page.reload();
    await expect(height).toHaveValue('180', { timeout: 8000 });
    await expect(weight).toHaveValue('82.5');
    await next.click();
    await expect(page.getByRole('heading', { name: /privacy first/i })).toBeVisible();
  });
});
