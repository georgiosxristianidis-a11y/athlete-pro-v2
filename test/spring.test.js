// @ts-check
/** Spring physics guards: dt clamp against tab-switch divergence + reduced-motion instant settle. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Spring, stepSpring, MAX_DT_SEC } from '../js/shared/spring.js';

test('stepSpring clamps huge tab-switch / GC stalls and never diverges', () => {
  // Stiffest caller in repo: plate-calc.js poke (stiffness 420, damping 14).
  // Without dt clamp, dt=0.25s produces a massive explosive overshoot (>100px) and diverges.
  let pos = 7;
  let vel = 0;
  for (let i = 0; i < 60; i++) {
    const rawDt = i % 5 === 0 ? 0.5 : 0.016;
    const next = stepSpring(pos, vel, 0, rawDt, { stiffness: 420, damping: 14, mass: 1 });
    assert.ok(Number.isFinite(next.position) && Number.isFinite(next.velocity));
    assert.ok(Math.abs(next.position) < 20, `position exploded to ${next.position} at frame ${i}`);
    pos = next.position;
    vel = next.velocity;
  }
  assert.ok(Math.abs(pos) < 0.25, `spring failed to settle: pos=${pos}`);
});

test('stepSpring handles zero, negative, NaN dt and tiny mass safely', () => {
  assert.deepEqual(stepSpring(10, 2, 100, 0), { position: 10, velocity: 2 });
  assert.deepEqual(stepSpring(10, 2, 100, -0.5), { position: 10, velocity: 2 });
  assert.deepEqual(stepSpring(10, 2, 100, Number.NaN), { position: 10, velocity: 2 });

  const clamped = stepSpring(0, 0, 100, 10);
  const atMax = stepSpring(0, 0, 100, MAX_DT_SEC);
  assert.deepEqual(clamped, atMax);
});

test('Spring.animate settles immediately without rAF under prefers-reduced-motion', () => {
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  let rafCalls = 0;
  try {
    /** @type {any} */ (globalThis).window = {
      matchMedia: (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' }),
    };
    /** @type {any} */ (globalThis).requestAnimationFrame = () => {
      rafCalls++;
      return 1;
    };

    const updates = [];
    let completed = 0;
    const ctl = Spring.animate({
      from: 0,
      to: 100,
      onUpdate: (v) => updates.push(v),
      onComplete: () => completed++,
    });
    ctl.stop();
    assert.deepEqual(updates, [100]);
    assert.equal(completed, 1);
    assert.equal(rafCalls, 0);
  } finally {
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('Spring.animate survives 400ms stalls in rAF loop and honors stop()', () => {
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  /** @type {Map<number, (ts: number) => void>} */
  const queue = new Map();
  let nextId = 1;
  try {
    /** @type {any} */ (globalThis).window = {
      matchMedia: () => ({ matches: false }),
    };
    /** @type {any} */ (globalThis).requestAnimationFrame = (cb) => {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    };
    /** @type {any} */ (globalThis).cancelAnimationFrame = (id) => {
      queue.delete(id);
    };

    const values = [];
    let done = 0;
    Spring.animate({
      from: 0,
      to: 100,
      stiffness: 180,
      damping: 25,
      onUpdate: (v) => values.push(v),
      onComplete: () => done++,
    });

    let ts = performance.now();
    for (let i = 0; i < 120 && queue.size > 0; i++) {
      ts += i === 2 || i === 5 ? 400 : 16;
      const entries = [...queue.entries()];
      queue.clear();
      for (const [, cb] of entries) cb(ts);
    }

    assert.equal(done, 1);
    assert.equal(values[values.length - 1], 100);
    assert.ok(values.every((v) => Number.isFinite(v) && v >= -5 && v <= 125));

    // Verify stop() cancels pending loop cleanly
    const afterStop = [];
    const ctl = Spring.animate({
      from: 0,
      to: 50,
      onUpdate: (v) => afterStop.push(v),
    });
    ctl.stop();
    assert.equal(queue.size, 0);
    assert.deepEqual(afterStop, []);
  } finally {
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  }
});
