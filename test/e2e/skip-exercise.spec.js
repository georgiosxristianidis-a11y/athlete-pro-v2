// @ts-check
/**
 * FIELD-1 — «Пропустить сегодня» из меню упражнения. Модель, сводку и префилл
 * держит test/skip-exercise.test.js; здесь — что пункт есть в меню, карточка
 * гаснет внизу, тап по ней возвращает на место и статус переживает перезагрузку.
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

const planNames = (page) =>
  page.evaluate(async () => {
    const { State } = await import('/js/workout.store.js');
    return State.plan.map((e) => ({ name: e.name, skipped: !!e.skipped }));
  });

test.describe('FIELD-1 — пропуск упражнения', () => {
  test.use({ locale: 'en-US' });

  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await startWorkout(page);
  });

  test('меню → «Skip today»: карточка гаснет внизу, тап возвращает на место', async ({ page }) => {
    const before = await planNames(page);
    const first = before[0].name;
    // PLAN-1: редкие (rare) пресета приходят уже погашенными — счёт от них.
    const rare = before.filter((e) => e.skipped).length;

    await page.locator('#ex-card-0 [data-action="wo:exMenu"]').click();
    const item = page.locator('.modal-overlay .menu-item', { hasText: 'Skip today' });
    await expect(item).toBeVisible();
    await item.click();

    const last = before.length - 1;
    await expect(page.locator(`#ex-card-${last}`)).toHaveClass(/ex-skipped/);
    const after = await planNames(page);
    expect(after[last]).toEqual({ name: first, skipped: true });
    // На погашенной карточке нет ни меню, ни блинов — тап только возвращает.
    await expect(page.locator(`#ex-card-${last} [data-action="wo:exMenu"]`)).toHaveCount(0);
    await expect(page.locator(`#ex-card-${last} [data-action="wo:plates"]`)).toHaveCount(0);

    await page.locator(`#ex-card-${last} .exercise-name`).click();
    await expect(page.locator('.ex-skipped')).toHaveCount(rare);
    expect(await planNames(page)).toEqual(before);
  });

  test('статус переживает перезагрузку страницы', async ({ page }) => {
    const rare = await page.locator('.ex-skipped').count(); // PLAN-1: редкие пресета
    await page.evaluate(() => window.Workout.skipExerciseToday(0));
    await expect(page.locator('.ex-skipped')).toHaveCount(rare + 1);
    await page.reload();
    await waitForBoot(page);
    await openTrain(page);
    await expect(page.locator('.ex-skipped')).toHaveCount(rare + 1, { timeout: 10000 });
  });
});

/* UX-1f — системная «назад» закрывает меню упражнения, а не уводит экран под
   ним. На 1.27.254 красный в обоих движках: back() уходил на s-home. */
const menu = (page) => page.locator('.modal-overlay', { has: page.locator('.menu-item') });

async function openMenu(page) {
  await page.locator('#ex-card-0 [data-action="wo:exMenu"]').click();
  await expect(menu(page)).toBeVisible();
}

test.describe('UX-1f — «назад» закрывает лист', () => {
  test.use({ locale: 'en-US' });

  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await startWorkout(page);
  });

  test('Back закрывает меню упражнения, экран тренировки остаётся', async ({ page }) => {
    await openMenu(page);
    await page.goBack();
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator('#s-train')).toHaveClass(/active/);
    await expect(page.locator('#s-home')).not.toHaveClass(/active/);
  });

  test('Escape закрывает меню так же', async ({ page }) => {
    await openMenu(page);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator('#s-train')).toHaveClass(/active/);
  });

  test('«Отмена» снимает запись: следующий Back листает экран, а не стоит на месте', async ({ page }) => {
    const before = await page.evaluate(() => history.length);
    await openMenu(page);
    await page.locator('.modal-overlay [data-action="wo:closeModal"]').click();
    await expect(menu(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => history.state?.overlay ?? null)).toBeNull();
    expect(await page.evaluate(() => history.length)).toBeGreaterThanOrEqual(before);
    await page.goBack();
    await expect(page.locator('#s-home')).toHaveClass(/active/);
  });
});

/* UX-2f — свайп вниз за ручку/шапку и тап по фону закрывают меню (флаг
   sheet-gestures). Закрытие — тем же close(), что и «назад»: запись history
   снимается одна, следующий Back листает экран. Chromium — настоящий тач через
   CDP; у WebKit CDP нет — синтетические PointerEvent (логика) и computed
   touch-action зон: `none` на самом листе-скроллере убил бы прокрутку в Safari.
   Флаг default ON с 13.12: основной набор идёт БЕЗ localStorage — проверяет
   дефолт; kill switch ('0') — отдельным блоком ниже. */
async function touchDrag(page, x, y0, y1, { steps = 8, stepMs = 0 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const pt = (y) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(y0) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y0 + ((y1 - y0) * i) / steps) });
    if (stepMs) await page.waitForTimeout(stepMs);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

const centerOf = async (loc) => {
  const b = await loc.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test.describe('UX-2f — жесты листа', () => {
  test.use({ locale: 'en-US' });

  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await startWorkout(page);
    await openMenu(page);
    // Вход листа (sheet-in, 0.3 с) должен доехать: иначе меряем середину анимации.
    await page.waitForFunction(() =>
      document.querySelector('.modal-overlay .modal-sheet')?.getAnimations().every((a) => a.playState !== 'running')
    );
  });

  test('зоны жеста: touch-action none только на ручке и шапке, лист скроллится', async ({ page }) => {
    const ta = await page.evaluate(() => {
      const s = document.querySelector('.modal-overlay .modal-sheet');
      const get = (el) => (el ? getComputedStyle(el).touchAction : null);
      return {
        handle: get(s.querySelector('.modal-handle')),
        head: get(s.querySelector('[data-sheet-drag]')),
        sheet: get(s),
        overlay: get(s.parentElement),
        item: get(s.querySelector('.menu-item')),
      };
    });
    expect(ta.handle).toBe('none');
    expect(ta.head).toBe('none');
    for (const k of ['sheet', 'overlay', 'item']) expect(ta[k], k).not.toBe('none');
  });

  test('тап по фону закрывает, следующий Back листает экран', async ({ page }) => {
    await menu(page).click({ position: { x: 20, y: 20 } });
    await expect(menu(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => history.state?.overlay ?? null)).toBeNull();
    await expect(page.locator('#s-train')).toHaveClass(/active/);
    await page.goBack();
    await expect(page.locator('#s-home')).toHaveClass(/active/);
  });

  test('тап по пункту не считается тапом по фону', async ({ page }) => {
    await page.locator('.modal-overlay [data-sheet-drag]').click();
    await expect(menu(page)).toBeVisible();
  });

  test('синтетический свайп за ручку на 120 px закрывает (логика, оба движка)', async ({ page }) => {
    await page.evaluate(() => {
      const h = document.querySelector('.modal-overlay .modal-handle');
      const r = h.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const ev = (type, y) =>
        h.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
      ev('pointerdown', r.y);
      for (let i = 1; i <= 6; i++) ev('pointermove', r.y + i * 20);
      ev('pointerup', r.y + 120);
    });
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator('#s-train')).toHaveClass(/active/);
  });

  test.describe('настоящий тач (CDP)', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'CDP есть только у Chromium');

    test('свайп за ручку на 120 px закрывает, Back листает экран', async ({ page }) => {
      const { x, y } = await centerOf(page.locator('.modal-overlay .modal-handle'));
      await touchDrag(page, x, y, y + 120);
      await expect(menu(page)).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => history.state?.overlay ?? null)).toBeNull();
      await expect(page.locator('#s-train')).toHaveClass(/active/);
      await page.goBack();
      await expect(page.locator('#s-home')).toHaveClass(/active/);
    });

    test('свайп за шапку тоже закрывает', async ({ page }) => {
      const { x, y } = await centerOf(page.locator('.modal-overlay [data-sheet-drag]'));
      await touchDrag(page, x, y, y + 120);
      await expect(menu(page)).toHaveCount(0);
    });

    test('короткий медленный свайп возвращает лист на место', async ({ page }) => {
      const { x, y } = await centerOf(page.locator('.modal-overlay .modal-handle'));
      await touchDrag(page, x, y, y + 40, { steps: 8, stepMs: 60 });
      await page.waitForTimeout(400);
      await expect(menu(page)).toBeVisible();
      expect(await page.evaluate(() => document.querySelector('.modal-overlay .modal-sheet').style.transform)).toBe('');
    });

    test('свайп по пунктам меню лист не закрывает', async ({ page }) => {
      const { x, y } = await centerOf(page.locator('.modal-overlay .menu-item').first());
      await touchDrag(page, x, y, y + 150);
      await page.waitForTimeout(400);
      await expect(menu(page)).toBeVisible();
    });
  });
});

test.describe('UX-2f — kill switch sheet-gestures=0', () => {
  test.use({ locale: 'en-US' });

  test('флаг 0: ручка декоративна, свайп за ручку лист не закрывает', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ap-flag-sheet-gestures', '0'));
    await openApp(page);
    await startWorkout(page);
    await openMenu(page);
    await page.waitForFunction(() =>
      document.querySelector('.modal-overlay .modal-sheet')?.getAnimations().every((a) => a.playState !== 'running')
    );
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.modal-overlay .modal-handle')).touchAction)).not.toBe('none');
    await page.evaluate(() => {
      const h = document.querySelector('.modal-overlay .modal-handle');
      const r = h.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const ev = (type, y) =>
        h.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
      ev('pointerdown', r.y);
      for (let i = 1; i <= 6; i++) ev('pointermove', r.y + i * 20);
      ev('pointerup', r.y + 120);
    });
    await page.waitForTimeout(400);
    await expect(menu(page)).toBeVisible();
  });
});
