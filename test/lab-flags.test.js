// LAB-1 — Лаборатория в Профиле: тумблеры флагов вместо консоли DevTools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { flag, setLabFlag, isOverridden, LAB_FLAGS, allFlags } = await import('../js/flags.js');

test('LAB_FLAGS — только известные флаги, без провалившихся в поле drum-*', () => {
  const known = Object.keys(allFlags());
  for (const name of LAB_FLAGS) assert.ok(known.includes(name), `${name} нет в DEFAULTS`);
  assert.ok(!LAB_FLAGS.some((n) => n.startsWith('drum-')), 'drum-* обнуляли вес в поле');
});

test('тумблер: значение, равное дефолту, снимает override', () => {
  store.clear();
  const name = 'sw-cache-first'; // дефолт OFF
  setLabFlag(name, true);
  assert.equal(flag(name), true);
  assert.equal(isOverridden(name), true);
  setLabFlag(name, false);
  assert.equal(flag(name), false);
  assert.equal(isOverridden(name), false, 'выключение обратно к дефолту не должно оставлять "0"');
});

test('тумблер: выключенный ON-флаг пишет "0", включение обратно его снимает', () => {
  store.clear();
  const name = 'logger-sections'; // дефолт ON
  setLabFlag(name, false);
  assert.equal(store.get('ap-flag-' + name), '0');
  setLabFlag(name, true);
  assert.equal(isOverridden(name), false);
});

test('у каждого флага Лаборатории есть подписи на всех языках словаря', () => {
  const storeSrc = fs.readFileSync(new URL('../js/locale.store.js', import.meta.url), 'utf8');
  const labSrc = fs.readFileSync(new URL('../js/locale.lab.js', import.meta.url), 'utf8');
  for (const name of LAB_FLAGS) {
    for (const key of [`lab.${name}`, `lab.${name}_sub`]) {
      const storeHits = storeSrc.split(`'${key}':`).length - 1;
      const labHits = labSrc.split(`'${key}':`).length - 1;
      assert.ok(
        storeHits === 2 || labHits === 3,
        `${key}: ждём en+ru в locale.store.js (2) или en+ru+el в locale.lab.js (3), нашли store=${storeHits}, lab=${labHits}`,
      );
    }
  }
});

test('обработчик пропускает только белый список имён', () => {
  const src = fs.readFileSync(new URL('../js/profile.js', import.meta.url), 'utf8');
  assert.match(src, /if \(!LAB_FLAGS\.includes\(name\)\) return;/);
});

test('UX-2f: sheet-gestures в Лаборатории, подписи en/ru/el, дефолт ON с 13.12', async () => {
  assert.ok(LAB_FLAGS.includes('sheet-gestures'));
  assert.equal(allFlags()['sheet-gestures'], true, 'дефолт ON с 13.12 (решение Gio), тумблер — kill switch');
  const { LAB_DICT } = await import('../js/locale.lab.js');
  for (const lang of ['en', 'ru', 'el']) {
    for (const key of ['lab.sheet-gestures', 'lab.sheet-gestures_sub']) {
      assert.ok(LAB_DICT[lang][key]?.length > 0, `${lang}:${key}`);
    }
  }
});
