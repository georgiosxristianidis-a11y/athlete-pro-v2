// @ts-check
/**
 * Страховочный каркас флагов и MascotHost (PR #1 `gemini/flag-safety-harness`).
 *
 * Проверяет:
 *  1) Многовариантные флаги (`VARIANT_DEFAULTS`, `variant`, `setLabVariant`,
 *     `isVariantOverridden`) с белым списком и снятием override при возврате в дефолт.
 *  2) Safe Mode (`resetAllFlags` + URL `?flags=reset`) без порчи посторонних ключей.
 *  3) 3-языковой паритет `js/locale.lab.js` (`en === ru === el`) и fallback в `t()`.
 *  4) `MascotHost`: матрица `resolvePandaRenderer`, `try/catch` Error Boundary
 *     (автооткат на SVG при сбое адаптера), и фикс `syncFabEngineVisual`
 *     (переключение ИИ-движка больше не стирает `<video id="claude-fab-video">`).
 *  5) Инварианты швов (`profile.js`, `ai-settings.view.js`, `mascot-host.js`).
 *  6) Комбинированная матрица P.A.N.D.A. Core: все 3 новых флага в Лаборатории
 *     (`core-ready-strip` + `core-composer-dock` + `core-on-device`) одновременно ON.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'fake-indexeddb/auto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (/** @type {string} */ rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const _ls = new Map();
globalThis.localStorage = /** @type {any} */ ({
  get length() {
    return _ls.size;
  },
  key: (i) => Array.from(_ls.keys())[i] ?? null,
  getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: (k) => _ls.delete(k),
});

globalThis.window = /** @type {any} */ ({
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
});

/** Минимальный DOM-мок для проверки DOM-узлов MascotHost без JSDOM. */
function makeElement(tag) {
  const attrs = new Map();
  const classes = new Set();
  /** @type {any[]} */
  let children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    isConnected: true,
    attributes: attrs,
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      },
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    appendChild: (node) => {
      children.push(node);
      return node;
    },
    replaceChildren: (...nodes) => {
      children = [...nodes];
    },
    get children() {
      return children;
    },
    querySelector: (sel) => {
      const stack = [...children];
      while (stack.length) {
        const cur = stack.shift();
        if (!cur) continue;
        if (sel.startsWith('#') && cur.id === sel.slice(1)) return cur;
        if (sel.startsWith('.') && cur.classList?.contains(sel.slice(1))) return cur;
        if (Array.isArray(cur.children)) stack.push(...cur.children);
      }
      return null;
    },
  };
  return el;
}

globalThis.document = /** @type {any} */ ({
  createElement: (tag) => makeElement(tag),
  createElementNS: (_ns, tag) => makeElement(tag),
  addEventListener: () => {},
  removeEventListener: () => {},
  getElementById: () => null,
});

const {
  flag,
  setFlag,
  setLabFlag,
  isOverridden,
  LAB_FLAGS,
  VARIANT_DEFAULTS,
  variant,
  setLabVariant,
  isVariantOverridden,
  allVariants,
  resetAllFlags,
  applySafeModeUrl,
} = await import('../js/flags.js');

const { LAB_DICT, labT } = await import('../js/locale.lab.js');
const { resolvePandaRenderer, mountFabMascot, destroyFabMascot, syncFabEngineVisual } = await import(
  '../js/shared/mascot-host.js'
);

describe('VARIANT_DEFAULTS и многовариантные флаги', () => {
  test('panda-renderer: дефолт auto, allowlist, снятие override при возврате в дефолт', () => {
    _ls.clear();
    assert.deepEqual(VARIANT_DEFAULTS['panda-renderer'].options, [
      'auto',
      'svg',
      'video-linear',
      'video-moods',
      'video-atlas',
    ]);
    assert.equal(variant('panda-renderer'), 'auto');
    assert.equal(isVariantOverridden('panda-renderer'), false);

    assert.equal(setLabVariant('panda-renderer', 'svg'), true);
    assert.equal(variant('panda-renderer'), 'svg');
    assert.equal(isVariantOverridden('panda-renderer'), true);
    assert.equal(_ls.get('ap-var-panda-renderer'), 'svg');
    assert.deepEqual(allVariants(), { 'panda-renderer': 'svg' });

    assert.equal(setLabVariant('panda-renderer', 'auto'), true);
    assert.equal(variant('panda-renderer'), 'auto');
    assert.equal(isVariantOverridden('panda-renderer'), false);
    assert.equal(_ls.has('ap-var-panda-renderer'), false);
  });

  test('мусор в setLabVariant или localStorage отвергается', () => {
    _ls.clear();
    assert.equal(setLabVariant('panda-renderer', 'broken-engine'), false);
    assert.equal(setLabVariant('unknown-variant', 'svg'), false);
    assert.equal(variant('unknown-variant'), '');

    _ls.set('ap-var-panda-renderer', 'xss-payload');
    assert.equal(variant('panda-renderer'), 'auto');
    assert.equal(isVariantOverridden('panda-renderer'), false);
  });
});

describe('Safe Mode: resetAllFlags и URL ?flags=reset', () => {
  test('resetAllFlags чистит ap-flag-* и ap-var-* (вкл. устаревшие), не трогая прочие ключи', () => {
    _ls.clear();
    setFlag('fab-video', false);
    setLabFlag('core-ready-strip', true);
    setLabVariant('panda-renderer', 'video-linear');
    _ls.set('ap-flag-legacy-dead-flag', '1');
    _ls.set('ap-theme', 'dark');

    const cleared = resetAllFlags();
    assert.ok(cleared >= 4, `ждали минимум 4 снятых ключа, получили ${cleared}`);
    assert.equal(flag('fab-video'), true);
    assert.equal(flag('core-ready-strip'), false);
    assert.equal(variant('panda-renderer'), 'auto');
    assert.equal(_ls.has('ap-flag-legacy-dead-flag'), false);
    assert.equal(_ls.get('ap-theme'), 'dark', 'чужие настройки не должны стираться');
  });

  test('applySafeModeUrl срабатывает только на ?flags=reset и аккуратно чистит query', () => {
    _ls.clear();
    setLabFlag('core-composer-dock', true);
    setLabVariant('panda-renderer', 'svg');

    assert.equal(applySafeModeUrl('?flags=keep'), false);
    assert.equal(flag('core-composer-dock'), true);

    let cleaned = null;
    const hit = applySafeModeUrl('?foo=1&flags=reset&bar=2', (next) => {
      cleaned = next;
    });
    assert.equal(hit, true);
    assert.equal(cleaned, '?foo=1&bar=2');
    assert.equal(flag('core-composer-dock'), false);
    assert.equal(variant('panda-renderer'), 'auto');
  });
});

describe('js/locale.lab.js: паритет 3 языков и откат в t()', () => {
  test('en, ru и el имеют идентичный набор непустых ключей без эмодзи', () => {
    const enKeys = Object.keys(LAB_DICT.en).sort();
    const ruKeys = Object.keys(LAB_DICT.ru).sort();
    const elKeys = Object.keys(LAB_DICT.el).sort();
    assert.deepEqual(ruKeys, enKeys, 'ru ключи разошлись с en');
    assert.deepEqual(elKeys, enKeys, 'el ключи разошлись с en');
    for (const lang of /** @type {const} */ (['en', 'ru', 'el'])) {
      for (const k of enKeys) {
        const val = LAB_DICT[lang][k];
        assert.ok(typeof val === 'string' && val.trim().length > 0, `пустое значение ${lang}.${k}`);
        assert.equal(/\p{Extended_Pictographic}/u.test(val), false, `эмодзи запрещены: ${lang}.${k}`);
      }
    }
  });

  test('labT читает локальный словарь и падает в locale.store.js для старых флагов', () => {
    assert.ok(labT('lab.core-ready-strip').length > 0);
    assert.notEqual(labT('lab.core-ready-strip'), 'lab.core-ready-strip');
    assert.notEqual(labT('lab.sw-cache-first'), 'lab.sw-cache-first');
  });
});

describe('MascotHost: роутинг, Error Boundary и syncFabEngineVisual', () => {
  test('resolvePandaRenderer покрывает auto и явные режимы', () => {
    _ls.clear();
    assert.equal(resolvePandaRenderer({ renderer: 'auto', fabVideo: true, pandaMoods: true }), 'video-moods');
    assert.equal(resolvePandaRenderer({ renderer: 'auto', fabVideo: true, pandaMoods: false }), 'video-linear');
    assert.equal(resolvePandaRenderer({ renderer: 'auto', fabVideo: false, pandaMoods: true }), 'svg');
    assert.equal(resolvePandaRenderer({ renderer: 'svg', fabVideo: true, pandaMoods: true }), 'svg');
    assert.equal(resolvePandaRenderer({ renderer: 'video-linear', fabVideo: false }), 'video-linear');
    assert.equal(resolvePandaRenderer({ renderer: 'video-moods', fabVideo: false }), 'video-moods');
    assert.equal(resolvePandaRenderer({ renderer: 'video-atlas', fabVideo: false }), 'video-atlas');
  });

  test('mountFabMascot: video-atlas монтируется неразрушающе и откатывается на SVG при сбое манифеста', async () => {
    _ls.clear();
    const manifest = JSON.parse(read('assets/panda-v2/atlas/panda-atlas.manifest.json'));
    const { validateManifest, resolveMoodId, createMoodFSM, talkDurationMs } = await import(
      '../js/shared/panda-atlas.js'
    );
    assert.equal(validateManifest(manifest).ok, true);
    assert.equal(manifest.atlas.mp4.singlePass, true);
    assert.ok(manifest.atlas.mp4.ssimAll >= 0.94, `SSIM too low: ${manifest.atlas.mp4.ssimAll}`);
    assert.equal(resolveMoodId(manifest, 'squint'), 'squint_watch');
    assert.equal(talkDurationMs(manifest, 'judge', 'Бамбук остыл.'), 0);

    let clock = 1000;
    const fsm = createMoodFSM(manifest, { minDwellMs: 700, now: () => clock });
    assert.equal(fsm.request('cheer', { hold: 3000 }).accepted, true);
    clock += 200;
    assert.equal(fsm.request('chew').reason, 'hold_active');

    const container = makeElement('div');
    const closeBtn = makeElement('div');
    closeBtn.classList.add('fab-close-btn');
    const sndBtn = makeElement('button');
    sndBtn.classList.add('fab-sound-btn');
    const fab = makeElement('button');
    fab.id = 'claude-fab';
    const content = makeElement('div');
    content.classList.add('fab-content');
    fab.appendChild(content);
    container.appendChild(closeBtn);
    container.appendChild(sndBtn);
    container.appendChild(fab);

    let destroyed = false;
    const ok = await mountFabMascot(container, fab, content, {
      mode: 'video-atlas',
      engine: 'anthropic',
      loadManifest: async () => manifest,
      loadAtlas: async () => ({
        loadPandaAtlasManifest: async () => manifest,
        attachPandaAtlas: (_host, _m, opts) => {
          assert.equal(opts.stageContainer, content);
          assert.equal(opts.videoId, 'claude-fab-video');
          assert.equal(opts.preload, 'metadata');
          const stage = makeElement('div');
          stage.classList.add('panda-atlas-stage');
          opts.stageContainer.appendChild(stage);
          return {
            destroy: () => {
              destroyed = true;
            },
          };
        },
      }),
    });
    assert.equal(ok.mode, 'video-atlas');
    assert.equal(ok.fallback, false);
    assert.equal(container.querySelector('.fab-close-btn'), closeBtn, 'соседняя кнопка закрытия FAB сохранена');

    // Error Boundary: падение загрузки манифеста -> вызывает destroy прошлого ctrl и откатывает FAB на SVG.
    const fb = await mountFabMascot(container, fab, content, {
      mode: 'video-atlas',
      engine: 'gemini',
      loadManifest: async () => {
        throw new Error('simulated manifest 404');
      },
      loadAtlas: async () => ({
        loadPandaAtlasManifest: async () => {
          throw new Error('simulated manifest 404');
        },
        attachPandaAtlas: () => ({}),
      }),
    });
    assert.equal(destroyed, true);
    assert.equal(fb.mode, 'svg');
    assert.equal(fb.fallback, true);
    assert.equal(fab.classList.contains('video-mode'), false);
    assert.equal(sndBtn.hidden, true);
    assert.equal(content.children[0].tagName, 'SVG');
  });

  test('mountFabMascot: video-moods монтирует video с preload=metadata, а при сбое откатывается на SVG', async () => {
    _ls.clear();
    const container = makeElement('div');
    const sndBtn = makeElement('button');
    sndBtn.classList.add('fab-sound-btn');
    const fab = makeElement('button');
    fab.id = 'claude-fab';
    const content = makeElement('div');
    content.classList.add('fab-content');
    fab.appendChild(content);
    container.appendChild(sndBtn);
    container.appendChild(fab);

    let moodAttached = false;
    let moodDestroyed = 0;
    const ok = await mountFabMascot(container, fab, content, {
      mode: 'video-moods',
      engine: 'anthropic',
      loadVideo: async () => ({
        PANDA_VIDEO_SRC: 'assets/panda-voice.mp4',
        PANDA_POSTER_SRC: 'assets/panda-poster.jpg',
        initPandaVideo: () => {},
      }),
      loadMood: async () => ({
        attachMood: () => {
          moodAttached = true;
          return {
            destroy: () => {
              moodDestroyed++;
            },
          };
        },
      }),
    });
    assert.equal(ok.mode, 'video-moods');
    assert.equal(ok.fallback, false);
    assert.equal(moodAttached, true);
    assert.equal(moodDestroyed, 0);
    assert.equal(fab.classList.contains('video-mode'), true);
    assert.equal(sndBtn.hidden, false);
    const mountedVideo = content.children[0];
    assert.equal(mountedVideo.tagName, 'VIDEO');
    assert.equal(mountedVideo.id, 'claude-fab-video');
    assert.equal(mountedVideo.getAttribute('preload'), 'metadata');

    // Повторное монтирование (и откат Error Boundary) обязано вызвать destroy() прошлого контроллера.
    const fb = await mountFabMascot(container, fab, content, {
      mode: 'video-moods',
      engine: 'gemini',
      loadVideo: async () => ({
        PANDA_VIDEO_SRC: 'assets/panda-voice.mp4',
        PANDA_POSTER_SRC: 'assets/panda-poster.jpg',
        initPandaVideo: () => {},
      }),
      loadMood: async () => {
        throw new Error('simulated mood chunk crash');
      },
    });
    assert.equal(moodDestroyed, 1, 'предыдущий контроллер attachMood должен освобождаться до пересборки');
    assert.equal(fb.mode, 'svg');
    assert.equal(fb.fallback, true);
    assert.equal(fab.classList.contains('video-mode'), false);
    assert.equal(sndBtn.hidden, true);
    assert.equal(content.children[0].tagName, 'SVG');

    // Явный destroyFabMascot безопасен и идемпотентен.
    let explicitDestroyed = 0;
    await mountFabMascot(container, fab, content, {
      mode: 'video-moods',
      engine: 'anthropic',
      loadVideo: async () => ({
        PANDA_VIDEO_SRC: 'assets/panda-voice.mp4',
        PANDA_POSTER_SRC: 'assets/panda-poster.jpg',
        initPandaVideo: () => {},
      }),
      loadMood: async () => ({
        attachMood: () => ({
          destroy: () => {
            explicitDestroyed++;
          },
        }),
      }),
    });
    destroyFabMascot(container);
    destroyFabMascot(container);
    assert.equal(explicitDestroyed, 1);
  });

  test('syncFabEngineVisual сохраняет <video id="claude-fab-video"> при смене движка и обновляет SVG в svg-режиме', () => {
    _ls.clear();
    const fab = makeElement('button');
    fab.id = 'claude-fab';
    const content = makeElement('div');
    content.classList.add('fab-content');
    const video = makeElement('video');
    video.id = 'claude-fab-video';
    content.appendChild(video);
    fab.appendChild(content);

    // Живое видео на месте — смена движка на Gemini трогает только класс .gemini-mode.
    const resVideo = syncFabEngineVisual(fab, 'gemini');
    assert.equal(resVideo, 'video-preserved');
    assert.equal(fab.classList.contains('gemini-mode'), true);
    assert.equal(content.children[0], video, 'видео-панда не должна затираться при смене движка');

    // В SVG-режиме без видео — обновляет SVG-узел на новый движок.
    setLabVariant('panda-renderer', 'svg');
    content.replaceChildren();
    const resSvg = syncFabEngineVisual(fab, 'anthropic');
    assert.equal(resSvg, 'svg-updated');
    assert.equal(fab.classList.contains('gemini-mode'), false);
    assert.equal(content.children[0].tagName, 'SVG');
  });
});

describe('Швы интеграции и чистота MascotHost', () => {
  test('profile.js использует setLabFlag в toggleFabVideo и togglePandaMoods (нет залипания)', () => {
    const src = read('js/profile.js');
    const fabFn = src.slice(src.indexOf('async function toggleFabVideo()'), src.indexOf('async function togglePandaMoods()'));
    const moodFn = src.slice(src.indexOf('async function togglePandaMoods()'), src.indexOf('async function toggleLabFlag('));
    assert.match(fabFn, /setLabFlag\('fab-video'/);
    assert.equal(/\bsetFlag\(/.test(fabFn), false);
    assert.match(moodFn, /setLabFlag\('panda-moods'/);
    assert.match(moodFn, /setLabFlag\('fab-video', true\)/);
    assert.equal(/\bsetFlag\(/.test(moodFn), false);
  });

  test('ai-settings.view.js делегирует визуал FAB в syncFabEngineVisual', () => {
    const src = read('js/ai-settings.view.js');
    assert.match(src, /syncFabEngineVisual\(fab,\s*result\.engine\)/);
    assert.equal(src.includes('Claude._geminiIcon()'), false);
    assert.equal(src.includes('Claude._claudeIcon()'), false);
  });

  test('mascot-host.js не использует innerHTML и addEventListener', () => {
    const src = read('js/shared/mascot-host.js');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    assert.equal(/\binnerHTML\b/.test(code), false);
    assert.equal(/\baddEventListener\b/.test(code), false);
  });

  test('каждый ключ VARIANT_DEFAULTS покрыт 3 языками в locale.lab.js, а UI Лаборатории итерирует их динамически', () => {
    for (const [name, spec] of Object.entries(VARIANT_DEFAULTS)) {
      const base = name.replace(/-/g, '_');
      const keys = [`lab.${base}`, `lab.${base}_sub`, ...spec.options.map((o) => `lab.${base}_${o.replace(/-/g, '_')}`)];
      for (const lang of /** @type {const} */ (['en', 'ru', 'el'])) {
        for (const k of keys) {
          assert.ok(LAB_DICT[lang][k], `отсутствует ключ ${lang}.${k}`);
        }
      }
    }
    const settingsSrc = read('js/profile.view/settings.js');
    const renderLabFn = settingsSrc.slice(settingsSrc.indexOf('export function renderLab('));
    assert.match(renderLabFn, /Object\.entries\(VARIANT_DEFAULTS\)/);
    assert.equal(renderLabFn.includes('panda-renderer'), false, 'renderLab не должен хардкодить panda-renderer');

    const profileSrc = read('js/profile.js');
    const relabelFn = profileSrc.slice(
      profileSrc.indexOf('function _relabelLab()'),
      profileSrc.indexOf('function _refreshPassport('),
    );
    assert.match(relabelFn, /data-lab-var-title/);
    assert.match(relabelFn, /data-lab-var-sub/);
    assert.equal(relabelFn.includes('panda-renderer'), false, '_relabelLab не должен хардкодить panda-renderer');
  });

  test('resetLabFlags синхронизирует sw-cache-first с SW и вызывает _rebuildFab, а dismissFAB чистит контроллер', () => {
    const profileSrc = read('js/profile.js');
    const resetFn = profileSrc.slice(
      profileSrc.indexOf('async function resetLabFlags()'),
      profileSrc.indexOf('async function exportData()'),
    );
    assert.match(resetFn, /postMessage\(\{\s*type:\s*'sw-cache-first'/);
    assert.match(resetFn, /await _rebuildFab\(\)/);

    const claudeSrc = read('js/claude.view.js');
    const dismissFn = claudeSrc.slice(
      claudeSrc.indexOf('async function dismissFAB()'),
      claudeSrc.indexOf('async function open('),
    );
    assert.match(dismissFn, /destroyFabMascot\(el\)/);
  });
});

describe('Матричный тест P.A.N.D.A. Core: все 3 новых флага Лаборатории одновременно ON', () => {
  test('core-ready-strip + core-composer-dock + core-on-device сосуществуют без конфликтов и сети', async () => {
    _ls.clear();
    for (const f of ['core-ready-strip', 'core-composer-dock', 'core-on-device']) {
      assert.ok(LAB_FLAGS.includes(f), `${f} обязан быть выведен в LAB_FLAGS`);
      setLabFlag(f, true);
      assert.equal(flag(f), true);
      assert.equal(isOverridden(f), true);
    }

    /** @type {string[]} */
    const netCalls = [];
    globalThis.fetch = /** @type {any} */ (async (url) => {
      netCalls.push(String(url));
      return new Response('{}', { status: 200 });
    });

    const { initPrivacy } = await import('../js/privacy.store.js');
    await initPrivacy();

    const { buildReadyStrip } = await import('../js/intel.ready-strip.js');
    const Dock = await import('../js/intel.dock.js');
    const { onDeviceMode, onDeviceCardHtml } = await import('../js/intel.on-device.js');

    const readyHtml = buildReadyStrip({
      index: 84,
      cns: 26,
      confidence: 'high',
      parts: { recovery: 88, acwr: 80, monotony: 82, trend: 86 },
    });
    const L = {
      status: 'Status',
      logs: 'Log',
      close: 'Close',
      summary: 'Summary',
      analysis: 'Analysis',
      biometry: 'Biometry',
      modules: 'Modules',
    };
    const dockGridHtml = Dock.modulesGridHtml(L, '');
    const journalBtnHtml = Dock.journalButtonHtml(L);
    const journalTplHtml = Dock.journalTplHtml(L);

    assert.equal(onDeviceMode(), true);
    const onDeviceHtml = onDeviceCardHtml();

    assert.match(readyHtml, /intel-ready-strip/);
    assert.match(readyHtml, /84/);
    assert.match(dockGridHtml, /intel-mod/);
    assert.match(journalBtnHtml, /intel:openJournal/);
    assert.match(journalTplHtml, /intel-logs-container/);
    assert.match(onDeviceHtml, /class="intel-device"/);
    assert.deepEqual(netCalls, [], 'комбинация трёх флагов Core не должна дергать сеть');

    resetAllFlags();
    for (const f of ['core-ready-strip', 'core-composer-dock', 'core-on-device']) {
      assert.equal(flag(f), false);
      assert.equal(isOverridden(f), false);
    }
  });
});
