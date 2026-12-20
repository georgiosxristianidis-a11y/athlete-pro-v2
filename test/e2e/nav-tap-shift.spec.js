// @ts-check
/**
 * NAV-SHIFT — иконки нижней навигации «дёргаются» при смене экрана.
 *
 * Корень: go() (js/shell.js) меняет экран через document.startViewTransition, а
 * #nav входил в root-снимок. 0.3s root cross-fade смешивал старый кадр навигации
 * (иконка нажата — scale(--press-scale), старый цвет) с новым (полный размер,
 * акцент) — две полупрозрачные иконки разного размера читаются как сдвиг.
 * Геометрия при этом стабильна (boundingBox до/после совпадает до 0.01px),
 * поэтому тест ловит не координаты, а участие навигации в анимации перехода:
 * во время транзиции навигация не должна кроссфейдиться ни в одном снимке.
 * На тап по уже активной вкладке go() выходит рано — транзиции нет, Gio там
 * сдвига и не видит (17.12).
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';

async function boot(page) {
  await page.goto(BASE);
  await page.waitForFunction(() => document.getElementById('nav')?.offsetHeight > 0, { timeout: 12000 });
  await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('onboarding-complete', true);
  });
  await page.reload();
  await page.waitForFunction(() => document.getElementById('nav')?.offsetHeight > 0, { timeout: 12000 });
  await page.waitForFunction(() => !document.getElementById('onboarding-overlay'), { timeout: 20000 });
  await page.waitForTimeout(600);
}

const TARGETS = [
  ['s-home', 's-profile'],
  ['s-train', 's-home'],
  ['s-stats', 's-home'],
  ['s-profile', 's-home'],
];

test.describe('NAV-SHIFT: навигация не кроссфейдится при смене экрана', () => {
  for (const [to, from] of TARGETS) {
    test(`тап ${to}: #nav вне root cross-fade, иконки на месте`, async ({ page }) => {
      await boot(page);
      const hasVT = await page.evaluate(() => typeof document.startViewTransition === 'function');
      test.skip(!hasVT, 'движок без View Transitions — кроссфейда нет');

      await page.locator(`#nav button[data-s="${from}"]`).click();
      await expect(page.locator(`#s-${from.slice(2)}`)).toHaveClass(/active/);
      await page.waitForTimeout(700);

      // Отдельный давний дефект (есть и без фикса): на входе в s-home документ
      // на ~60 мс уезжает на scrollTop=1, весь #app вместе с nav — на 1px вверх.
      // Поэтому меряем иконку относительно #nav; сама дрожь — своя карточка (NAV-SCROLL1).
      const box = async () => page.evaluate((s) => {
        const n = document.getElementById('nav').getBoundingClientRect();
        const r = document.querySelector(`#nav button[data-s="${s}"] svg`).getBoundingClientRect();
        return { x: r.x - n.x, y: r.y - n.y, width: r.width, height: r.height };
      }, to);
      const before = await box();

      // Ловим кадр самой транзиции: пока она жива, смотрим, какие псевдо
      // анимируются и попадает ли навигация в root-снимок.
      await page.evaluate(() => {
        const orig = document.startViewTransition.bind(document);
        // @ts-ignore
        window.__vtProbe = null;
        document.startViewTransition = (cb) => {
          const t = orig(cb);
          t.ready.then(() => {
            const nav = document.getElementById('nav');
            // @ts-ignore
            window.__vtProbe = {
              navName: getComputedStyle(nav).viewTransitionName,
              navAnims: document.getAnimations()
                .map((a) => /** @type {KeyframeEffect} */ (a.effect)?.pseudoElement || '')
                .filter((p) => /\(nav\)/.test(p)),
            };
          }, () => {});
          return t;
        };
      });
      await page.locator(`#nav button[data-s="${to}"]`).tap();
      await expect(page.locator(`#${to}`)).toHaveClass(/active/);
      // @ts-ignore
      await page.waitForFunction(() => window.__vtProbe !== null, { timeout: 5000 });
      // @ts-ignore
      const probe = await page.evaluate(() => window.__vtProbe);

      // Навигация — свой снимок (иначе она в root и кроссфейдится вместе с экраном)…
      expect(probe.navName, 'nav в root-снимке → кроссфейд старой/новой иконки').toBe('nav');
      // …и этот снимок ничем не анимируется: новый кадр сразу, без смешивания.
      expect(probe.navAnims, 'у снимка nav не должно быть анимаций').toEqual([]);

      await page.waitForTimeout(700);
      const after = await box();
      for (const k of /** @type {const} */ (['x', 'y', 'width', 'height'])) {
        expect(Math.abs(after[k] - before[k]), `svg.${k}: ${before[k]} -> ${after[k]}`).toBeLessThan(0.5);
      }
    });
  }
});
