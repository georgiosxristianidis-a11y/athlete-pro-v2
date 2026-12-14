// @ts-check
/**
 * panda-rig.js — 2.5D Photorealistic Bear Rig for FAB (flag 'panda-rig-fab').
 *
 * Canvas 2D 1x1 layer compositor + optional WebGL PandaLifeWarp (nose sniff,
 * whisker spring flex, breathing) with automatic Canvas 2D fallback on WebGL
 * unavailability or webglcontextlost.
 *
 * Contracts:
 *  - 0 innerHTML; DOM nodes built strictly via createElement.
 *  - All long-lived listeners routed through listenerGroup (LEAK-1).
 *  - rAF and blink/sniff timers pause on document.hidden and IntersectionObserver.
 *  - Static frame on prefers-reduced-motion: reduce.
 */
import { listenerGroup } from './utils.js';
import {
  MOOD_EVENT,
  RIG_1X1_SPEC,
  applyRigMood,
  clearRigHoverLook,
  computeEyeLayout,
  createRigPhysics,
  setRigHoverLook,
  stepRigPhysics,
  triggerBlinkState,
  triggerBreathPulseState,
  triggerSniffState,
} from './panda-rig-physics.js';

export const PANDA_RIG_BASE_DIR = 'assets/panda-rig/';

/** Active offscreen WebGL contexts held by live PandaLifeWarp instances (invariant: <= 1). */
let _activeWebglContexts = 0;

/** @returns {number} current count of live WebGL contexts across all 2.5D rigs */
export function getActiveWebglContexts() {
  return _activeWebglContexts;
}

const RIG_ASSET_FILES = Object.freeze({
  iris: 'iris-native.webp',
  cornea: 'cornea-gloss.webp',
  sclera: 'sclera-1x1.webp',
  ao: 'ao-1x1.webp',
  cutout: 'face-1x1-cutout.webp',
  lidL: 'lid-l-1x1.webp',
  lidR: 'lid-r-1x1.webp',
  furHarm: 'fur-harm-1x1.webp',
});

const LIFE_WARP_1X1_GEOM = Object.freeze({
  noseCenter: [0.4896, 0.5834],
  noseSigma: [0.0545, 0.0415],
  whiskerLRoot: [0.387, 0.599],
  whiskerRRoot: [0.598, 0.599],
  whiskerLen: 0.165,
  whiskerBandV: [0.628, 0.084],
  eyeGuard: [0.526, 0.556],
  ampScale: [0.74, 0.48],
});

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;
varying vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uNoseCenter;
uniform vec2 uNoseSigma;
uniform vec2 uWhiskerLRoot;
uniform vec2 uWhiskerRRoot;
uniform float uWhiskerLen;
uniform vec2 uWhiskerBandV;
uniform vec2 uEyeGuard;
uniform vec2 uAmpScale;

uniform float uSniff;
uniform float uWhiskerL;
uniform float uWhiskerR;
uniform float uBreath;
uniform float uSquintTension;

void main() {
  vec2 uv = vUv;
  float lowerGuard = smoothstep(uEyeGuard.x, uEyeGuard.y, uv.y);
  float edgeGuard = smoothstep(0.0, 0.045, uv.x)
                  * smoothstep(1.0, 0.955, uv.x)
                  * smoothstep(1.0, 0.965, uv.y);
  vec2 disp = vec2(0.0);

  if (lowerGuard > 0.001) {
    vec2 nd = (uv - uNoseCenter) / uNoseSigma;
    float nr2 = dot(nd, nd);
    float nGauss = exp(-nr2 * 1.15);
    float nTight = exp(-nr2 * 2.45);

    float sniffLift = uSniff * 0.0195 + uSquintTension * 0.0062;
    disp.y += (sniffLift * nGauss + uSniff * 0.0125 * nd.y * nTight) * uAmpScale.y;
    float wingMask = smoothstep(-0.35, 0.65, nd.y) * nTight;
    disp.x -= nd.x * (uSniff * 0.0105 + uBreath * 0.0022) * wingMask * uAmpScale.x;

    float wv = (uv.y - uWhiskerBandV.x) / uWhiskerBandV.y;
    float wvMask = exp(-wv * wv * 1.15);

    float sL = (uWhiskerLRoot.x - uv.x) / uWhiskerLen;
    if (sL > -0.25 && sL < 1.25) {
      float rootFadeL = smoothstep(-0.22, 0.18, sL) * smoothstep(1.22, 0.88, sL);
      float sClampL = clamp(sL, 0.0, 1.0);
      float cantL = sClampL * (0.24 + 0.76 * sClampL);
      float padLiftL = exp(-sClampL * sClampL * 3.8) * (uSniff * 0.0092 + uSquintTension * 0.0034);
      float tipArcL = cantL * (uWhiskerL * 0.0240 + uBreath * 0.0058);
      float tipOutL = cantL * (uWhiskerL * 0.0072 - uSquintTension * 0.0038);
      disp.y += (padLiftL + tipArcL) * wvMask * rootFadeL * uAmpScale.y;
      disp.x += tipOutL * wvMask * rootFadeL * uAmpScale.x;
    }

    float sR = (uv.x - uWhiskerRRoot.x) / uWhiskerLen;
    if (sR > -0.25 && sR < 1.25) {
      float rootFadeR = smoothstep(-0.22, 0.18, sR) * smoothstep(1.22, 0.88, sR);
      float sClampR = clamp(sR, 0.0, 1.0);
      float cantR = sClampR * (0.24 + 0.76 * sClampR);
      float padLiftR = exp(-sClampR * sClampR * 3.8) * (uSniff * 0.0092 + uSquintTension * 0.0034);
      float tipArcR = cantR * (uWhiskerR * 0.0240 + uBreath * 0.0058);
      float tipOutR = cantR * (uWhiskerR * 0.0072 - uSquintTension * 0.0038);
      disp.y += (padLiftR + tipArcR) * wvMask * rootFadeR * uAmpScale.y;
      disp.x -= tipOutR * wvMask * rootFadeR * uAmpScale.x;
    }

    float breathBand = smoothstep(uEyeGuard.x + 0.04, uEyeGuard.x + 0.28, uv.y);
    disp.y += uBreath * 0.0068 * breathBand * uAmpScale.y;
    disp.x -= (uv.x - uNoseCenter.x) * uBreath * 0.0052 * breathBand * uAmpScale.x;
    disp *= lowerGuard * edgeGuard;
  }

  vec2 sampleUv = clamp(uv + disp, vec2(0.001), vec2(0.999));
  gl_FragColor = texture2D(uTex, sampleUv);
}
`;

export class PandaLifeWarp {
  constructor(startPaused = false) {
    this.canvas = document.createElement('canvas');
    this.gl = null;
    this.ready = false;
    this._destroyed = false;
    this._suspended = Boolean(startPaused);
    this._counted = false;
    this._program = null;
    this._tex = null;
    this._buf = null;
    this._loc = {};
    this._glOn = listenerGroup(this.canvas);
    this._bindContextLost();
    if (!this._suspended) this._init();
  }

  _bindContextLost() {
    this._glOn.release();
    this._glOn = listenerGroup(this.canvas);
    this._glOn.add('webglcontextlost', (e) => {
      e?.preventDefault?.();
      this.ready = false;
      if (this._counted) {
        this._counted = false;
        _activeWebglContexts = Math.max(0, _activeWebglContexts - 1);
      }
    });
  }

  _init() {
    let gl = null;
    try {
      gl = this.canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
      });
    } catch {
      gl = null;
    }
    if (!gl) return;

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.useProgram(prog);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);

    const names = [
      'uTex', 'uNoseCenter', 'uNoseSigma', 'uWhiskerLRoot', 'uWhiskerRRoot',
      'uWhiskerLen', 'uWhiskerBandV', 'uEyeGuard', 'uAmpScale',
      'uSniff', 'uWhiskerL', 'uWhiskerR', 'uBreath', 'uSquintTension',
    ];
    for (const n of names) {
      this._loc[n] = gl.getUniformLocation(prog, n);
    }
    gl.uniform1i(this._loc.uTex, 0);

    this.gl = gl;
    this._program = prog;
    this._tex = tex;
    this._buf = buf;
    this.ready = true;
    if (!this._counted) {
      this._counted = true;
      _activeWebglContexts += 1;
    }
  }

  warp(sourceCanvas, params) {
    if (!this.ready || !this.gl || !sourceCanvas || this.gl.isContextLost?.()) return sourceCanvas;
    const totalEnergy =
      Math.abs(params.sniff) +
      Math.abs(params.whiskerL) +
      Math.abs(params.whiskerR) +
      Math.abs(params.breath) +
      Math.abs(params.squintTension);
    if (totalEnergy < 0.0008) return sourceCanvas;

    const gl = this.gl;
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      gl.viewport(0, 0, w, h);
    }

    gl.useProgram(this._program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

    const loc = this._loc;
    const geom = LIFE_WARP_1X1_GEOM;
    gl.uniform2fv(loc.uNoseCenter, geom.noseCenter);
    gl.uniform2fv(loc.uNoseSigma, geom.noseSigma);
    gl.uniform2fv(loc.uWhiskerLRoot, geom.whiskerLRoot);
    gl.uniform2fv(loc.uWhiskerRRoot, geom.whiskerRRoot);
    gl.uniform1f(loc.uWhiskerLen, geom.whiskerLen);
    gl.uniform2fv(loc.uWhiskerBandV, geom.whiskerBandV);
    gl.uniform2fv(loc.uEyeGuard, geom.eyeGuard);
    gl.uniform2fv(loc.uAmpScale, geom.ampScale);

    gl.uniform1f(loc.uSniff, params.sniff);
    gl.uniform1f(loc.uWhiskerL, params.whiskerL);
    gl.uniform1f(loc.uWhiskerR, params.whiskerR);
    gl.uniform1f(loc.uBreath, params.breath);
    gl.uniform1f(loc.uSquintTension, params.squintTension);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return this.canvas;
  }

  _releaseContext() {
    this.ready = false;
    this._glOn.release();
    if (this.gl) {
      try {
        if (this._tex) this.gl.deleteTexture(this._tex);
        if (this._buf) this.gl.deleteBuffer(this._buf);
        if (this._program) this.gl.deleteProgram(this._program);
        this.gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        /* ignore WebGL teardown errors */
      }
    }
    if (this._counted) {
      this._counted = false;
      _activeWebglContexts = Math.max(0, _activeWebglContexts - 1);
    }
    this.gl = null;
    this._program = null;
    this._tex = null;
    this._buf = null;
  }

  /** Temporarily release WebGL context so another surface (e.g. Core 140px) can hold the single active slot. */
  suspend() {
    if (this._destroyed || this._suspended) return;
    this._suspended = true;
    this._releaseContext();
  }

  /** Re-acquire WebGL context on a fresh offscreen canvas when resumed. */
  restore() {
    if (this._destroyed || !this._suspended) return;
    this._suspended = false;
    this.canvas = document.createElement('canvas');
    this._loc = {};
    this._bindContextLost();
    this._init();
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._suspended = false;
    this._releaseContext();
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Rig asset failed: ${url}`));
    img.src = url;
  });
}

/** @type {Promise<Record<keyof typeof RIG_ASSET_FILES, HTMLImageElement>> | null} */
let _assetsPromise = null;

/**
 * Load and cache the 8 WebP 1x1 rig textures. Rejects on any missing/broken texture
 * so MascotHost Error Boundary can fall back to SVG cleanly.
 * @param {string} [baseDir]
 */
export async function loadRigAssets(baseDir = PANDA_RIG_BASE_DIR) {
  if (!_assetsPromise) {
    const entries = Object.entries(RIG_ASSET_FILES);
    _assetsPromise = Promise.all(
      entries.map(async ([key, file]) => [key, await loadImage(`${baseDir}${file}`)])
    )
      .then((pairs) => Object.fromEntries(pairs))
      .catch((err) => {
        _assetsPromise = null;
        throw err;
      });
  }
  return _assetsPromise;
}

/**
 * Mount the live 2.5D bear rig canvas inside FAB's stageContainer.
 * @param {HTMLElement} host
 * @param {Record<string, HTMLImageElement>} assets
 * @param {{
 *   stageContainer?: HTMLElement,
 *   reducedMotion?: boolean,
 *   listenGlobalBus?: boolean,
 *   fallbackSize?: number,
 * }} [opts]
 */
export function attachPandaRig(host, assets, opts = {}) {
  for (const key of ['iris', 'cornea', 'sclera', 'ao', 'cutout', 'lidL', 'lidR']) {
    if (!assets?.[key]) throw new Error(`Missing rig asset: ${key}`);
  }

  const stageContainer = opts.stageContainer || host;
  const stage = document.createElement('canvas');
  stage.width = 512;
  stage.height = 512;
  const stageCtx = stage.getContext('2d');
  if (!stageCtx) throw new Error('Canvas 2D context unavailable');

  stageContainer.querySelector?.(':scope > .panda-rig-canvas')?.remove?.();
  host.querySelector?.(':scope > .panda-rig-talk')?.remove?.();

  const canvas = document.createElement('canvas');
  canvas.className = 'panda-rig-canvas';
  canvas.dataset.rigFormat = '1x1';
  canvas.setAttribute('aria-hidden', 'true');
  stageContainer.appendChild(canvas);

  const talkEl = document.createElement('div');
  talkEl.className = 'talk panda-rig-talk';
  talkEl.setAttribute('aria-hidden', 'true');
  const wave = document.createElement('span');
  wave.className = 'talk-wave';
  for (let i = 0; i < 5; i++) wave.appendChild(document.createElement('i'));
  talkEl.appendChild(wave);
  host.appendChild(talkEl);

  const physics = createRigPhysics(0, 0);
  const mql =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  physics.reduceMotion = typeof opts.reducedMotion === 'boolean' ? opts.reducedMotion : Boolean(mql?.matches);

  const startPaused = Boolean(opts.startPaused);
  const lifeWarp = new PandaLifeWarp(startPaused);
  let dead = false;
  let externalPaused = startPaused;
  let isVisible = true;
  let mirrorCanvas = /** @type {HTMLCanvasElement|null} */ (opts.mirrorCanvas || null);
  let rafId = 0;
  let blinkTimer = 0;
  let sniffTimer = 0;
  let talkTimer = 0;
  let lastTs = 0;

  const isPaused = () =>
    dead || externalPaused || physics.reduceMotion || !isVisible || (typeof document !== 'undefined' && document.hidden);

  function clearTimers() {
    clearTimeout(blinkTimer);
    blinkTimer = 0;
    clearTimeout(sniffTimer);
    sniffTimer = 0;
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function triggerTalk(ms) {
    clearTimeout(talkTimer);
    talkTimer = 0;
    talkEl.classList.remove('live');
    if (!(ms > 0)) return;
    talkEl.classList.add('live');
    talkEl.getAnimations?.({ subtree: true }).forEach((a) => {
      a.cancel();
      a.play();
    });
    talkTimer = setTimeout(() => talkEl.classList.remove('live'), ms);
  }

  function composeStage() {
    const spec = RIG_1X1_SPEC;
    const ctx = stageCtx;
    ctx.save();
    ctx.clearRect(0, 0, stage.width, stage.height);
    ctx.scale(stage.width / spec.w, stage.height / spec.h);

    ctx.drawImage(assets.sclera, 0, 0, spec.w, spec.h);

    const layout = computeEyeLayout(physics.gaze, physics.squint, physics.smoothPtrX, physics.smoothPtrY);
    const iw = assets.iris.width * layout.scaleX;
    const ih = assets.iris.height * layout.scaleY;
    ctx.drawImage(assets.iris, layout.left.ix - iw / 2, layout.left.iy - ih / 2, iw, ih);
    ctx.drawImage(assets.iris, layout.right.ix - iw / 2, layout.right.iy - ih / 2, iw, ih);

    const cw = assets.cornea.width * layout.corneaScale;
    const ch = assets.cornea.height * layout.corneaScale;
    ctx.drawImage(assets.cornea, layout.left.cx - cw / 2, layout.left.cy - ch / 2, cw, ch);
    ctx.drawImage(assets.cornea, layout.right.cx - cw / 2, layout.right.cy - ch / 2, cw, ch);

    ctx.drawImage(assets.ao, 0, 0, spec.w, spec.h);
    ctx.drawImage(assets.cutout, 0, 0, spec.w, spec.h);

    const lt = Math.max(0, Math.min(1.08, physics.lidSquint));
    const blink = physics.blink;
    const lidEffect = Math.max(lt, blink);
    if (lidEffect > 0.005) {
      const lidAlpha = Math.min(1, lidEffect / 0.16);
      const sqDropL = spec.lidL.dropSquint * Math.pow(lt, 0.9);
      const sqDropR = spec.lidR.dropSquint * Math.pow(lt, 0.9);
      const dropL = sqDropL + (spec.lidL.dropBlink - sqDropL) * blink;
      const dropR = sqDropR + (spec.lidR.dropBlink - sqDropR) * blink;
      const tiltMul = 1 - 0.75 * blink;

      const drawLid = (img, cfg, drop) => {
        ctx.save();
        ctx.globalAlpha = lidAlpha;
        const blinkScaleY = 1 + 0.58 * blink;
        ctx.translate(cfg.x + img.width / 2, cfg.y + img.height / 2 + drop);
        ctx.rotate(((cfg.tiltDeg * lt * tiltMul) * Math.PI) / 180);
        ctx.drawImage(
          img,
          -img.width / 2,
          -img.height / 2 - (img.height * (blinkScaleY - 1)) * 0.72,
          img.width,
          img.height * blinkScaleY
        );
        ctx.restore();
      };

      drawLid(assets.lidL, spec.lidL, dropL);
      drawLid(assets.lidR, spec.lidR, dropR);
    }

    if (assets.furHarm && lt > 0.32 && blink < 0.92) {
      const u = Math.max(0, Math.min(1, (lt - 0.32) / 0.62));
      const harmAlpha = u * u * (3 - 2 * u) * (1 - blink);
      if (harmAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = harmAlpha;
        ctx.drawImage(assets.furHarm, 0, 0, spec.w, spec.h);
        ctx.restore();
      }
    }

    ctx.restore();
    return stage;
  }

  let cssW = opts.fallbackSize || 64;
  let cssH = opts.fallbackSize || 64;

  function measureCanvas() {
    const rect = canvas.getBoundingClientRect?.();
    const fb = opts.fallbackSize || 64;
    cssW = Math.max(24, Math.round(rect?.width || fb));
    cssH = Math.max(24, Math.round(rect?.height || fb));
  }

  function render() {
    if (dead) return;
    const composed = composeStage();
    const life = physics.reduceMotion
      ? { sniff: 0, whiskerL: 0, whiskerR: 0, breath: 0, squintTension: 0 }
      : {
          sniff: physics.sniff,
          whiskerL: physics.whiskerL,
          whiskerR: physics.whiskerR,
          breath: physics.breath,
          squintTension: physics.lidSquint,
        };
    const source = lifeWarp.warp(composed, life);
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2.5);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(source, 0, 0, targetW, targetH);
    }
    if (mirrorCanvas && mirrorCanvas.isConnected !== false) {
      const mr = mirrorCanvas.getBoundingClientRect?.();
      const mw = Math.max(24, Math.round(mr?.width || Number(mirrorCanvas.dataset?.rigFallbackW) || 44));
      const mh = Math.max(24, Math.round(mr?.height || Number(mirrorCanvas.dataset?.rigFallbackH) || 44));
      const tw = Math.round(mw * dpr);
      const th = Math.round(mh * dpr);
      if (mirrorCanvas.width !== tw || mirrorCanvas.height !== th) {
        mirrorCanvas.width = tw;
        mirrorCanvas.height = th;
      }
      const mctx = mirrorCanvas.getContext('2d');
      if (mctx) {
        mctx.clearRect(0, 0, tw, th);
        mctx.drawImage(source, 0, 0, tw, th);
      }
    }
  }

  function ensureLoop() {
    if (rafId || isPaused()) return;
    lastTs = performance.now();
    const tick = (ts) => {
      rafId = 0;
      if (isPaused()) return;
      if (host.isConnected === false) {
        destroy();
        return;
      }
      const dt = (ts - lastTs) / 1000;
      lastTs = ts;
      const keepGoing = stepRigPhysics(physics, dt);
      render();
      if (keepGoing && !isPaused()) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
  }

  function scheduleNextBlink() {
    clearTimeout(blinkTimer);
    blinkTimer = 0;
    if (!physics.autoBlink || isPaused()) return;
    blinkTimer = setTimeout(() => {
      blinkTimer = 0;
      if (!physics.autoBlink || isPaused()) return;
      triggerBlinkState(physics);
      ensureLoop();
      scheduleNextBlink();
    }, 4200 + Math.random() * 2600);
  }

  function scheduleNextSniff() {
    clearTimeout(sniffTimer);
    sniffTimer = 0;
    if (!physics.lifeEnabled || isPaused()) return;
    sniffTimer = setTimeout(() => {
      sniffTimer = 0;
      if (!physics.lifeEnabled || isPaused()) return;
      triggerSniffState(physics, false, 0.24 + Math.random() * 0.14);
      ensureLoop();
      scheduleNextSniff();
    }, 5200 + Math.random() * 3800);
  }

  function syncActivity() {
    if (isPaused()) {
      clearTimers();
      stopLoop();
      if (physics.reduceMotion && !dead) render();
      return;
    }
    scheduleNextBlink();
    scheduleNextSniff();
    ensureLoop();
  }

  function set(mood, req = {}) {
    if (dead) return { accepted: false, mood: physics.activeMood, talkMs: 0 };
    const res = applyRigMood(physics, mood, req);
    if (!res.accepted) return res;
    triggerTalk(res.talkMs);
    if (physics.reduceMotion) render();
    else ensureLoop();
    return res;
  }

  function setReduceMotion(enabled) {
    physics.reduceMotion = Boolean(enabled);
    if (physics.reduceMotion) {
      stepRigPhysics(physics, 0.016);
    }
    syncActivity();
  }

  const winOn = listenerGroup(typeof window !== 'undefined' ? window : null);
  const docOn = listenerGroup(typeof document !== 'undefined' ? document : null);
  const mqlOn = listenerGroup(mql && typeof mql.addEventListener === 'function' ? mql : null);

  docOn.add('visibilitychange', syncActivity);
  winOn.add('resize', () => {
    measureCanvas();
    render();
  });
  mqlOn.add('change', (e) => setReduceMotion(Boolean(/** @type {MediaQueryListEvent} */ (e).matches)));

  if (opts.listenGlobalBus !== false) {
    winOn.add(MOOD_EVENT, (e) => {
      const d = /** @type {CustomEvent} */ (e)?.detail;
      if (!d || !d.mood) return;
      set(d.mood, { hold: d.hold, say: d.say });
    });
  }

  const ro =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          measureCanvas();
          if (!dead) render();
        })
      : null;
  ro?.observe(canvas);

  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          isVisible = Boolean(entries[0]?.isIntersecting);
          syncActivity();
        })
      : null;
  io?.observe(host);

  measureCanvas();
  render();
  syncActivity();

  function destroy() {
    if (dead) return;
    dead = true;
    clearTimers();
    clearTimeout(talkTimer);
    talkTimer = 0;
    stopLoop();
    winOn.release();
    docOn.release();
    mqlOn.release();
    ro?.disconnect();
    io?.disconnect();
    lifeWarp.destroy();
    canvas.remove?.();
    talkEl.remove?.();
  }

  function pause() {
    if (dead || externalPaused) return;
    externalPaused = true;
    syncActivity();
    lifeWarp.suspend();
  }

  function resume() {
    if (dead || !externalPaused) return;
    externalPaused = false;
    if (!physics.reduceMotion) lifeWarp.restore();
    measureCanvas();
    render();
    syncActivity();
  }

  return {
    set,
    setReduceMotion,
    pause,
    resume,
    isPaused: () => externalPaused,
    setHoverLook: (gaze, squint = 0.24) => {
      if (dead) return;
      setRigHoverLook(physics, gaze, squint);
      if (physics.reduceMotion) render();
      else ensureLoop();
    },
    clearHoverLook: () => {
      if (dead) return;
      clearRigHoverLook(physics);
      if (physics.reduceMotion) render();
      else ensureLoop();
    },
    triggerBlink: () => {
      triggerBlinkState(physics);
      if (!isPaused()) ensureLoop();
    },
    triggerSniff: (isDouble = false, intensity = 0.26) => {
      triggerSniffState(physics, isDouble, intensity);
      if (!isPaused()) ensureLoop();
    },
    triggerBreathPulse: (intensity = 0.26) => {
      triggerBreathPulseState(physics, intensity);
      if (!isPaused()) ensureLoop();
    },
    setMirrorCanvas: (cv) => {
      mirrorCanvas = cv || null;
      if (!dead && !externalPaused) render();
    },
    setPointer: (nx, ny) => {
      physics.pointerX = Math.max(-1, Math.min(1, Number(nx) || 0));
      physics.pointerY = Math.max(-1, Math.min(1, Number(ny) || 0));
      if (!isPaused()) ensureLoop();
    },
    getState: () => ({ ...physics, webglReady: lifeWarp.ready, paused: externalPaused }),
    canvas,
    lifeWarp,
    destroy,
  };
}
