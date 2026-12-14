// @ts-check
/**
 * PANDA-RIG-FAB — tests for the 2.5D bear rig behind flag 'panda-rig-fab'.
 * Covers:
 *  1) Flag default false, LAB_FLAGS registration, 3-lang locale.lab.js parity,
 *     Profile.toggleLabFlag immediate _rebuildFab wiring.
 *  2) 8 WebP 1x1 assets present & excluded from SW precache (0 B budget hit).
 *  3) Pure idle-gaze FSM (>2.5s quiet -> left/center/right saccades, 2.2-4.5s pauses),
 *     judge -> squint left, cheer -> straight + double sniff, reduceMotion static.
 *  4) WebGL context loss fallback to Canvas 2D, loseContext() teardown, listener cleanup.
 *  5) MascotHost routing, .fab-sound-btn hidden, Error Boundary, destroyFabMascot.
 *  6) boot-graph zero static imports of panda-rig*.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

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

function countingTarget() {
  const live = new Map();
  const key = (t, o) => `${t}|${typeof o === 'object' ? !!o?.capture : !!o}`;
  return {
    addEventListener(t, h, o) {
      const k = key(t, o);
      if (!live.has(k)) live.set(k, new Set());
      live.get(k).add(h);
    },
    removeEventListener(t, h, o) {
      live.get(key(t, o))?.delete(h);
    },
    get size() {
      let n = 0;
      for (const s of live.values()) n += s.size;
      return n;
    },
    dispatch(type, detailOrEvent = {}) {
      const ev = { type, preventDefault() {}, ...detailOrEvent };
      for (const [k, set] of live) {
        if (k.split('|')[0] === type) for (const h of set) h(ev);
      }
    },
  };
}

function makeFakeCanvasCtx() {
  return {
    save() {},
    restore() {},
    clearRect() {},
    scale() {},
    translate() {},
    rotate() {},
    drawImage() {},
    globalAlpha: 1,
  };
}

function makeFakeWebGL() {
  let lost = false;
  let loseCalled = 0;
  return {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    FLOAT: 7,
    TEXTURE_2D: 8,
    TEXTURE_WRAP_S: 9,
    TEXTURE_WRAP_T: 10,
    CLAMP_TO_EDGE: 11,
    TEXTURE_MIN_FILTER: 12,
    TEXTURE_MAG_FILTER: 13,
    LINEAR: 14,
    UNPACK_FLIP_Y_WEBGL: 15,
    TEXTURE0: 16,
    RGBA: 17,
    UNSIGNED_BYTE: 18,
    TRIANGLES: 19,
    get loseCalled() {
      return loseCalled;
    },
    isContextLost: () => lost,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    deleteProgram() {},
    createBuffer: () => ({}),
    bindBuffer() {},
    bufferData() {},
    deleteBuffer() {},
    getAttribLocation: () => 0,
    useProgram() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    createTexture: () => ({}),
    bindTexture() {},
    texParameteri() {},
    pixelStorei() {},
    getUniformLocation: () => ({}),
    uniform1i() {},
    uniform1f() {},
    uniform2fv() {},
    activeTexture() {},
    texImage2D() {},
    viewport() {},
    drawArrays() {},
    deleteTexture() {},
    getExtension(name) {
      if (name === 'WEBGL_lose_context') {
        return {
          loseContext() {
            lost = true;
            loseCalled++;
          },
        };
      }
      return null;
    },
  };
}

function makeElement(tag, glRef = null) {
  const target = countingTarget();
  const attrs = new Map();
  const classes = new Set();
  let children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    get className() {
      return [...classes].join(' ');
    },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    hidden: false,
    isConnected: true,
    width: 100,
    height: 100,
    dataset: {},
    style: {},
    attributes: attrs,
    addEventListener: target.addEventListener,
    removeEventListener: target.removeEventListener,
    dispatch: target.dispatch,
    _listenerSize: () => target.size,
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
    remove() {},
    getAnimations: () => [],
    getBoundingClientRect: () => ({ width: 64, height: 64 }),
    getContext(kind) {
      if (kind === '2d') return makeFakeCanvasCtx();
      if (kind === 'webgl') return glRef?.current || null;
      return null;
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
        if (sel.startsWith(':scope > .') && children.some((c) => c.classList?.contains(sel.slice(10)))) {
          return children.find((c) => c.classList?.contains(sel.slice(10))) || null;
        }
        if (Array.isArray(cur.children)) stack.push(...cur.children);
      }
      return null;
    },
  };
  return el;
}

const fakeWin = countingTarget();
const fakeDoc = countingTarget();
let nextGl = null;

globalThis.window = /** @type {any} */ ({
  addEventListener: fakeWin.addEventListener,
  removeEventListener: fakeWin.removeEventListener,
  dispatchEvent: (ev) => fakeWin.dispatch(ev.type, ev),
  devicePixelRatio: 2,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
});

globalThis.document = /** @type {any} */ ({
  hidden: false,
  addEventListener: fakeDoc.addEventListener,
  removeEventListener: fakeDoc.removeEventListener,
  createElement: (tag) => makeElement(tag, { current: tag === 'canvas' ? nextGl : null }),
  createElementNS: (_ns, tag) => makeElement(tag),
});

globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};

const { flag, setLabFlag, LAB_FLAGS, resetAllFlags } = await import('../js/flags.js');
const { LAB_DICT } = await import('../js/locale.lab.js');
const { collectAssets } = await import('../scripts/build-sw.mjs');
const {
  IDLE_GAZE_DELAY_SEC,
  IDLE_PAUSE_MIN_SEC,
  IDLE_PAUSE_MAX_SEC,
  createRigPhysics,
  stepRigPhysics,
  applyRigMood,
  setRigHoverLook,
  clearRigHoverLook,
  triggerSniffState,
  computeEyeLayout,
} = await import('../js/shared/panda-rig-physics.js');
const { attachPandaRig, PandaLifeWarp, getActiveWebglContexts } = await import('../js/shared/panda-rig.js');
const {
  resolvePandaRenderer,
  mountFabMascot,
  destroyFabMascot,
  pauseFabMascot,
  resumeFabMascot,
  syncFabEngineVisual,
} = await import('../js/shared/mascot-host.js');

describe('panda-rig-fab: flag, locale parity & SW assets', () => {
  test('flag defaults true, kill-switch OFF works, in LAB_FLAGS, and 3-lang locale.lab parity holds', () => {
    _ls.clear();
    assert.equal(flag('panda-rig-fab'), true);
    assert.ok(LAB_FLAGS.includes('panda-rig-fab'));
    setLabFlag('panda-rig-fab', false);
    assert.equal(flag('panda-rig-fab'), false);
    resetAllFlags();
    assert.equal(flag('panda-rig-fab'), true);

    for (const lang of /** @type {const} */ (['en', 'ru', 'el'])) {
      for (const k of ['lab.panda-rig-fab', 'lab.panda-rig-fab_sub']) {
        const val = LAB_DICT[lang][k];
        assert.ok(typeof val === 'string' && val.trim().length > 0, `missing ${lang}.${k}`);
        assert.equal(/\p{Extended_Pictographic}/u.test(val), false, `emoji forbidden in ${lang}.${k}`);
      }
    }

    const profileSrc = read('js/profile.js');
    const fn = profileSrc.slice(profileSrc.indexOf('async function toggleLabFlag('), profileSrc.indexOf('async function setLabVariant('));
    assert.match(fn, /'panda-rig-fab'/);
    assert.match(fn, /await _rebuildFab\(\)/);
  });

  test('8 WebP 1x1 assets exist and are excluded from SW precache', () => {
    const expected = [
      'iris-native.webp',
      'cornea-gloss.webp',
      'sclera-1x1.webp',
      'ao-1x1.webp',
      'face-1x1-cutout.webp',
      'lid-l-1x1.webp',
      'lid-r-1x1.webp',
      'fur-harm-1x1.webp',
    ];
    let totalBytes = 0;
    for (const f of expected) {
      const full = path.join(ROOT, 'assets', 'panda-rig', f);
      assert.ok(fs.existsSync(full), `missing ${full}`);
      totalBytes += fs.statSync(full).size;
    }
    assert.ok(totalBytes > 1024 && totalBytes <= 150 * 1024, `unexpected total size ${totalBytes} B`);

    const precache = collectAssets(ROOT);
    const rigEntries = precache.filter((p) => p.includes('/assets/panda-rig/'));
    assert.deepEqual(rigEntries, [], 'assets/panda-rig/* must stay out of SW precache');
  });
});

describe('panda-rig-physics: idle-gaze FSM, moods, calibration & reduceMotion', () => {
  test('computeEyeLayout keeps left/right gaze within 1x1 socket bounds', () => {
    for (const gaze of [-1, 0, 1]) {
      const layout = computeEyeLayout(gaze, 0);
      assert.ok(layout.left.ix >= 353 && layout.left.ix <= 435, `left ix out of socket at gaze=${gaze}: ${layout.left.ix}`);
      assert.ok(layout.right.ix >= 576 && layout.right.ix <= 658, `right ix out of socket at gaze=${gaze}: ${layout.right.ix}`);
    }
  });

  test('idle-gaze FSM waits >2.5s without ap-panda-mood, then cycles left <-> center <-> right with 2.2-4.5s pauses', () => {
    const p = createRigPhysics(0, 0);
    // Step 2.4s (50ms steps) -> still centered
    for (let i = 0; i < 48; i++) stepRigPhysics(p, 0.05, () => 0.5);
    assert.equal(p.idleStepCount, 0);
    assert.equal(p.targetGaze, 0);

    // Cross >2.5s threshold -> triggers first left saccade (-1), pause = 2.2s when rng=0
    for (let i = 0; i < 4; i++) stepRigPhysics(p, 0.05, () => 0);
    assert.equal(p.idleStepCount, 1);
    assert.equal(p.targetGaze, -1);
    assert.ok(Math.abs(p.idlePauseSec - IDLE_PAUSE_MIN_SEC) < 0.15);

    // Step 2.25s with rng=1 -> returns to center (0) and sets 4.5s pause
    for (let i = 0; i < 45; i++) stepRigPhysics(p, 0.05, () => 1);
    assert.equal(p.idleStepCount, 2);
    assert.equal(p.targetGaze, 0);
    assert.ok(Math.abs(p.idlePauseSec - IDLE_PAUSE_MAX_SEC) < 0.15);

    // Step 4.6s -> transitions to right (+1)
    for (let i = 0; i < 92; i++) stepRigPhysics(p, 0.05, () => 0.5);
    assert.equal(p.idleStepCount, 3);
    assert.equal(p.targetGaze, 1);
  });

  test('mood reactions: judge -> squint left (silent), cheer -> straight gaze + double sniff', () => {
    const p = createRigPhysics(0, 0);
    const judgeRes = applyRigMood(p, 'judge', { say: 'Бамбук остыл' });
    assert.equal(judgeRes.accepted, true);
    assert.equal(judgeRes.talkMs, 0);
    assert.equal(p.targetGaze, -1);
    assert.equal(p.targetSquint, 1);
    assert.equal(p.moodQuietSec, 0);

    const cheerRes = applyRigMood(p, 'cheer', { hold: 4000, say: 'Новый рекорд!' });
    assert.equal(cheerRes.accepted, true);
    assert.ok(cheerRes.talkMs >= 700);
    assert.equal(p.targetGaze, 0);
    assert.equal(p.targetSquint, 0);
    assert.equal(p.sniffDouble, true);
    assert.ok(p.sniffPhase > 0);

    // During 4s hold + 2.5s quiet, idle saccades stay paused
    for (let i = 0; i < Math.round((4.0 + IDLE_GAZE_DELAY_SEC - 0.1) / 0.05); i++) {
      stepRigPhysics(p, 0.05, () => 0.5);
    }
    assert.equal(p.targetGaze, 0);

    // After hold + >2.5s quiet, idle saccades resume
    for (let i = 0; i < 10; i++) stepRigPhysics(p, 0.05, () => 0.5);
    assert.notEqual(p.targetGaze, 0);
  });

  test('reduceMotion keeps rig static and disables idle saccades', () => {
    const p = createRigPhysics(0, 0);
    p.reduceMotion = true;
    applyRigMood(p, 'judge');
    assert.equal(p.gaze, -1);
    assert.equal(p.squint, 1);

    for (let i = 0; i < 120; i++) {
      const keep = stepRigPhysics(p, 0.05, () => 0.5);
      assert.equal(keep, false);
    }
    assert.equal(p.breath, 0);
    assert.equal(p.blink, 0);
    assert.equal(p.sniff, 0);
    assert.equal(p.idleStepCount, 0);
  });

  test('hoverLock prevents stepIdleGaze from stealing gaze and subtle sniff 0.24 is preserved', () => {
    const p = createRigPhysics(0, 0);
    setRigHoverLook(p, 1, 0.24);
    assert.equal(p.hoverLock, true);
    assert.equal(p.targetGaze, 1);
    assert.equal(p.targetSquint, 0.24);

    // Step 10 seconds -> idle saccades must NOT steal gaze while hovered
    for (let i = 0; i < 200; i++) stepRigPhysics(p, 0.05, () => 0.5);
    assert.equal(p.targetGaze, 1);
    assert.equal(p.idleStepCount, 0);

    // Subtle micro-sniff calibration (0.22-0.28)
    triggerSniffState(p, false, 0.24);
    assert.equal(p.sniffIntensity, 0.24);

    // Releasing hoverLock returns eyes to center and resumes idle saccades after delay
    clearRigHoverLook(p);
    assert.equal(p.hoverLock, false);
    assert.equal(p.targetGaze, 0);
    for (let i = 0; i < 60; i++) stepRigPhysics(p, 0.05, () => 0);
    assert.ok(p.idleStepCount >= 1);
  });
});

describe('panda-rig: WebGL fallback, loseContext teardown & zero leaks', () => {
  test('webglcontextlost falls back to Canvas 2D and destroy() calls loseContext() + cleans listeners', () => {
    const fakeGl = makeFakeWebGL();
    nextGl = fakeGl;
    const warp = new PandaLifeWarp();
    assert.equal(warp.ready, true);
    const src = makeElement('canvas');
    assert.equal(warp.warp(/** @type {any} */ (src), { sniff: 0.5, whiskerL: 0, whiskerR: 0, breath: 0, squintTension: 0 }), warp.canvas);

    // Simulate context lost -> falls back to unmodified Canvas 2D source
    warp.canvas.dispatch('webglcontextlost');
    assert.equal(warp.ready, false);
    assert.equal(warp.warp(/** @type {any} */ (src), { sniff: 0.5, whiskerL: 0, whiskerR: 0, breath: 0, squintTension: 0 }), src);
    warp.destroy();
    assert.equal(fakeGl.loseCalled, 1);

    // Full attachPandaRig lifecycle: listeners + loseContext on destroy
    const gl2 = makeFakeWebGL();
    nextGl = gl2;
    const fakeImg = /** @type {any} */ ({ width: 100, height: 100 });
    const assets = { iris: fakeImg, cornea: fakeImg, sclera: fakeImg, ao: fakeImg, cutout: fakeImg, lidL: fakeImg, lidR: fakeImg, furHarm: fakeImg };
    const host = makeElement('div');
    const stage = makeElement('div');
    host.appendChild(stage);

    const winBefore = fakeWin.size;
    const docBefore = fakeDoc.size;
    const ctrl = attachPandaRig(/** @type {any} */ (host), assets, {
      stageContainer: /** @type {any} */ (stage),
      reducedMotion: false,
    });
    assert.ok(stage.querySelector('.panda-rig-canvas'));
    assert.ok(fakeWin.size > winBefore);
    assert.ok(fakeDoc.size > docBefore);

    // Global ap-panda-mood bus drives judge & cheer reactions on mounted rig
    fakeWin.dispatch('ap-panda-mood', { detail: { mood: 'judge' } });
    assert.equal(ctrl.getState().targetGaze, -1);
    assert.equal(ctrl.getState().targetSquint, 1);

    fakeWin.dispatch('ap-panda-mood', { detail: { mood: 'cheer', hold: 4000, say: 'Хорош' } });
    assert.equal(ctrl.getState().targetGaze, 0);
    assert.equal(ctrl.getState().targetSquint, 0);
    assert.equal(ctrl.getState().sniffDouble, true);

    ctrl.destroy();
    ctrl.destroy(); // idempotent
    assert.equal(gl2.loseCalled, 1);
    assert.equal(getActiveWebglContexts(), 0);
    assert.equal(fakeWin.size, winBefore);
    assert.equal(fakeDoc.size, docBefore);
    nextGl = null;
  });

  test('pause/resume keeps <= 1 active WebGL context across 20 FAB <-> Core cycles', () => {
    const fakeImg = /** @type {any} */ ({ width: 100, height: 100 });
    const assets = { iris: fakeImg, cornea: fakeImg, sclera: fakeImg, ao: fakeImg, cutout: fakeImg, lidL: fakeImg, lidR: fakeImg, furHarm: fakeImg };
    const fabHost = makeElement('div');
    const fabStage = makeElement('div');
    fabHost.appendChild(fabStage);

    nextGl = makeFakeWebGL();
    const fabCtrl = attachPandaRig(/** @type {any} */ (fabHost), assets, {
      stageContainer: /** @type {any} */ (fabStage),
      reducedMotion: false,
    });
    assert.equal(getActiveWebglContexts(), 1);

    for (let i = 0; i < 20; i++) {
      // Open Core: pause FAB first -> 0 ctx, then mount Core -> 1 ctx
      fabCtrl.pause();
      assert.equal(getActiveWebglContexts(), 0, `cycle ${i}: FAB pause must release WebGL`);

      const coreHost = makeElement('div');
      const coreStage = makeElement('div');
      coreHost.appendChild(coreStage);
      nextGl = makeFakeWebGL();
      const coreCtrl = attachPandaRig(/** @type {any} */ (coreHost), assets, {
        stageContainer: /** @type {any} */ (coreStage),
        reducedMotion: false,
        listenGlobalBus: false,
      });
      assert.equal(getActiveWebglContexts(), 1, `cycle ${i}: Core mounted must have <= 1 ctx`);

      // Close Core: destroy Core -> 0 ctx, then resume FAB -> 1 ctx
      coreCtrl.destroy();
      assert.equal(getActiveWebglContexts(), 0, `cycle ${i}: Core destroy must release WebGL`);
      nextGl = makeFakeWebGL();
      fabCtrl.resume();
      assert.equal(getActiveWebglContexts(), 1, `cycle ${i}: FAB resume must hold 1 ctx`);
    }

    fabCtrl.destroy();
    assert.equal(getActiveWebglContexts(), 0);
    nextGl = null;
  });

  test('panda-rig.js and panda-rig-physics.js have 0 innerHTML and 0 raw window/document listeners', () => {
    for (const rel of ['js/shared/panda-rig.js', 'js/shared/panda-rig-physics.js']) {
      const code = read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      assert.equal(/\binnerHTML\b/.test(code), false, `${rel} must not use innerHTML`);
      assert.equal(/\b(?:window|document)\.addEventListener\b/.test(code), false, `${rel} must use listenerGroup`);
      assert.equal(/\boffsetWidth\b/.test(code), false, `${rel} must not read offsetWidth`);
    }
  });
});

describe('MascotHost rig-25d integration, Error Boundary & boot-graph', () => {
  test('resolvePandaRenderer defaults to rig-25d and rolls back cleanly when panda-rig-fab OFF', () => {
    _ls.clear();
    assert.equal(resolvePandaRenderer({ renderer: 'auto', pandaRig: false, fabVideo: true, pandaMoods: true }), 'video-moods');
    assert.equal(resolvePandaRenderer({ renderer: 'auto', pandaRig: true, fabVideo: true, pandaMoods: true }), 'rig-25d');
    assert.equal(resolvePandaRenderer({ renderer: 'svg', pandaRig: true }), 'svg');

    assert.equal(resolvePandaRenderer(), 'rig-25d');
    setLabFlag('panda-rig-fab', false);
    assert.equal(resolvePandaRenderer(), 'video-moods');
    resetAllFlags();
    assert.equal(resolvePandaRenderer(), 'rig-25d');
  });

  test('mountFabMascot exposes ctrl and pauseFabMascot/resumeFabMascot delegate cleanly', async () => {
    const container = makeElement('div');
    const fab = makeElement('button');
    const content = makeElement('div');
    let paused = 0;
    let resumed = 0;
    const res = await mountFabMascot(/** @type {any} */ (container), /** @type {any} */ (fab), /** @type {any} */ (content), {
      mode: 'rig-25d',
      loadRigAssets: async () => ({}),
      loadRig: async () => ({
        loadRigAssets: async () => ({}),
        attachPandaRig: () => ({
          pause: () => paused++,
          resume: () => resumed++,
          destroy: () => {},
        }),
      }),
    });
    assert.ok(res.ctrl);
    pauseFabMascot(/** @type {any} */ (container));
    resumeFabMascot(/** @type {any} */ (container));
    assert.equal(paused, 1);
    assert.equal(resumed, 1);
    destroyFabMascot(/** @type {any} */ (container));
    assert.equal(/** @type {any} */ (container)._mascotCtrl, null);
  });

  test('mountFabMascot mounts rig-25d, hides .fab-sound-btn, tears down cleanly & rolls back on error', async () => {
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

    let destroyed = 0;
    const ok = await mountFabMascot(/** @type {any} */ (container), /** @type {any} */ (fab), /** @type {any} */ (content), {
      mode: 'rig-25d',
      engine: 'anthropic',
      loadRigAssets: async () => ({}),
      loadRig: async () => ({
        loadRigAssets: async () => ({}),
        attachPandaRig: (_host, _assets, opts) => {
          const cv = makeElement('canvas');
          cv.classList.add('panda-rig-canvas');
          opts.stageContainer.appendChild(cv);
          return {
            destroy: () => {
              destroyed++;
            },
          };
        },
      }),
    });
    assert.equal(ok.mode, 'rig-25d');
    assert.equal(ok.fallback, false);
    assert.equal(fab.classList.contains('video-mode'), true);
    assert.equal(sndBtn.hidden, true);
    assert.equal(syncFabEngineVisual(/** @type {any} */ (fab), 'gemini'), 'video-preserved');

    // Error Boundary rollback destroys previous controller and reverts to SVG
    const fb = await mountFabMascot(/** @type {any} */ (container), /** @type {any} */ (fab), /** @type {any} */ (content), {
      mode: 'rig-25d',
      engine: 'gemini',
      loadRig: async () => ({
        loadRigAssets: async () => {
          throw new Error('rig webp 404');
        },
        attachPandaRig: () => ({}),
      }),
    });
    assert.equal(destroyed, 1);
    assert.equal(fb.mode, 'svg');
    assert.equal(fb.fallback, true);
    assert.equal(fab.classList.contains('video-mode'), false);
    assert.equal(sndBtn.hidden, true);
    assert.equal(content.children[0].tagName, 'SVG');

    // Explicit destroyFabMascot idempotence
    let explicitDestroyed = 0;
    await mountFabMascot(/** @type {any} */ (container), /** @type {any} */ (fab), /** @type {any} */ (content), {
      mode: 'rig-25d',
      engine: 'anthropic',
      loadRigAssets: async () => ({}),
      loadRig: async () => ({
        loadRigAssets: async () => ({}),
        attachPandaRig: () => ({
          destroy: () => {
            explicitDestroyed++;
          },
        }),
      }),
    });
    destroyFabMascot(/** @type {any} */ (container));
    destroyFabMascot(/** @type {any} */ (container));
    assert.equal(explicitDestroyed, 1);
  });

  test('boot-graph has zero static imports of panda-rig*', () => {
    for (const rel of ['js/app.js', 'js/dashboard.js', 'js/claude.view.js', 'js/shared/mascot-host.js']) {
      const code = read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      for (const line of code.split(/\r?\n/)) {
        if (!/^\s*import\b/.test(line)) continue;
        const m = /['"]([^'"]+)['"]/.exec(line);
        if (m) assert.equal(m[1].includes('panda-rig'), false, `${rel} statically imports ${m[1]}`);
      }
    }
  });
});
