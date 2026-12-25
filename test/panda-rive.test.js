// @ts-check
/**
 * PANDA-RIVE (флаг `panda-rive`, OFF): дефолт, версия рантайма, матрица рендеров,
 * откат Rive -> риг -> SVG, пауза и разбор контроллера, пустой главный экран.
 */
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const _ls = new Map();
const g = /** @type {any} */ (globalThis);
g.localStorage = {
  getItem: (k) => _ls.get(k) ?? null,
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: (k) => _ls.delete(k),
};

/** Мини-DOM: ровно то, что трогают panda-rive.js, home-panda.js и mascot-host.js. */
class El extends EventTarget {
  constructor(tag = 'div') {
    super();
    this.tag = tag;
    this.children = /** @type {El[]} */ ([]);
    this.parent = /** @type {El|null} */ (null);
    this.style = /** @type {any} */ ({});
    this.className = '';
    this.isConnected = true;
    this.clientWidth = 64;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)),
    };
  }
  setAttribute() {}
  append(...els) { for (const e of els) this.appendChild(e); }
  appendChild(e) { e.parent = this; this.children.push(e); return e; }
  replaceChildren(...els) { this.children = []; this.append(...els); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  querySelector(sel) {
    for (const c of this.children) {
      if (`.${c.className}` === sel) return c;
      const deep = c.querySelector(sel);
      if (deep) return deep;
    }
    return null;
  }
}

const win = /** @type {any} */ (new EventTarget());
const doc = /** @type {any} */ (new EventTarget());
Object.assign(win, { devicePixelRatio: 1, setTimeout, clearTimeout, matchMedia: () => null });
Object.assign(doc, { hidden: false, createElement: (t) => new El(t), createElementNS: (_ns, t) => new El(t), querySelector: () => null });
g.window = win;
g.document = doc;
g.requestAnimationFrame = () => 0;

const { attachPandaRive, RUNTIME_VERSION } = await import('../js/shared/panda-rive.js');
const { mountHomePanda } = await import('../js/home-panda.js');
const { mountFabMascot, resolvePandaRenderer } = await import('../js/shared/mascot-host.js');
const { flag, LAB_FLAGS, VARIANT_DEFAULTS } = await import('../js/flags.js');

/** Подмена рантайма: считает старты, остановки и cleanup. */
function fakeRive({ fail = false } = {}) {
  const log = { start: 0, stop: 0, cleanup: 0, running: false, inputs: /** @type {any} */ ({}), opts: /** @type {any} */ (null) };
  const input = (n) => (log.inputs[n] ??= { value: undefined });
  class Rive {
    constructor(opts) {
      log.opts = opts;
      this.viewModelInstance = { boolean: input, number: input };
      queueMicrotask(() => (fail ? opts.onLoadError({ data: 'x' }) : opts.onLoad()));
    }
    startRendering() { log.start++; log.running = true; }
    stopRendering() { log.stop++; log.running = false; }
    resizeDrawingSurfaceToCanvas() {}
    drawFrame() {}
    cleanup() { log.cleanup++; log.running = false; }
  }
  return { log, loadRuntime: async () => ({ Rive }) };
}

beforeEach(() => { _ls.clear(); doc.hidden = false; });

describe('panda-rive: флаг и поставка', () => {
  test('дефолт OFF, есть в Лаборатории и в вариантах рендера', () => {
    assert.equal(flag('panda-rive'), false);
    assert.ok(LAB_FLAGS.includes('panda-rive'));
    assert.ok(VARIANT_DEFAULTS['panda-renderer'].options.includes('rive'));
  });

  test('RUNTIME_VERSION = версия пакета = имена файлов, старых версий рядом нет', () => {
    assert.equal(JSON.parse(read('package.json')).devDependencies['@rive-app/canvas'], RUNTIME_VERSION);
    const files = fs.readdirSync(path.join(ROOT, 'assets/panda-rive')).sort();
    assert.deepEqual(files, [
      'panda-coach.riv', `rive-${RUNTIME_VERSION}.js`, `rive-${RUNTIME_VERSION}.wasm`, `rive_fallback-${RUNTIME_VERSION}.wasm`,
    ].sort());
  });

  test('рантайм, wasm и .riv не попадают в прекеш', () => {
    assert.equal(/assets\/panda-rive\//.test(read('sw.js')), false);
  });
});

describe('panda-rive: выбор рендера и откат', () => {
  test('матрица resolvePandaRenderer', () => {
    assert.equal(resolvePandaRenderer({ renderer: 'auto', pandaRive: true, pandaRig: true }), 'rive');
    assert.equal(resolvePandaRenderer({ renderer: 'auto', pandaRive: false, pandaRig: true }), 'rig-25d');
    assert.equal(resolvePandaRenderer({ renderer: 'svg', pandaRive: true }), 'svg');
    assert.equal(resolvePandaRenderer({ renderer: 'rive', pandaRive: false }), 'rive');
  });

  test('Rive упал -> риг', async () => {
    const res = await mountFabMascot(/** @type {any} */ (new El()), /** @type {any} */ (new El()), /** @type {any} */ (new El()), {
      mode: 'rive',
      loadRive: async () => { throw new Error('no rive'); },
      loadRig: async () => ({ loadRigAssets: async () => ({}), attachPandaRig: () => ({ destroy() {}, pause() {}, resume() {} }) }),
    });
    assert.equal(res.mode, 'rig-25d');
    assert.equal(res.fallback, true);
  });

  test('Rive и риг упали -> SVG', async () => {
    const res = await mountFabMascot(/** @type {any} */ (new El()), /** @type {any} */ (new El()), /** @type {any} */ (new El()), {
      mode: 'rive',
      loadRive: async () => { throw new Error('no rive'); },
      loadRig: async () => { throw new Error('no rig'); },
    });
    assert.equal(res.mode, 'svg');
    assert.equal(res.fallback, true);
  });
});

describe('panda-rive: контроллер', () => {
  test('пауза, скрытая вкладка и возврат останавливают и запускают цикл', async () => {
    const { log, loadRuntime } = fakeRive();
    const ctrl = await attachPandaRive(/** @type {any} */ (new El()), { loadRuntime });
    assert.equal(log.running, true);
    assert.equal(log.inputs.showDock.value, false);
    assert.equal(log.opts.enableRiveAssetCDN, false);
    ctrl.pause();
    assert.equal(log.running, false);
    ctrl.resume();
    assert.equal(log.running, true);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(log.running, false);
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(log.running, true);
    ctrl.destroy();
  });

  test('reduced-motion: цикл не запускается', async () => {
    const { log, loadRuntime } = fakeRive();
    const ctrl = await attachPandaRive(/** @type {any} */ (new El()), { loadRuntime, reducedMotion: true });
    assert.equal(log.start, 0);
    ctrl.destroy();
  });

  /** Прокрутка кадров подменными часами: физика идёт шагами по 50 мс, не по реальному времени. */
  function player(log) {
    const real = performance.now;
    let now = 1000;
    performance.now = () => now;
    return {
      run(ms, each = () => {}) { for (let t = 0; t < ms; t += 50) { now += 50; log.opts.onAdvance(); each(); } },
      restore() { performance.now = real; },
    };
  }
  const MOOD_INPUTS = ['chew', 'cheer', 'watch', 'squint_watch', 'judge'];
  const lit = (log) => MOOD_INPUTS.filter((n) => log.inputs[n]?.value === true);

  test('покой: ни один вход настроения не включён, chew явно false', async () => {
    const { log, loadRuntime } = fakeRive();
    const ctrl = await attachPandaRive(/** @type {any} */ (new El()), { loadRuntime });
    const play = player(log);
    try {
      const seen = new Set();
      play.run(12000, () => lit(log).forEach((n) => seen.add(n)));
      assert.equal(ctrl.getState().activeMood, 'chew');
      assert.deepEqual([...seen], []);
      assert.equal(log.inputs.chew.value, false);
    } finally { play.restore(); ctrl.destroy(); }
  });

  test('взгляд: lookX = половина gaze физики', async () => {
    const { log, loadRuntime } = fakeRive();
    const ctrl = await attachPandaRive(/** @type {any} */ (new El()), { loadRuntime });
    const play = player(log);
    try {
      let peak = 0;
      play.run(12000, () => {
        const { gaze } = ctrl.getState();
        peak = Math.max(peak, Math.abs(gaze));
        assert.equal(log.inputs.lookX.value, gaze * 0.5);
      });
      assert.ok(peak > 0.9, `взгляд не ушёл в сторону: ${peak}`);
    } finally { play.restore(); ctrl.destroy(); }
  });

  test('настроения включают свой вход и после удержания возвращаются в покой', async () => {
    const { log, loadRuntime } = fakeRive();
    const ctrl = await attachPandaRive(/** @type {any} */ (new El()), { loadRuntime });
    const play = player(log);
    try {
      for (const [mood, input] of [['cheer', 'cheer'], ['watch', 'watch'], ['squint', 'squint_watch'], ['judge', 'judge']]) {
        ctrl.set(mood, { hold: 600 });
        play.run(300);
        assert.deepEqual(lit(log), [input], mood);
        play.run(600);
        assert.deepEqual(lit(log), [], `${mood}: после удержания`);
      }
    } finally { play.restore(); ctrl.destroy(); }
  });

  test('destroy: cleanup один раз, узлы сняты, после него события молчат', async () => {
    const host = new El();
    const { log, loadRuntime } = fakeRive();
    const ctrl = await attachPandaRive(/** @type {any} */ (host), { loadRuntime });
    ctrl.destroy();
    ctrl.destroy();
    const { start } = log;
    doc.dispatchEvent(new Event('visibilitychange'));
    ctrl.resume();
    assert.equal(log.cleanup, 1);
    assert.equal(log.start, start);
    assert.equal(host.children.length, 0);
  });

  test('ошибка файла и таймаут: reject и чистый хост', async () => {
    const host = new El();
    await assert.rejects(attachPandaRive(/** @type {any} */ (host), { loadRuntime: fakeRive({ fail: true }).loadRuntime }), /Rive load error/);
    await assert.rejects(attachPandaRive(/** @type {any} */ (host), { loadRuntime: () => new Promise(() => {}), timeoutMs: 5 }), /timeout/);
    assert.equal(host.children.length, 0);
  });
});

describe('panda-rive: пустой главный экран', () => {
  function emptyHome() {
    const wrap = new El(), stage = new El(), video = new El('video'), sound = new El('button');
    stage.className = 'empty-dash-mascot';
    sound.className = 'mascot-sound-btn';
    stage.append(video);
    wrap.append(stage, sound);
    return { wrap: /** @type {any} */ (wrap), stage, video, sound };
  }

  test('успех: видео снято, уход с экрана ставит паузу, возврат будит', async () => {
    const { wrap, stage, video } = emptyHome();
    const calls = [];
    const ok = await mountHomePanda(wrap, async () => ({ pause: () => calls.push('pause'), resume: () => calls.push('resume'), destroy() {} }));
    assert.equal(ok, true);
    assert.equal(stage.children.includes(video), false);
    for (const id of ['s-stats', 's-home']) win.dispatchEvent(new CustomEvent('ap-nav-change', { detail: { id } }));
    assert.deepEqual(calls, ['resume', 'pause', 'resume']);
  });

  test('сбой: видео и кнопка звука возвращаются', async () => {
    const { wrap, stage, video, sound } = emptyHome();
    assert.equal(await mountHomePanda(wrap, async () => { throw new Error('x'); }), false);
    assert.equal(stage.children.includes(video), true);
    assert.equal(video.style.display, '');
    assert.equal(sound.style.display, '');
  });

  test('экран ушёл за время загрузки: контроллер разобран', async () => {
    const { wrap } = emptyHome();
    let destroyed = 0;
    await mountHomePanda(wrap, async () => { wrap.isConnected = false; return { pause() {}, resume() {}, destroy: () => destroyed++ }; });
    assert.equal(destroyed, 1);
  });
});
