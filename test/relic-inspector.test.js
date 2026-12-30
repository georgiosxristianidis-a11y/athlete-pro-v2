// @ts-check
/**
 * Passport C+ PR 3: PR Relic Inspector, Web Audio procedural foley,
 * ArrayBuffer cache, automatic 2.5D fallback, and SW precache exclusion.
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
g.document = new EventTarget();
g.window = new EventTarget();

const { buildRelicCardData, METAL_TIERS } = await import('../js/profile.view/passport-c.calc.js');
const { setHapticPref } = await import('../js/shared/utils.js');
const {
  canPlayRelicAudio,
  disposeRelicAudio,
  isRelicAudioMuted,
  playRelicFlip,
  playRelicStamp,
  setRelicAudioMuted,
} = await import('../js/shared/relic-audio.js');
const {
  applyRelicViewModel,
  buildFallbackRelicMarkup,
  clearRelicBufferCache,
  computeRelicFramePlan,
  fetchRelicRivBuffer,
  RELIC_RIV_URL,
  shouldUseRelicFallback,
} = await import('../js/profile.view/relic-inspector.js');

const NOW = Date.UTC(2026, 11, 20, 12, 0);
const DAY = 86_400_000;
const SAMPLE_WORKOUTS = [
  {
    id: 'r-1',
    timestamp: NOW - 14 * DAY,
    tonnage: 14200,
    duration: 3900_000,
    prs: [{ exercise: 'Bench Press', weight: 115, reps: 3 }],
    exercises: [{ name: 'Bench Press', sets: [{ weight: 115, reps: 3, done: true }] }],
  },
  {
    id: 'r-2',
    timestamp: NOW - 9 * DAY,
    tonnage: 15800,
    duration: 4100_000,
    prs: [],
    exercises: [{ name: 'Bench Press', sets: [{ weight: 117.5, reps: 3, done: true }] }],
  },
  {
    id: 'r-3',
    timestamp: NOW - 2 * DAY,
    tonnage: 17100,
    duration: 4300_000,
    prs: [{ exercise: 'Bench Press', weight: 120, reps: 3 }],
    exercises: [{ name: 'Bench Press', sets: [{ weight: 120, reps: 3, done: true }] }],
  },
];

function createMockAudioContext() {
  const ops = { osc: 0, filters: 0, buffers: 0, resumed: 0, started: 0, stopped: 0 };
  const param = () => ({
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  const ctx = {
    currentTime: 0,
    sampleRate: 44100,
    state: 'suspended',
    destination: {},
    resume() {
      ops.resumed++;
      this.state = 'running';
      return Promise.resolve();
    },
    createOscillator() {
      ops.osc++;
      return {
        type: 'sine',
        frequency: param(),
        connect() {},
        start() { ops.started++; },
        stop() { ops.stopped++; },
      };
    },
    createGain() {
      return { gain: param(), connect() {} };
    },
    createBiquadFilter() {
      ops.filters++;
      return { type: 'bandpass', frequency: param(), Q: param(), connect() {} };
    },
    createBuffer(ch, len) {
      ops.buffers++;
      return { getChannelData: () => new Float32Array(len) };
    },
    createBufferSource() {
      return { buffer: null, connect() {}, start() { ops.started++; } };
    },
  };
  return { ctx: /** @type {any} */ (ctx), ops };
}

beforeEach(() => {
  _ls.clear();
  setHapticPref('on');
  clearRelicBufferCache();
  disposeRelicAudio();
});

describe('PR 3 buildRelicCardData & fallback markup', () => {
  test('maps streak ladder -> artifactType 1 (Bamboo) and bench/prs -> artifactType 2 (Plate) in ru/en/el', () => {
    const ctx = { workouts: SAMPLE_WORKOUTS, oneRMs: { bench: 130 }, profile: { sex: /** @type {'m'} */ ('m') }, metrics: { weight: 82 }, age: 32, now: NOW };

    const bamboo = buildRelicCardData('weekStreak', ctx, 'ru');
    assert.equal(bamboo.artifactType, 1);
    assert.equal(bamboo.artifactKind, 'bamboo');
    assert.ok(METAL_TIERS.includes(bamboo.metal));
    assert.ok(bamboo.metalIndex >= 1 && bamboo.metalIndex <= 5);
    assert.match(bamboo.protocolEyebrow, /РИТМ/);

    const plateEn = buildRelicCardData('bench', ctx, 'en');
    assert.equal(plateEn.artifactType, 2);
    assert.equal(plateEn.artifactKind, 'plate');
    assert.equal(plateEn.title, 'Bench 1RM');
    assert.equal(plateEn.protocolEyebrow, 'SET PROTOCOL');
    assert.equal(plateEn.plateWeightLabel, '25 KG');

    const plateEl = buildRelicCardData('prs', ctx, 'el');
    assert.equal(plateEl.artifactType, 2);
    assert.equal(plateEl.heroUnit, 'PR');
    assert.ok(plateEl.stampCta.length > 0);
  });

  test('buildFallbackRelicMarkup escapes HTML and includes front, back, curve, and Hanko seal', () => {
    const ctx = {
      workouts: [
        {
          id: 'xss',
          timestamp: NOW - DAY,
          tonnage: 12000,
          duration: 3600_000,
          prs: [{ exercise: '<img src=x onerror=alert(1)>', weight: 100, reps: 5 }],
          exercises: [{ name: '<img src=x onerror=alert(1)>', sets: [{ weight: 100, reps: 5, done: true }] }],
        },
      ],
      oneRMs: { bench: 110 },
      profile: { sex: /** @type {'m'} */ ('m') },
      metrics: { weight: 80 },
      age: 30,
      now: NOW,
    };
    const data = buildRelicCardData('bench', ctx, 'en');
    const html = buildFallbackRelicMarkup(data);
    assert.doesNotMatch(html, /<img\s+src=x/);
    assert.match(html, /&lt;img/);
    assert.match(html, /data-relic-fallback/);
    assert.match(html, /data-fb-seal/);
    assert.match(html, /pc-fb-curve/);
  });

  test('applyRelicViewModel pushes showSandboxControls=false, theme, and all strings to VM', () => {
    /** @type {Record<string, any>} */
    const props = {};
    const slot = (k) => (props[k] ??= { value: undefined });
    const vm = { boolean: slot, number: slot, string: slot };
    const data = buildRelicCardData('bench', { workouts: SAMPLE_WORKOUTS, oneRMs: { bench: 130 }, metrics: { weight: 82 }, now: NOW }, 'en');

    applyRelicViewModel(vm, data, true);
    assert.equal(props.showSandboxControls.value, false);
    assert.equal(props.isLightTheme.value, true);
    assert.equal(props.artifactType.value, 2);
    assert.equal(props.title.value, 'Bench 1RM');
    assert.equal(props.protocolEyebrow.value, 'SET PROTOCOL');
    assert.equal(props.plateWeightLabel.value, '25 KG');
  });
});

describe('PR 3 relic-audio.js procedural Web Audio & Haptic Gate', () => {
  test('plays flip and stamp via Web Audio when unlocked and enabled', () => {
    const { ctx, ops } = createMockAudioContext();
    assert.equal(canPlayRelicAudio(() => ctx), true);
    assert.equal(playRelicFlip({ ctxFactory: () => ctx }), true);
    assert.equal(playRelicStamp({ ctxFactory: () => ctx }), true);
    assert.equal(ops.osc, 2);
    assert.equal(ops.buffers, 1);
    assert.ok(ops.started >= 3);
    assert.equal(ops.resumed, 1);
  });

  test('Haptic Gate off and local mute both silence procedural audio', () => {
    const { ctx, ops } = createMockAudioContext();
    setHapticPref('off');
    assert.equal(canPlayRelicAudio(() => ctx), false);
    assert.equal(playRelicFlip({ ctxFactory: () => ctx }), false);
    assert.equal(playRelicStamp({ ctxFactory: () => ctx }), false);
    assert.equal(ops.osc, 0);

    setHapticPref('on');
    setRelicAudioMuted(true);
    assert.equal(isRelicAudioMuted(), true);
    assert.equal(playRelicFlip({ ctxFactory: () => ctx }), false);
    setRelicAudioMuted(false);
    assert.equal(isRelicAudioMuted(), false);
    assert.equal(playRelicFlip({ ctxFactory: () => ctx }), true);
  });
});

describe('PR 3 ArrayBuffer cache, fallback decision, and SW precache exclusion', () => {
  test('fetchRelicRivBuffer fetches once, returns independent copies, and resets on error', async () => {
    let calls = 0;
    const raw = new Uint8Array([1, 2, 3, 4]).buffer;
    const fakeFetch = async () => {
      calls++;
      return { ok: true, status: 200, arrayBuffer: async () => raw };
    };
    const b1 = await fetchRelicRivBuffer(RELIC_RIV_URL, fakeFetch);
    const b2 = await fetchRelicRivBuffer(RELIC_RIV_URL, fakeFetch);
    assert.equal(calls, 1);
    assert.notEqual(b1, b2);
    assert.equal(b1.byteLength, 4);

    clearRelicBufferCache();
    await assert.rejects(
      fetchRelicRivBuffer(RELIC_RIV_URL, async () => ({ ok: false, status: 500, arrayBuffer: async () => raw })),
      /HTTP 500/,
    );
    const b3 = await fetchRelicRivBuffer(RELIC_RIV_URL, fakeFetch);
    assert.equal(calls, 2);
    assert.equal(b3.byteLength, 4);
  });

  test('shouldUseRelicFallback triggers on reducedMotion, forceFallback, or missing canvas', () => {
    assert.equal(shouldUseRelicFallback({ reducedMotion: false, forceFallback: false, hasCanvas: true }), false);
    assert.equal(shouldUseRelicFallback({ reducedMotion: true, hasCanvas: true }), true);
    assert.equal(shouldUseRelicFallback({ forceFallback: true, hasCanvas: true }), true);
    assert.equal(shouldUseRelicFallback({ hasCanvas: false }), true);
  });

  test('computeRelicFramePlan keeps 60fps on fast draws and steps down DPR + yields on slow software Canvas2D', () => {
    assert.deepEqual(computeRelicFramePlan(8, 3), { nextDpr: 2, cooldownMs: 0 });
    assert.deepEqual(computeRelicFramePlan(16, 1.5), { nextDpr: 1.5, cooldownMs: 0 });

    const mid = computeRelicFramePlan(24, 2);
    assert.equal(mid.nextDpr, 2);
    assert.equal(mid.cooldownMs, 36);

    const slow = computeRelicFramePlan(90, 2);
    assert.equal(slow.nextDpr, 1);
    assert.equal(slow.cooldownMs, 135);

    const verySlow = computeRelicFramePlan(400, 2);
    assert.equal(verySlow.nextDpr, 1);
    assert.equal(verySlow.cooldownMs, 160);
  });

  test('signed pr-relic.riv exists on disk and assets/relic-rive/ is excluded from sw.js boot precache', () => {
    const rivPath = path.join(ROOT, 'assets', 'relic-rive', 'pr-relic.riv');
    assert.ok(fs.existsSync(rivPath), 'assets/relic-rive/pr-relic.riv must exist');
    assert.ok(fs.statSync(rivPath).size > 50_000, 'pr-relic.riv looks unexpectedly small');
    assert.equal(/assets\/relic-rive\//.test(read('sw.js')), false, 'assets/relic-rive/ must stay out of sw.js precache');
  });
});
