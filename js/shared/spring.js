// @ts-check
'use strict';

/**
 * Max simulated frame delta (seconds). Explicit Euler diverges on tab switches
 * or GC stalls (dt >= 0.2s); clamping + 2-substep integration keeps all caller
 * stiffnesses (up to k=420 in plate-calc) stable.
 */
export const MAX_DT_SEC = 1 / 30;
const SUBSTEP_THRESHOLD = 1 / 60;

/**
 * Pure symplectic-Euler spring step with dt clamp and sub-stepping.
 * @param {number} position
 * @param {number} velocity
 * @param {number} to
 * @param {number} rawDt - elapsed seconds since previous frame
 * @param {{ stiffness?: number, damping?: number, mass?: number }} [cfg]
 * @returns {{ position: number, velocity: number }}
 */
export function stepSpring(position, velocity, to, rawDt, cfg = {}) {
  const stiffness = cfg.stiffness ?? 180;
  const damping = cfg.damping ?? 25;
  const mass = Math.max(1e-3, cfg.mass ?? 1);
  const dt = Number.isFinite(rawDt) ? Math.min(MAX_DT_SEC, Math.max(0, rawDt)) : 0;
  if (dt === 0) return { position, velocity };

  const steps = dt > SUBSTEP_THRESHOLD ? 2 : 1;
  const h = dt / steps;
  let pos = position;
  let vel = velocity;
  for (let i = 0; i < steps; i++) {
    const accel = (-stiffness * (pos - to) - damping * vel) / mass;
    vel += accel * h;
    pos += vel * h;
  }
  return { position: pos, velocity: vel };
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

/**
 * Spring physics utility for organic animations.
 */
export const Spring = (() => {
  /**
   * Animates a value using spring physics.
   * @param {Object} opts
   * @param {number} opts.from - Start value
   * @param {number} opts.to - Target value
   * @param {number} [opts.stiffness=180] - Spring stiffness
   * @param {number} [opts.damping=25] - Spring damping
   * @param {number} [opts.mass=1] - Mass
   * @param {number} [opts.velocity=0] - Initial velocity
   * @param {function(number): void} opts.onUpdate - Callback with current value
   * @param {function(): void} [opts.onComplete] - Complete callback
   */
  function animate({
    from,
    to,
    stiffness = 180,
    damping = 25,
    mass = 1,
    velocity: initVelocity = 0,
    onUpdate,
    onComplete,
  }) {
    if (prefersReducedMotion()) {
      onUpdate(to);
      if (onComplete) onComplete();
      return { stop: () => {} };
    }

    let position = from;
    let velocity = initVelocity;
    let lastTime = performance.now();
    /** @type {number | null} */
    let frameId = null;
    let stopped = false;

    /** @param {number} now */
    function loop(now) {
      if (stopped) return;
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;

      const next = stepSpring(position, velocity, to, rawDt, { stiffness, damping, mass });
      position = next.position;
      velocity = next.velocity;

      onUpdate(position);

      if (Math.abs(position - to) < 0.1 && Math.abs(velocity) < 0.1) {
        frameId = null;
        onUpdate(to);
        if (onComplete) onComplete();
        return;
      }

      frameId = requestAnimationFrame(loop);
    }

    frameId = requestAnimationFrame(loop);

    return {
      stop: () => {
        stopped = true;
        if (frameId !== null) {
          cancelAnimationFrame(frameId);
          frameId = null;
        }
      },
    };
  }

  return { animate };
})();
