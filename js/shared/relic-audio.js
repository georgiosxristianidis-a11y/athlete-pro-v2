// @ts-check
/* ════════════════════════════════════════════════════════
   relic-audio.js — Procedural Web Audio API foley for PR Relic
   ────────────────────────────────────────────────────────
   Zero external MP3 assets:
   · playRelicFlip(): quiet jade-glass resonance click (~95 ms)
   · playRelicStamp(): noble damped hanko-stamp thud + chalk puff (~145 ms)

   Respects user-gesture unlock, global Haptic Gate (isHapticEnabled),
   and local mute preference ('ap-relic-mute' in localStorage).
   ════════════════════════════════════════════════════════ */

import { isHapticEnabled } from './utils.js';

const MUTE_KEY = 'ap-relic-mute';

/** @type {AudioContext | null} */
let _ctx = null;

/** @returns {boolean} */
export function isRelicAudioMuted() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

/** @param {boolean} muted */
export function setRelicAudioMuted(muted) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (muted) localStorage.setItem(MUTE_KEY, '1');
    else localStorage.removeItem(MUTE_KEY);
  } catch {
    // Storage unavailable (private mode) — ignore silently.
  }
}

/**
 * Returns true if procedural Relic audio is permitted to play.
 * Respects Haptic Gate (global tactile setting) and local Relic mute.
 * @param {() => AudioContext | null} [ctxFactory]
 * @returns {boolean}
 */
export function canPlayRelicAudio(ctxFactory) {
  if (!isHapticEnabled() || isRelicAudioMuted()) return false;
  if (ctxFactory) return true;
  if (typeof window === 'undefined') return false;
  const g = /** @type {any} */ (window);
  return typeof (g.AudioContext || g.webkitAudioContext) === 'function';
}

/**
 * Lazily acquire and resume a shared AudioContext (strictly from a user gesture).
 * @param {() => AudioContext | null} [ctxFactory]
 * @returns {AudioContext | null}
 */
function _acquireContext(ctxFactory) {
  try {
    if (ctxFactory) {
      const custom = ctxFactory();
      if (custom && custom.state === 'suspended' && typeof custom.resume === 'function') {
        custom.resume().catch(() => {});
      }
      return custom;
    }
    if (!_ctx) {
      const g = /** @type {any} */ (window);
      const Ctor = g.AudioContext || g.webkitAudioContext;
      if (typeof Ctor !== 'function') return null;
      _ctx = new Ctor();
    }
    if (_ctx && _ctx.state === 'suspended' && typeof _ctx.resume === 'function') {
      _ctx.resume().catch(() => {});
    }
    return _ctx;
  } catch {
    return null;
  }
}

/**
 * Subtle crystalline jade-glass click when flipping the Relic card.
 * Must be called from a direct user gesture.
 * @param {{ ctxFactory?: () => AudioContext | null }} [opts]
 * @returns {boolean} true if sound was scheduled
 */
export function playRelicFlip(opts = {}) {
  if (!canPlayRelicAudio(opts.ctxFactory)) return false;
  const ctx = _acquireContext(opts.ctxFactory);
  if (!ctx) return false;

  try {
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1420, t0);
    osc.frequency.exponentialRampToValueAtTime(860, t0 + 0.085);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, t0);
    filter.Q.setValueAtTime(2.4, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.075, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t0);
    osc.stop(t0 + 0.1);
    return true;
  } catch {
    return false;
  }
}

/**
 * Noble damped hanko-stamp thud + subtle paper/chalk contact puff.
 * Must be called from a direct user gesture.
 * @param {{ ctxFactory?: () => AudioContext | null }} [opts]
 * @returns {boolean} true if sound was scheduled
 */
export function playRelicStamp(opts = {}) {
  if (!canPlayRelicAudio(opts.ctxFactory)) return false;
  const ctx = _acquireContext(opts.ctxFactory);
  if (!ctx) return false;

  try {
    const t0 = ctx.currentTime;

    // 1. Damped wooden/stone body thud
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(138, t0);
    bodyOsc.frequency.exponentialRampToValueAtTime(46, t0 + 0.13);

    bodyGain.gain.setValueAtTime(0.0001, t0);
    bodyGain.gain.linearRampToValueAtTime(0.14, t0 + 0.006);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.145);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    bodyOsc.start(t0);
    bodyOsc.stop(t0 + 0.15);

    // 2. Short chalk/ink transient burst (optional when createBuffer exists)
    if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
      const sampleRate = ctx.sampleRate || 44100;
      const len = Math.max(1, Math.floor(sampleRate * 0.045));
      const buf = ctx.createBuffer(1, len, sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        // Deterministic pseudo-noise decaying rapidly (no Math.random dependency)
        const env = 1 - i / len;
        ch[i] = Math.sin(i * 12.9898) * env * env * 0.35;
      }
      const src = ctx.createBufferSource();
      const nf = ctx.createBiquadFilter();
      const ng = ctx.createGain();
      src.buffer = buf;
      nf.type = 'lowpass';
      nf.frequency.setValueAtTime(920, t0);
      ng.gain.setValueAtTime(0.055, t0);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.045);
      src.connect(nf);
      nf.connect(ng);
      ng.connect(ctx.destination);
      src.start(t0);
    }
    return true;
  } catch {
    return false;
  }
}

/** Close and release cached AudioContext. */
export function disposeRelicAudio() {
  if (!_ctx) return;
  const old = _ctx;
  _ctx = null;
  try {
    if (typeof old.close === 'function') old.close().catch(() => {});
  } catch {
    // Ignore close failures
  }
}
