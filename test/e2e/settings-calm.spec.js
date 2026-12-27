// @ts-check
/**
 * PROF-S1 — спокойные настройки Профиля (флаг `settings-calm`).
 * Язык и единицы выбираются листом; «назад» снимает лист, а не уходит с экрана.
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

async function openProfile(page, calm) {
  await page.addInitScript((on) => {
    localStorage.setItem('ap-flag-settings-calm', on ? '1' : '0');
  }, calm);
  await page.goto(BASE);
  await waitForBoot(page);
  await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('onboarding-complete', true);
    await DB.Settings.set('lang', 'en');
  });
  await page.reload();
  await waitForBoot(page);
  await page.waitForFunction(() => !document.getElementById('onboarding-overlay'), { timeout: 20000 });
  await page.locator('button[data-s="s-profile"]').click();
  await expect(page.locator('#s-profile')).toHaveClass(/active/, { timeout: 5000 });
}

const block = (page) => page.locator('#profile-settings-block');
const valueBtn = (page, pick) => block(page).locator(`.calm-value[data-pick="${pick}"]`);
const sheet = (page) => page.locator('.modal-sheet [role="radio"]').first();

test.describe('PROF-S1 settings-calm', () => {
  test('флаг OFF: класс не ставится, строки-значения скрыты', async ({ page }) => {
    await openProfile(page, false);
    await expect(block(page)).not.toHaveClass(/settings-calm/);
    await expect(valueBtn(page, 'lang')).toBeHidden();
    await expect(block(page).locator('[data-action="settings:setLang"][data-lang="ru"]')).toBeVisible();
  });

  test('язык: строка → лист → Русский, значение справа обновилось', async ({ page }) => {
    await openProfile(page, true);
    await expect(block(page)).toHaveClass(/settings-calm/);
    const btn = valueBtn(page, 'lang');
    await btn.scrollIntoViewIfNeeded();
    await expect(btn).toBeVisible();
    await expect(btn).toContainText('English');
    await btn.click();
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.modal-sheet [role="radio"][aria-checked="true"]')).toHaveText('English');
    await page.locator('.modal-sheet [role="radio"]', { hasText: 'Русский' }).click();
    await expect(page.locator('.modal-sheet [role="radio"]')).toHaveCount(0);
    await expect(valueBtn(page, 'lang')).toContainText('Русский');
    expect(await page.evaluate(async () => (await import('/js/locale.store.js')).getLang())).toBe('ru');
  });

  test('единицы: строка → лист → lbs; «назад» закрывает лист на месте', async ({ page }) => {
    await openProfile(page, true);
    const btn = valueBtn(page, 'unit');
    await btn.scrollIntoViewIfNeeded();
    await expect(btn).toContainText('kg');
    await btn.click();
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(page.locator('.modal-sheet [role="radio"]')).toHaveCount(0);
    await expect(page.locator('#s-profile')).toHaveClass(/active/);
    await valueBtn(page, 'unit').click();
    await page.locator('.modal-sheet [role="radio"]', { hasText: 'lbs' }).click();
    await expect(valueBtn(page, 'unit')).toContainText('lbs');
  });
});
