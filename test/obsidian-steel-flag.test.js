// @ts-check
/**
 * Obsidian Steel UI (A1–A5) feature flag guard:
 *  - Default OFF in DEFAULTS, listed in LAB_FLAGS
 *  - 3-language en/ru/el parity in js/locale.lab.js
 *  - Synchronous theme-boot.js sets data-ui without import/export
 *  - profile.js updates data-ui live in toggleLabFlag & resetLabFlags
 *  - shell.js syncs data-screen and Pill-Dock thumb via transform only
 *  - CSS scoping: obsidian-steel rules stay behind html[data-ui='obsidian-steel']
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (/** @type {string} */ rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});

const { flag, setLabFlag, LAB_FLAGS, allFlags } = await import('../js/flags.js');
const { LAB_DICT } = await import('../js/locale.lab.js');

describe('obsidian-steel-ui feature flag contract', () => {
  test('default OFF and exposed in LAB_FLAGS', () => {
    store.clear();
    assert.equal(allFlags()['obsidian-steel-ui'], false);
    assert.equal(flag('obsidian-steel-ui'), false);
    assert.ok(LAB_FLAGS.includes('obsidian-steel-ui'));
    setLabFlag('obsidian-steel-ui', true);
    assert.equal(flag('obsidian-steel-ui'), true);
    setLabFlag('obsidian-steel-ui', false);
    assert.equal(store.has('ap-flag-obsidian-steel-ui'), false);
  });

  test('en / ru / el localization keys present in locale.lab.js', () => {
    for (const lang of ['en', 'ru', 'el']) {
      for (const key of ['lab.obsidian-steel-ui', 'lab.obsidian-steel-ui_sub']) {
        assert.ok(LAB_DICT[lang][key]?.length > 0, `${lang}:${key}`);
      }
    }
  });

  test('theme-boot.js applies data-ui synchronously before first paint', () => {
    const boot = read('js/theme-boot.js');
    assert.ok(!/^\s*(import|export)\s/m.test(boot));
    assert.ok(boot.includes("ap-flag-obsidian-steel-ui"));
    assert.ok(boot.includes("setAttribute('data-ui', 'obsidian-steel')"));
  });

  test('profile.js toggles and resets data-ui live', () => {
    const src = read('js/profile.js');
    assert.match(src, /name === 'obsidian-steel-ui'/);
    assert.match(src, /setAttribute\('data-ui', 'obsidian-steel'\)/);
    assert.match(src, /removeAttribute\('data-ui'\)/);
  });

  test('shell.js syncs data-screen and Pill-Dock thumb transform', () => {
    const src = read('js/shell.js');
    assert.match(src, /setAttribute\('data-screen', id\)/);
    assert.match(src, /\.nav-pill-thumb/);
    assert.match(src, /translateX\(\$\{idx \* 100\}%\)/);
  });

  test('OFF path keeps Pill-Dock helpers hidden and Train uses 16px', () => {
    const base = read('css/base.css');
    const workout = read('css/workout.css');
    const intel = read('css/intel.css');
    assert.match(base, /\.nav-fade-scrim,\s*\.nav-pill-thumb\s*\{\s*display:\s*none;/);
    assert.match(base, /html\[data-ui='obsidian-steel'\]\[data-screen='s-train'\]\s*\{\s*--bar-pad:\s*var\(--sp-2\);/);
    assert.match(workout, /html\[data-ui='obsidian-steel'\] #s-train\s*\{\s*padding:\s*72px var\(--sp-2\)/);
    assert.match(intel, /html\[data-ui='obsidian-steel'\]\s*\{\s*--font-intel:\s*var\(--font-heading\);/);
  });

  test('index.html keeps 4 nav buttons and adds aria-hidden dock helpers', () => {
    const html = read('index.html');
    assert.ok(html.includes('class="nav-fade-scrim" aria-hidden="true"'));
    assert.ok(html.includes('class="nav-pill-thumb" aria-hidden="true"'));
    assert.equal((html.match(/class="nav-btn\b/g) || []).length, 4);
  });
});
