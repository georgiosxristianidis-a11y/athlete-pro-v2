// @ts-check
/**
 * Pure 2.5D bear rig physics, socket calibration & idle-gaze state machine (DOM-free).
 * Separated from Canvas/WebGL rendering so state transitions can be tested in Node.
 */

export const MOOD_EVENT = 'ap-panda-mood';
export const BASE_MOOD = 'chew';
export const IDLE_GAZE_DELAY_SEC = 2.5;
export const IDLE_PAUSE_MIN_SEC = 2.2;
export const IDLE_PAUSE_MAX_SEC = 4.5;
export const TALK_MAX_WORDS = 5;

const TALK_MS_PER_WORD = 420;
const TALK_MIN_MS = 700;
const SILENT_MOODS = new Set(['judge']);

const MOOD_ALIASES = Object.freeze({
  chew: 'chew',
  cheer: 'cheer',
  watch: 'watch',
  check_watch: 'watch',
  squint: 'squint',
  squint_watch: 'squint',
  judge: 'judge',
});

/**
 * Geometric calibration in 1x1 native texture coordinates (1024x1024 space).
 * Socket holes measured on face-1x1-cutout: left [353..435], right [576..658].
 */
export const RIG_1X1_SPEC = Object.freeze({
  w: 1024,
  h: 1024,
  irisScale: 0.49564,
  corneaScale: 0.49564,
  leftEye: Object.freeze({
    x0: 400.49,
    y0: 498.12,
    dxLeft: -28.25,
    dyLeft: 1.5,
    clDxLeft: -21.31,
    clDyLeft: 1.1,
    dxRight: 16.85,
    dyRight: 1.0,
    clDxRight: 12.89,
    clDyRight: 0.8,
    squintDy: 2.47,
    clSquintDy: 1.87,
  }),
  rightEye: Object.freeze({
    x0: 610.15,
    y0: 494.65,
    dxLeft: -16.85,
    dyLeft: 2.0,
    clDxLeft: -12.89,
    clDyLeft: 1.5,
    dxRight: 28.25,
    dyRight: 2.0,
    clDxRight: 21.31,
    clDyRight: 1.5,
    squintDy: 2.96,
    clSquintDy: 2.22,
  }),
  lidL: Object.freeze({ x: 340.02, y: 423.27, dropSquint: 15.86, dropBlink: 58.5, tiltDeg: -2.2 }),
  lidR: Object.freeze({ x: 563.06, y: 418.32, dropSquint: 16.85, dropBlink: 59.5, tiltDeg: 2.2 }),
});

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure talk-wave duration obeying the 5-word character law.
 * @param {string} mood
 * @param {string} [text]
 * @returns {number}
 */
export function talkDurationMs(mood, text) {
  const resolved = MOOD_ALIASES[mood];
  if (!resolved || SILENT_MOODS.has(resolved)) return 0;
  if (typeof text !== 'string') return 0;
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  return Math.max(TALK_MIN_MS, Math.min(words.length, TALK_MAX_WORDS) * TALK_MS_PER_WORD);
}

/**
 * Compute iris and corneal reflection centers inside 1x1 socket bounds.
 * @param {number} gaze signed [-1..1] (-1 left, 0 center, +1 right)
 * @param {number} squint [0..1]
 * @param {number} [ptrX]
 * @param {number} [ptrY]
 */
export function computeEyeLayout(gaze, squint, ptrX = 0, ptrY = 0) {
  const g = clamp(gaze, -1.08, 1.08);
  const sq = clamp(squint, 0, 1.08);
  const absG = Math.abs(g);
  const scaleX = (1.0 - 0.135 * absG) * RIG_1X1_SPEC.irisScale;
  const scaleY = (1.0 - 0.02 * absG) * RIG_1X1_SPEC.irisScale;
  const damp = 1 - 0.55 * Math.max(absG, sq);
  const pxOff = ptrX * 2.75 * damp;
  const pyOff = ptrY * 1.75 * damp;

  const projectEye = (eye) => {
    const u = absG;
    const isLeft = g < 0;
    const dx = (isLeft ? eye.dxLeft : eye.dxRight) * u;
    const dy = (isLeft ? eye.dyLeft : eye.dyRight) * u + eye.squintDy * sq;
    const clDx = (isLeft ? eye.clDxLeft : eye.clDxRight) * u;
    const clDy = (isLeft ? eye.clDyLeft : eye.clDyRight) * u + eye.clSquintDy * sq;
    return {
      ix: eye.x0 + dx + pxOff,
      iy: eye.y0 + dy + pyOff,
      cx: eye.x0 + clDx + pxOff * 0.72,
      cy: eye.y0 + clDy + pyOff * 0.72,
    };
  };

  return {
    scaleX,
    scaleY,
    corneaScale: RIG_1X1_SPEC.corneaScale,
    left: projectEye(RIG_1X1_SPEC.leftEye),
    right: projectEye(RIG_1X1_SPEC.rightEye),
  };
}

/**
 * Create initial DOM-free rig physics + idle-gaze state.
 * @param {number} [initialGaze]
 * @param {number} [initialSquint]
 */
export function createRigPhysics(initialGaze = 0, initialSquint = 0) {
  const g = clamp(Number(initialGaze) || 0, -1, 1);
  const s = clamp(Number(initialSquint) || 0, 0, 1);
  return {
    targetGaze: g,
    gaze: g,
    gazeVel: 0,
    lidGaze: g,
    lidGazeVel: 0,
    targetSquint: s,
    squint: s,
    squintVel: 0,
    lidSquint: s,
    lidSquintVel: 0,
    blink: 0,
    blinkPhase: 0,
    pointerX: 0,
    pointerY: 0,
    smoothPtrX: 0,
    smoothPtrY: 0,
    sniff: 0,
    sniffPhase: 0,
    sniffDuration: 0.36,
    sniffDouble: false,
    sniffIntensity: 1.0,
    whiskerL: 0,
    whiskerLVel: 0,
    whiskerR: 0,
    whiskerRVel: 0,
    breathTime: 0,
    breath: 0,
    breathBoost: 0,
    reduceMotion: false,
    autoBlink: true,
    lifeEnabled: true,
    idleGazeEnabled: true,
    hoverLock: false,
    activeMood: BASE_MOOD,
    moodHoldSec: 0,
    moodQuietSec: 0,
    idlePauseSec: 0,
    idleLastSide: 1,
    idleStepCount: 0,
  };
}

/**
 * Apply an `ap-panda-mood` transition onto rig physics state.
 * @param {ReturnType<typeof createRigPhysics>} p
 * @param {string} mood
 * @param {{ hold?: number, say?: string }} [opts]
 */
export function applyRigMood(p, mood, opts = {}) {
  const resolved = MOOD_ALIASES[mood];
  if (!resolved) return { accepted: false, mood: p.activeMood, talkMs: 0 };

  p.activeMood = resolved;
  p.moodQuietSec = 0;
  p.idlePauseSec = 0;
  const holdMs = Number(opts.hold) || 0;
  p.moodHoldSec = holdMs > 0 && resolved !== BASE_MOOD ? holdMs / 1000 : 0;

  if (resolved === 'judge' || resolved === 'squint') {
    const enteringSquint = p.targetSquint < 0.4;
    p.targetGaze = -1;
    p.targetSquint = 1;
    if (!p.reduceMotion && enteringSquint && p.lifeEnabled && p.sniffPhase === 0) {
      triggerSniffState(p, false, 0.56);
    }
  } else if (resolved === 'cheer') {
    p.targetGaze = 0;
    p.targetSquint = 0;
    if (!p.reduceMotion && p.lifeEnabled) {
      triggerSniffState(p, true, 1.0);
    }
  } else if (resolved === 'watch') {
    p.targetGaze = 0;
    p.targetSquint = 0.14;
  } else {
    p.targetGaze = 0;
    p.targetSquint = 0;
  }

  if (p.reduceMotion) {
    snapToTargets(p);
  }
  return { accepted: true, mood: resolved, talkMs: talkDurationMs(resolved, opts.say) };
}

export function triggerBlinkState(p) {
  if (p.reduceMotion) return;
  p.blinkPhase = 0.001;
}

export function triggerSniffState(p, isDouble = false, intensity = 0.26) {
  if (p.reduceMotion) return;
  p.sniffDouble = Boolean(isDouble);
  p.sniffDuration = isDouble ? 0.58 : 0.36;
  p.sniffIntensity = clamp(Number(intensity) || 0.26, 0.18, 1.15);
  p.sniffPhase = 0.001;
}

/**
 * Lock gaze while mouse hovers the orb so background idle saccades cannot steal it.
 * @param {ReturnType<typeof createRigPhysics>} p
 * @param {number} gaze signed [-1..1]
 * @param {number} [squint] [0..1]
 */
export function setRigHoverLook(p, gaze, squint = 0.24) {
  p.hoverLock = true;
  p.targetGaze = clamp(Number(gaze) || 0, -1, 1);
  p.targetSquint = clamp(Number(squint) || 0, 0, 1);
  p.moodQuietSec = 0;
  p.idlePauseSec = 0;
  if (p.reduceMotion) snapToTargets(p);
}

/**
 * Release hover lock and return eyes to center cleanly.
 * @param {ReturnType<typeof createRigPhysics>} p
 */
export function clearRigHoverLook(p) {
  p.hoverLock = false;
  p.targetGaze = 0;
  p.targetSquint = 0;
  p.moodQuietSec = 0;
  p.idlePauseSec = 0;
  if (p.reduceMotion) snapToTargets(p);
}

/**
 * Gentle breath pulse (used on T4 wake, tap micro-response, and live voice cadence).
 * @param {ReturnType<typeof createRigPhysics>} p
 * @param {number} [intensity]
 */
export function triggerBreathPulseState(p, intensity = 0.26) {
  if (p.reduceMotion) return;
  p.breathBoost = clamp(Number(intensity) || 0.26, 0.08, 1.2);
}

function snapToTargets(p) {
  p.gaze = p.targetGaze;
  p.lidGaze = p.targetGaze;
  p.gazeVel = 0;
  p.lidGazeVel = 0;
  p.squint = p.targetSquint;
  p.lidSquint = p.targetSquint;
  p.squintVel = 0;
  p.lidSquintVel = 0;
  p.blink = 0;
  p.blinkPhase = 0;
  p.smoothPtrX = 0;
  p.smoothPtrY = 0;
  p.sniff = 0;
  p.sniffPhase = 0;
  p.whiskerL = 0;
  p.whiskerLVel = 0;
  p.whiskerR = 0;
  p.whiskerRVel = 0;
  p.breath = 0;
  p.breathBoost = 0;
}

function evalSniffCurve(u, isDouble) {
  if (!isDouble) {
    if (u < 0.34) {
      const a = u / 0.34;
      return a * a * (3 - 2 * a);
    }
    const b = 1 - (u - 0.34) / 0.66;
    return b * b * b * (1 + 2 * (1 - b) * 0.35);
  }
  const p1 = Math.exp(-Math.pow((u - 0.22) / 0.125, 2));
  const p2 = 1.06 * Math.exp(-Math.pow((u - 0.56) / 0.145, 2));
  const fadeOut = u > 0.78 ? Math.max(0, 1 - (u - 0.78) / 0.22) : 1;
  return Math.min(1.08, (p1 * 0.88 + p2) * fadeOut);
}

function evalBreathCurve(sec) {
  const period = 4.8;
  const u = (sec % period) / period;
  if (u < 0.4) {
    const a = u / 0.4;
    return a * a * (3 - 2 * a);
  }
  if (u < 0.88) {
    const b = 1 - (u - 0.4) / 0.48;
    return b * b * (3 - 2 * b);
  }
  return 0;
}

function stepIdleGaze(p, dt, rng) {
  if (!p.idleGazeEnabled || p.hoverLock) return;
  if (p.moodHoldSec > 0) {
    p.moodHoldSec = Math.max(0, p.moodHoldSec - dt);
    if (p.moodHoldSec === 0 && p.activeMood !== BASE_MOOD) {
      p.activeMood = BASE_MOOD;
      p.targetGaze = 0;
      p.targetSquint = 0;
      p.moodQuietSec = 0;
      p.idlePauseSec = 0;
    }
    return;
  }

  p.moodQuietSec += dt;
  if (p.moodQuietSec <= IDLE_GAZE_DELAY_SEC) return;

  p.targetSquint = 0;
  p.activeMood = BASE_MOOD;
  if (p.idlePauseSec > 0) {
    p.idlePauseSec = Math.max(0, p.idlePauseSec - dt);
    if (p.idlePauseSec > 0) return;
  }

  if (Math.abs(p.targetGaze) > 0.1) {
    p.targetGaze = 0;
  } else {
    const nextSide = p.idleLastSide > 0 ? -1 : 1;
    p.idleLastSide = nextSide;
    p.targetGaze = nextSide;
  }
  p.idleStepCount += 1;
  const r = clamp(Number(rng()), 0, 1);
  p.idlePauseSec = IDLE_PAUSE_MIN_SEC + r * (IDLE_PAUSE_MAX_SEC - IDLE_PAUSE_MIN_SEC);
}

function stepSpring(val, vel, target, k, c, dt) {
  const f = (target - val) * k - vel * c;
  const nextVel = vel + f * dt;
  const nextVal = val + nextVel * dt;
  if (Math.abs(target - nextVal) < 0.0015 && Math.abs(nextVel) < 0.004) {
    return [target, 0, true];
  }
  return [nextVal, nextVel, false];
}

/**
 * Advance springs, blink, micro-life and idle-gaze automaton by `dtSec`.
 * @param {ReturnType<typeof createRigPhysics>} p
 * @param {number} dtSec
 * @param {() => number} [rng]
 * @returns {boolean} true if animation remains active
 */
export function stepRigPhysics(p, dtSec, rng = Math.random) {
  const dt = clamp(dtSec, 0.001, 0.05);

  if (p.reduceMotion) {
    snapToTargets(p);
    return false;
  }

  stepIdleGaze(p, dt, rng);

  let eyeDone, lidGazeDone, sqDone, lidSqDone;
  [p.gaze, p.gazeVel, eyeDone] = stepSpring(p.gaze, p.gazeVel, p.targetGaze, 240, 27, dt);
  [p.lidGaze, p.lidGazeVel, lidGazeDone] = stepSpring(p.lidGaze, p.lidGazeVel, p.targetGaze, 155, 23, dt);
  [p.squint, p.squintVel, sqDone] = stepSpring(p.squint, p.squintVel, p.targetSquint, 240, 27, dt);
  [p.lidSquint, p.lidSquintVel, lidSqDone] = stepSpring(p.lidSquint, p.lidSquintVel, p.targetSquint, 155, 23, dt);

  const ptrLerp = 1 - Math.exp(-10 * dt);
  p.smoothPtrX += (p.pointerX - p.smoothPtrX) * ptrLerp;
  p.smoothPtrY += (p.pointerY - p.smoothPtrY) * ptrLerp;

  if (p.blinkPhase > 0) {
    p.blinkPhase += dt / 0.165;
    if (p.blinkPhase >= 1) {
      p.blinkPhase = 0;
      p.blink = 0;
    } else {
      const u = p.blinkPhase < 0.42 ? p.blinkPhase / 0.42 : 1 - (p.blinkPhase - 0.42) / 0.58;
      p.blink = u * u * (3 - 2 * u);
    }
  } else {
    p.blink = 0;
  }

  if (p.sniffPhase > 0) {
    p.sniffPhase += dt / Math.max(0.18, p.sniffDuration);
    if (p.sniffPhase >= 1) {
      p.sniffPhase = 0;
      p.sniff = 0;
    } else {
      p.sniff = evalSniffCurve(p.sniffPhase, p.sniffDouble) * p.sniffIntensity;
    }
  } else {
    p.sniff = 0;
  }

  if (p.breathBoost > 0.005) {
    p.breathBoost *= Math.exp(-3.4 * dt);
  } else {
    p.breathBoost = 0;
  }

  const wTargetL = p.sniff * 1.06 + p.smoothPtrX * 0.14 + p.breathBoost * 0.28;
  const wTargetR = p.sniff * 0.94 - p.smoothPtrX * 0.14 + p.breathBoost * 0.24;
  let wLDone, wRDone;
  [p.whiskerL, p.whiskerLVel, wLDone] = stepSpring(p.whiskerL, p.whiskerLVel, wTargetL, 108, 10.6, dt);
  [p.whiskerR, p.whiskerRVel, wRDone] = stepSpring(p.whiskerR, p.whiskerRVel, wTargetR, 98, 10.0, dt);

  if (p.lifeEnabled) {
    p.breathTime += dt;
    p.breath = Math.min(1.25, evalBreathCurve(p.breathTime) + p.breathBoost);
  } else {
    p.breath = 0;
  }

  const ptrSettled = Math.abs(p.pointerX - p.smoothPtrX) < 0.005 && Math.abs(p.pointerY - p.smoothPtrY) < 0.005;
  return (
    p.lifeEnabled ||
    p.idleGazeEnabled ||
    !(eyeDone && lidGazeDone && sqDone && lidSqDone && ptrSettled && wLDone && wRDone && p.blinkPhase === 0 && p.sniffPhase === 0)
  );
}
