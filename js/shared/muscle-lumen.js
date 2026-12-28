// @ts-check
/**
 * shared/muscle-lumen.js — Lazy 2.5D Neural-Lit WebGL2 Muscle Engine for Athlete Pro.
 *
 * Production hardening:
 *  - Pre-baked WebP renders + opaque RGB (SDF, Soft, Edge) textures -> 0ms runtime EDT
 *  - Event-driven on-demand rAF loop -> 0% GPU/battery drain once transitions settle
 *  - Single AbortController + MutationObserver(data-theme) -> zero listener/GPU leaks
 *  - webglcontextlost + try/catch -> automatic silent degradation to body-map.js SVG
 *  - Colors read strictly from Athlete Pro CSS tokens & js/shared/ppl-color.js (DS-1)
 */

import { pplColor, isPplType } from './ppl-color.js';
import { haptic } from './utils.js';
import { ensureCss } from './lazy-css.js';
import {
  LUMEN_MUSCLES,
  LUMEN_BY_ID,
  LUMEN_BY_INDEX,
  ANATOMY_POLYGONS,
  lumenMuscleLabel,
} from './anatomy-adapter.js';

const VERTEX_SRC = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](vec2(-1.0,-1.0), vec2(1.0,-1.0), vec2(-1.0,1.0), vec2(1.0,1.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAGMENT_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBodyAtlas; // 1024x768 side-by-side: [0..0.5] front, [0.5..1] back
uniform sampler2D uSdfAtlas;  // 1024x768 side-by-side opaque RGB: R=SDF, G=Soft, B=Edge
uniform sampler2D uIdFront;   // R8 NEAREST Muscle ID (0..21)
uniform sampler2D uIdBack;

uniform vec2 uCanvasSize;
uniform vec2 uImageSize;
uniform vec2 uPointer;
uniform vec3 uBgColor;
uniform vec3 uSilFill;
uniform vec3 uToneColor;
uniform vec3 uRecLow;
uniform vec3 uRecMid;
uniform vec3 uRecHigh;

uniform float uLightMode;
uniform float uSilhouette;
uniform float uMode;       // 0.0 activation, 1.0 recovery heatmap
uniform float uNeutral;    // 0.0 PPL tone (technique), 1.0 cool-steel studio sculpt (recovery AIR)
uniform float uViewMix;    // 0.0 front, 1.0 back
uniform float uHoveredId;
uniform float uSelectedId;
uniform float uIntensity[24];

vec2 mapCanvasToBodyUv(vec2 uv) {
  float ca = uCanvasSize.x / max(uCanvasSize.y, 1.0);
  float ia = uImageSize.x / max(uImageSize.y, 1.0);
  vec2 s = ca > ia ? vec2(ca / ia, 1.0) : vec2(1.0, ia / ca);
  return (uv - 0.5) * (s * 1.03) + 0.5;
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

void computeRelief(sampler2D tex, vec2 uv, vec2 px, out vec3 n, out float ridge, out float mc) {
  float tl = luma(textureLod(tex, uv + px * vec2(-1.0, -1.0), 0.0).rgb);
  float tc = luma(textureLod(tex, uv + px * vec2( 0.0, -1.0), 0.0).rgb);
  float tr = luma(textureLod(tex, uv + px * vec2( 1.0, -1.0), 0.0).rgb);
  float ml = luma(textureLod(tex, uv + px * vec2(-1.0,  0.0), 0.0).rgb);
  mc       = luma(textureLod(tex, uv, 0.0).rgb);
  float mr = luma(textureLod(tex, uv + px * vec2( 1.0,  0.0), 0.0).rgb);
  float bl = luma(textureLod(tex, uv + px * vec2(-1.0,  1.0), 0.0).rgb);
  float bc = luma(textureLod(tex, uv + px * vec2( 0.0,  1.0), 0.0).rgb);
  float br = luma(textureLod(tex, uv + px * vec2( 1.0,  1.0), 0.0).rgb);
  float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
  float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
  n = normalize(vec3(-gx * 2.4, -gy * 2.4, 0.55));
  ridge = clamp(length(vec2(gx, gy)) * 1.85, 0.0, 1.0);
}

vec3 highlightColor(float v) {
  vec3 rec = v < 0.55
    ? mix(uRecLow, uRecMid, smoothstep(0.15, 0.55, v))
    : mix(uRecMid, uRecHigh, smoothstep(0.55, 0.95, v));
  float darkSilBoost = uLightMode * uSilhouette;
  vec3 lt = mix(uToneColor, pow(clamp(uToneColor, 0.0, 1.0), vec3(0.72)) * 1.24, darkSilBoost * 0.85);
  vec3 lr = mix(rec, pow(clamp(rec, 0.0, 1.0), vec3(0.75)) * 1.22, darkSilBoost * 0.85);
  vec3 peak = mix(vec3(0.95, 1.0, 0.98), lt * 1.12, uLightMode * (1.0 - uSilhouette));
  vec3 act = mix(lt * mix(0.80, 1.04, uLightMode * (1.0 - uSilhouette)), mix(lt, peak, 0.22), smoothstep(0.35, 0.95, v));
  return mix(act, lr, uMode * 0.92);
}

vec4 shadeView(float halfOff, sampler2D idTex, vec2 uv) {
  vec2 aUv = vec2(halfOff + clamp(uv.x, 0.002, 0.998) * 0.5, uv.y);
  vec3 packed = textureLod(uSdfAtlas, aUv, 0.0).rgb;
  float sdf = packed.r;
  float softZone = packed.g;
  float zoneBorder = packed.b;
  float fw = max(fwidth(sdf), 0.0028);

  float bodyMask = smoothstep(0.5 - fw * 0.72, 0.5 + fw * 0.72, sdf);
  float strokeHalf = fw * mix(mix(0.90, 1.48, uSilhouette), mix(0.70, 1.05, uSilhouette), uNeutral);
  float outerRing = 1.0 - smoothstep(strokeHalf - fw * 0.65, strokeHalf + fw * 0.65, abs(sdf - (0.5 - fw * 0.22)));
  float inBounds = step(0.004, uv.x) * step(uv.x, 0.996) * step(0.004, uv.y) * step(uv.y, 0.996);
  bodyMask *= inBounds;
  outerRing *= inBounds;
  if (bodyMask <= 0.001 && outerRing <= 0.001) return vec4(0.0);

  vec2 px = vec2(1.5 / max(uImageSize.x * 2.0, 1.0), 1.5 / max(uImageSize.y, 1.0));
  vec3 raw = textureLod(uBodyAtlas, aUv, 0.0).rgb;
  vec3 normal;
  float ridge;
  float lum;
  computeRelief(uBodyAtlas, aUv, px, normal, ridge, lum);

  int mid = int(floor(textureLod(idTex, uv, 0.0).r * 255.0 + 0.5));
  float intensity = (mid > 0 && mid < 24) ? uIntensity[mid] : 0.0;
  float isHov = (mid > 0 && abs(float(mid) - uHoveredId) < 0.5) ? 1.0 : 0.0;
  float isSel = (mid > 0 && abs(float(mid) - uSelectedId) < 0.5) ? 1.0 : 0.0;

  vec3 lDir = normalize(vec3((uPointer.x - 0.5) * 1.8, (uPointer.y - 0.5) * 1.5, 0.85) - vec3(uv - 0.5, 0.0));
  float ndotl = max(dot(normal, lDir), 0.0);
  float spec = pow(max(dot(reflect(-lDir, normal), vec3(0.0, 0.0, 1.0)), 0.0), 18.0);

  vec3 sculptDarkPpl = mix(vec3(0.045, 0.050, 0.060), uBgColor + uToneColor * 0.06, 0.45) + raw * mix(vec3(0.24, 0.26, 0.29), vec3(0.22) + uToneColor * 0.14, 0.45) + uToneColor * ndotl * 0.10 + mix(vec3(0.22), uToneColor, 0.55) * spec * 0.34 + uToneColor * smoothstep(0.24, 0.78, ridge) * bodyMask * (0.28 + 0.16 * ndotl);
  vec3 sculptDarkNeu = vec3(0.052, 0.055, 0.066) + raw * vec3(0.24, 0.255, 0.285) + vec3(0.16, 0.175, 0.21) * ndotl * 0.26 + vec3(0.45, 0.48, 0.56) * spec * 0.28 + uToneColor * smoothstep(0.28, 0.80, ridge) * bodyMask * (0.14 + 0.10 * ndotl);
  vec3 sculptDark = mix(sculptDarkPpl, sculptDarkNeu, uNeutral);

  vec3 sculptLight = mix(vec3(0.38, 0.40, 0.46), vec3(0.88, 0.90, 0.94), pow(lum, 0.72)) * (0.88 + 0.18 * ndotl);
  sculptLight += vec3(0.07) * spec;
  sculptLight = mix(sculptLight, sculptLight * 0.82, smoothstep(0.26, 0.78, ridge) * bodyMask * 0.38);

  float groove = smoothstep(0.30, 0.82, ridge) * bodyMask;
  vec3 silDark = uSilFill + vec3(0.025, 0.028, 0.036) * lum + uToneColor * groove * mix(0.13, 0.08, uNeutral);
  vec3 silLight = uSilFill + vec3(0.055, 0.060, 0.072) * lum - vec3(0.04) * groove;

  vec3 base = mix(mix(sculptDark, sculptLight, uLightMode), mix(silDark, silLight, uLightMode), uSilhouette);

  float activeAmt = max(intensity, max(isHov * 0.32, isSel * 0.24 * uNeutral));
  if (activeAmt > 0.005 && mid > 0 && bodyMask > 0.05) {
    vec3 hl = highlightColor(max(intensity, mix(0.35, 0.22, uNeutral)));
    float sRelief = mix(0.36 + 1.14 * pow(lum, 0.80), 0.58 + 0.62 * pow(lum, 0.72), uLightMode);
    float shade = mix(sRelief, 0.82 + 0.28 * lum, uSilhouette);
    base = mix(base, hl * shade, clamp(mix(0.78, 0.92, uSilhouette) * activeAmt * softZone, 0.0, 0.96));
    float rBoost = mix(0.62, mix(0.14, 0.38, uSilhouette), uLightMode);
    base += hl * smoothstep(0.18, 0.74, ridge) * activeAmt * (1.0 + 0.30 * isSel) * rBoost * mix(1.0, 0.50, uSilhouette);
    float bStr = zoneBorder * (activeAmt * mix(0.60, 0.34, uLightMode * (1.0 - uSilhouette)) + isHov * 0.50 + isSel * 0.52);
    vec3 bCol = mix(hl, vec3(0.96, 1.0, 0.98), mix(0.35, 0.22, uLightMode * (1.0 - uSilhouette)));
    base = mix(base, bCol, clamp(bStr, 0.0, 0.88));
    base += hl * spec * activeAmt * 0.24 * (1.0 - uSilhouette) * (1.0 - uLightMode * 0.6);
  }

  float ringAlpha = outerRing * mix(mix(mix(0.22, 0.16, uLightMode), mix(0.90, 0.82, uLightMode), uSilhouette), mix(mix(0.20, 0.14, uLightMode), mix(0.42, 0.34, uLightMode), uSilhouette), uNeutral);
  vec3 ringCol = mix(mix(uToneColor * 1.08, mix(uToneColor * 0.88, mix(uSilFill * 0.65, uToneColor, 0.68), uSilhouette), uLightMode), mix(uToneColor * 0.92, uToneColor * 0.72, uLightMode), uNeutral);
  float alpha = clamp(max(bodyMask, ringAlpha), 0.0, 1.0);
  return vec4(mix(base, ringCol, clamp(ringAlpha / max(alpha, 0.001), 0.0, 1.0)), alpha);
}

void main() {
  float flipPhase = sin(uViewMix * 3.14159265);
  vec2 bodyUv = mapCanvasToBodyUv(vUv);
  bodyUv.x = (bodyUv.x - 0.5) / max(1.0 - flipPhase * 0.36, 0.32) + 0.5;

  vec3 bg = uBgColor;
  if (bodyUv.x < 0.0 || bodyUv.x > 1.0 || bodyUv.y < 0.0 || bodyUv.y > 1.0) {
    fragColor = vec4(bg, 1.0);
    return;
  }

  vec4 col;
  if (uViewMix <= 0.001) {
    col = shadeView(0.0, uIdFront, bodyUv);
  } else if (uViewMix >= 0.999) {
    col = shadeView(0.5, uIdBack, bodyUv);
  } else {
    vec4 f = shadeView(0.0, uIdFront, bodyUv);
    vec4 b = shadeView(0.5, uIdBack, bodyUv);
    col = mix(f, b, smoothstep(0.15, 0.85, uViewMix));
    float scan = exp(-pow((vUv.y - uViewMix) * 14.0, 2.0)) * flipPhase;
    col.rgb += uToneColor * scan * mix(0.42, 0.22, uLightMode) * col.a;
  }
  fragColor = vec4(mix(bg, col.rgb, col.a), 1.0);
}`;

const ID_W = 256;
const ID_H = 384;
const SIL_PREF_KEY = 'ap-muscle-lumen-sil';

/** @type {Promise<any>|null} Cached pre-baked textures + ID maps across opens */
let _assetsCache = null;

/** @param {string} cssVal @param {[number,number,number]} fb @returns {[number,number,number]} */
export function parseCssRgb01(cssVal, fb = [0.5, 0.5, 0.5]) {
  const s = String(cssVal || '').trim();
  let hex = null;
  if (/^#[0-9a-f]{6}$/i.test(s)) hex = s;
  else if (/^#[0-9a-f]{3}$/i.test(s)) hex = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  else {
    const m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    if (m) return [+m[1] / 255, +m[2] / 255, +m[3] / 255];
  }
  if (!hex) return fb;
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  ];
}

/**
 * Reads live Athlete Pro tokens from :root & ppl-color.js (zero duplicate PPL hexes).
 * @param {string} tone — 'push'|'pull'|'legs'|'neutral'|'accent'
 * @param {string} [bgToken] — '--c-bg-2' (card) or '--c-bg' (frameless full-bleed)
 */
function resolveThemeUniforms(tone, bgToken = '--c-bg-2') {
  const cs = getComputedStyle(document.documentElement);
  const read = (/** @type {string} */ v) => cs.getPropertyValue(v).trim();
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';

  const bgHex = read(bgToken) || read('--c-bg-2') || read('--c-bg');
  const silHex = isLight ? (read('--c-chrome-h') || read('--c-text-1')) : (read('--c-bg-3') || read('--c-bg'));
  const toneHex = tone === 'neutral' ? (read('--c-chrome') || read('--c-text-2'))
    : isPplType(tone) ? pplColor(tone) : (read('--c-accent') || pplColor('push'));

  return {
    isLight: isLight ? 1 : 0,
    bg: parseCssRgb01(bgHex, isLight ? [0.98, 0.98, 0.99] : [0.05, 0.05, 0.07]),
    silFill: parseCssRgb01(silHex, isLight ? [0.15, 0.15, 0.18] : [0.07, 0.07, 0.10]),
    tone: parseCssRgb01(toneHex, [0.4, 0.8, 0.6]),
    recLow: parseCssRgb01(pplColor('push'), [0.2, 0.8, 0.4]),
    recMid: parseCssRgb01(read('--c-amber'), [0.9, 0.7, 0.1]),
    recHigh: parseCssRgb01(read('--c-red'), [0.9, 0.3, 0.5]),
  };
}

/** @param {string} url @returns {Promise<HTMLImageElement>} */
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`asset load failed: ${url}`));
    img.src = url;
  });
}

/** Fast (<2ms) 256x384 R8 ID rasterizer for exact GPU lookup + CPU O(1) hit-picking. */
function buildIdBuffer(viewZones) {
  const c = document.createElement('canvas');
  c.width = ID_W;
  c.height = ID_H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return new Uint8Array(ID_W * ID_H);
  ctx.imageSmoothingEnabled = false;

  const idData = new Uint8Array(ID_W * ID_H);
  for (const [id, polys] of Object.entries(viewZones)) {
    const meta = LUMEN_BY_ID[id];
    if (!meta) continue;
    ctx.clearRect(0, 0, ID_W, ID_H);
    ctx.fillStyle = '#fff';
    for (const pts of polys) {
      const n = pts.length;
      if (n < 3) continue;
      ctx.beginPath();
      ctx.moveTo(((pts[n - 1][0] + pts[0][0]) * 0.5) * ID_W, ((pts[n - 1][1] + pts[0][1]) * 0.5) * ID_H);
      for (let i = 0; i < n; i += 1) {
        const cur = pts[i];
        const nxt = pts[(i + 1) % n];
        ctx.quadraticCurveTo(cur[0] * ID_W, cur[1] * ID_H, ((cur[0] + nxt[0]) * 0.5) * ID_W, ((cur[1] + nxt[1]) * 0.5) * ID_H);
      }
      ctx.closePath();
      ctx.fill();
    }
    const img = ctx.getImageData(0, 0, ID_W, ID_H).data;
    for (let i = 0, p = 3; i < idData.length; i += 1, p += 4) {
      if (img[p] >= 128) idData[i] = meta.index;
    }
  }
  return idData;
}

function loadSharedAssets() {
  if (_assetsCache) return _assetsCache;
  _assetsCache = Promise.all([
    loadImage('/assets/anatomy-atlas.webp'),
    loadImage('/assets/anatomy-sdf.png'),
  ])
    .then(([bodyAtlas, sdfAtlas]) => ({
      bodyAtlas,
      sdfAtlas,
      frontId: buildIdBuffer(ANATOMY_POLYGONS.front),
      backId: buildIdBuffer(ANATOMY_POLYGONS.back),
    }))
    .catch((err) => {
      _assetsCache = null;
      throw err;
    });
  return _assetsCache;
}

/** @param {WebGL2RenderingContext} gl @param {number} type @param {string} src */
function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  if (!s) throw new Error('createShader failed');
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`shader compile: ${log}`);
  }
  return s;
}

/** @param {WebGL2RenderingContext} gl @param {HTMLImageElement} img */
function uploadImgTex(gl, img) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  return t;
}

/** @param {WebGL2RenderingContext} gl @param {Uint8Array} data */
function uploadIdTex(gl, data) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ID_W, ID_H, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  return t;
}

/** @param {number[]} cur @param {number[]} tgt @param {number} rate */
function stepVec3(cur, tgt, rate) {
  let maxD = 0;
  for (let i = 0; i < 3; i += 1) {
    const d = Math.abs(tgt[i] - cur[i]);
    if (d > maxD) maxD = d;
    cur[i] += (tgt[i] - cur[i]) * rate;
  }
  return maxD;
}

function readSilPref(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch { /* ignore */ }
  return fallback;
}

/**
 * Mounts an interactive 2.5D MuscleLumen widget into `container`.
 * Never throws: on missing WebGL2, shader error, or asset error calls `onFallback` cleanly.
 *
 * @param {HTMLElement} container
 * @param {{
 *   weights?: Record<string, number>,
 *   mode?: 'activation'|'recovery',
 *   tone?: string,
 *   bgToken?: '--c-bg'|'--c-bg-2',
 *   prefKey?: string,
 *   frameless?: boolean,
 *   view?: 'front'|'back',
 *   silhouette?: boolean,
 *   compact?: boolean,
 *   lang?: 'ru'|'en'|'el',
 *   onSelect?: (info: { id: string, label: string, pct: number }|null) => void,
 *   onFallback?: (reason: string) => void
 * }} [opts]
 * @returns {Promise<{ ok: boolean, destroy: () => void, setWeights?: (raw: Record<string, number>, display?: Record<string, number>) => void, setSelected?: (id: string|null) => void, setView?: (v: 'front'|'back') => void, wake?: () => void }>}
 */
export async function mountMuscleLumen(container, opts = {}) {
  const fail = (/** @type {string} */ reason) => {
    if (typeof opts.onFallback === 'function') opts.onFallback(reason);
    return { ok: false, destroy() {} };
  };

  if (!container || typeof document === 'undefined') return fail('no-dom');

  await ensureCss('css/muscle-lumen.css');

  let assets;
  try {
    assets = await loadSharedAssets();
  } catch (err) {
    return fail(String(err));
  }

  if (container.isConnected === false) return { ok: false, destroy() {} };

  const lang = opts.lang || 'ru';
  const frameless = Boolean(opts.frameless);
  const wrap = document.createElement('div');
  wrap.className = `ml-widget${opts.compact ? ' is-compact' : ''}${frameless ? ' is-frameless' : ''}`;

  const stage = document.createElement('div');
  stage.className = 'ml-stage';

  const canvas = document.createElement('canvas');
  canvas.className = 'ml-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute(
    'aria-label',
    lang === 'ru'
      ? 'Карта мышц — свайп для поворота'
      : lang === 'el'
        ? 'Χάρτης μυών — σύρετε για περιστροφή'
        : 'Muscle map — swipe to rotate'
  );
  stage.appendChild(canvas);

  let gl;
  let program;
  let vao;
  let textures;
  try {
    gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'default' });
    if (!gl) return fail('no-webgl2');
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SRC);
    program = gl.createProgram();
    if (!program) return fail('no-program');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return fail('link-error');
    }
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    textures = {
      ba: uploadImgTex(gl, assets.bodyAtlas),
      sa: uploadImgTex(gl, assets.sdfAtlas),
      idf: uploadIdTex(gl, assets.frontId),
      idb: uploadIdTex(gl, assets.backId),
    };
  } catch (err) {
    return fail(String(err));
  }

  // Athlete Pro controls bar: standard (Front/Back + chip + Silhouette) or AIR frameless (Front|Back + 3D/Silhouette)
  const bar = document.createElement('div');
  bar.className = 'ml-bar';

  const flipBtn = document.createElement('button');
  flipBtn.type = 'button';
  flipBtn.className = 'ml-pill';

  const frontBtn = document.createElement('button');
  frontBtn.type = 'button';
  frontBtn.className = 'ml-seg-btn';
  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'ml-seg-btn';

  const silBtn = document.createElement('button');
  silBtn.type = 'button';
  silBtn.className = 'ml-pill';
  silBtn.setAttribute('role', 'switch');

  const chip = document.createElement('span');
  chip.className = 'ml-chip';

  if (frameless) {
    const seg = document.createElement('div');
    seg.className = 'ml-seg';
    seg.setAttribute('role', 'group');
    seg.append(frontBtn, backBtn);
    bar.append(seg, silBtn);
  } else {
    bar.append(flipBtn, chip, silBtn);
  }
  wrap.append(stage, bar);
  container.replaceChildren(wrap);

  const u = {
    ba: gl.getUniformLocation(program, 'uBodyAtlas'),
    sa: gl.getUniformLocation(program, 'uSdfAtlas'),
    idf: gl.getUniformLocation(program, 'uIdFront'),
    idb: gl.getUniformLocation(program, 'uIdBack'),
    cSize: gl.getUniformLocation(program, 'uCanvasSize'),
    iSize: gl.getUniformLocation(program, 'uImageSize'),
    ptr: gl.getUniformLocation(program, 'uPointer'),
    bg: gl.getUniformLocation(program, 'uBgColor'),
    sil: gl.getUniformLocation(program, 'uSilFill'),
    tone: gl.getUniformLocation(program, 'uToneColor'),
    rLow: gl.getUniformLocation(program, 'uRecLow'),
    rMid: gl.getUniformLocation(program, 'uRecMid'),
    rHigh: gl.getUniformLocation(program, 'uRecHigh'),
    light: gl.getUniformLocation(program, 'uLightMode'),
    silAmt: gl.getUniformLocation(program, 'uSilhouette'),
    mode: gl.getUniformLocation(program, 'uMode'),
    neutral: gl.getUniformLocation(program, 'uNeutral'),
    vMix: gl.getUniformLocation(program, 'uViewMix'),
    hov: gl.getUniformLocation(program, 'uHoveredId'),
    sel: gl.getUniformLocation(program, 'uSelectedId'),
    inten: gl.getUniformLocation(program, 'uIntensity'),
  };

  const prefKey = opts.prefKey || (opts.mode === 'recovery' && frameless ? 'ap-muscle-lumen-rec-sil' : SIL_PREF_KEY);
  let view = opts.view === 'back' ? 'back' : 'front';
  let silhouette = readSilPref(prefKey, opts.silhouette !== undefined ? Boolean(opts.silhouette) : true);
  let weights = { ...(opts.weights || {}) };
  let displayWeights = { ...weights };
  let hoveredIdx = 0;
  let selectedIdx = 0;
  let swipeOverride = /** @type {number|null} */ (null);

  const modeVal = opts.mode === 'recovery' ? 1 : 0;
  const toneKey = opts.tone || 'push';
  const neutralVal = toneKey === 'neutral' ? 1 : 0;
  const bgToken = opts.bgToken || (frameless ? '--c-bg' : '--c-bg-2');

  const curInt = new Float32Array(24);
  const tgtInt = new Float32Array(24);
  const syncWeightsToTarget = () => {
    tgtInt.fill(0);
    for (const m of LUMEN_MUSCLES) {
      tgtInt[m.index] = Math.max(0, Math.min(1, Number(displayWeights[m.id]) || 0));
    }
  };
  syncWeightsToTarget();
  curInt.set(tgtInt);

  let themeU = resolveThemeUniforms(toneKey, bgToken);
  const curBg = [...themeU.bg];
  const curSil = [...themeU.silFill];
  const curTone = [...themeU.tone];
  const curRL = [...themeU.recLow];
  const curRM = [...themeU.recMid];
  const curRH = [...themeU.recHigh];
  let curLight = themeU.isLight;
  let curSilAmt = silhouette ? 1 : 0;
  let curView = view === 'back' ? 1 : 0;
  let ptrX = 0.5;
  let ptrY = 0.35;
  let tgtPtrX = 0.5;
  let tgtPtrY = 0.35;

  let rafId = 0;
  let destroyed = false;
  let contextLost = false;
  const ac = new AbortController();

  const reducedMotion = () =>
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const updateLabels = () => {
    const fLbl = lang === 'ru' ? (frameless ? 'Фронт' : 'Спереди') : lang === 'el' ? 'Μπροστά' : 'Front';
    const bLbl = lang === 'ru' ? (frameless ? 'Спина' : 'Сзади') : lang === 'el' ? 'Πίσω' : 'Back';
    const sLbl = lang === 'ru' ? 'Силуэт' : lang === 'el' ? 'Σιλουέτα' : 'Silhouette';
    if (frameless) {
      frontBtn.textContent = fLbl;
      backBtn.textContent = bLbl;
      frontBtn.classList.toggle('is-on', view === 'front');
      backBtn.classList.toggle('is-on', view === 'back');
      frontBtn.setAttribute('aria-pressed', String(view === 'front'));
      backBtn.setAttribute('aria-pressed', String(view === 'back'));
      silBtn.textContent = silhouette ? sLbl : '3D';
      silBtn.setAttribute('aria-checked', String(silhouette));
      silBtn.classList.toggle('is-on', !silhouette);
      return;
    }
    flipBtn.textContent = view === 'back' ? `${bLbl} ⇄` : `${fLbl} ⇄`;
    silBtn.textContent = silhouette ? `${sLbl}` : '3D';
    silBtn.setAttribute('aria-checked', String(silhouette));
    silBtn.classList.toggle('is-on', silhouette);

    const focusIdx = hoveredIdx || selectedIdx;
    if (focusIdx && LUMEN_BY_INDEX[focusIdx]) {
      const m = LUMEN_BY_INDEX[focusIdx];
      const pct = Math.round((weights[m.id] || 0) * 100);
      chip.textContent = pct > 0 ? `${lumenMuscleLabel(m.id, lang)} · ${pct}%` : lumenMuscleLabel(m.id, lang);
    } else {
      chip.textContent = lang === 'ru' ? 'Свайп ⇄' : lang === 'el' ? 'Σύρετε ⇄' : 'Swipe ⇄';
    }
  };

  function wake() {
    if (destroyed || contextLost || rafId || document.visibilityState === 'hidden') return;
    rafId = requestAnimationFrame(drawFrame);
  }

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      return true;
    }
    return false;
  }

  function drawFrame() {
    rafId = 0;
    if (destroyed || contextLost || document.visibilityState === 'hidden') return;
    resizeCanvas();

    const rate = reducedMotion() ? 1.0 : 0.20;
    let delta = 0;
    delta = Math.max(delta, stepVec3(curBg, themeU.bg, rate));
    delta = Math.max(delta, stepVec3(curSil, themeU.silFill, rate));
    delta = Math.max(delta, stepVec3(curTone, themeU.tone, rate));
    delta = Math.max(delta, stepVec3(curRL, themeU.recLow, rate));
    delta = Math.max(delta, stepVec3(curRM, themeU.recMid, rate));
    delta = Math.max(delta, stepVec3(curRH, themeU.recHigh, rate));

    const tgtLight = themeU.isLight;
    const tgtSilAmt = silhouette ? 1 : 0;
    const tgtView = swipeOverride !== null ? swipeOverride : (view === 'back' ? 1 : 0);
    const vRate = swipeOverride !== null ? 0.5 : rate;

    delta = Math.max(delta, Math.abs(tgtLight - curLight), Math.abs(tgtSilAmt - curSilAmt), Math.abs(tgtView - curView));
    curLight += (tgtLight - curLight) * rate;
    curSilAmt += (tgtSilAmt - curSilAmt) * rate;
    curView += (tgtView - curView) * vRate;

    delta = Math.max(delta, Math.abs(tgtPtrX - ptrX), Math.abs(tgtPtrY - ptrY));
    ptrX += (tgtPtrX - ptrX) * rate;
    ptrY += (tgtPtrY - ptrY) * rate;

    for (let i = 1; i <= 21; i += 1) {
      const d = Math.abs(tgtInt[i] - curInt[i]);
      if (d > delta) delta = d;
      curInt[i] += (tgtInt[i] - curInt[i]) * rate;
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textures.ba); gl.uniform1i(u.ba, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures.sa); gl.uniform1i(u.sa, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, textures.idf); gl.uniform1i(u.idf, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, textures.idb); gl.uniform1i(u.idb, 3);

    gl.uniform2f(u.cSize, canvas.width, canvas.height);
    gl.uniform2f(u.iSize, 512, 768);
    gl.uniform2f(u.ptr, ptrX, ptrY);
    gl.uniform3fv(u.bg, curBg);
    gl.uniform3fv(u.sil, curSil);
    gl.uniform3fv(u.tone, curTone);
    gl.uniform3fv(u.rLow, curRL);
    gl.uniform3fv(u.rMid, curRM);
    gl.uniform3fv(u.rHigh, curRH);
    gl.uniform1f(u.light, curLight);
    gl.uniform1f(u.silAmt, curSilAmt);
    gl.uniform1f(u.mode, modeVal);
    gl.uniform1f(u.neutral, neutralVal);
    gl.uniform1f(u.vMix, curView);
    gl.uniform1f(u.hov, hoveredIdx);
    gl.uniform1f(u.sel, selectedIdx);
    gl.uniform1fv(u.inten, curInt);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // On-demand rAF: stop scheduling once settled (0% idle GPU/battery)
    if (delta > 0.0015 || swipeOverride !== null) {
      rafId = requestAnimationFrame(drawFrame);
    }
  }

  function pickAt(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return 0;
    const nx = (clientX - r.left) / r.width;
    const ny = (clientY - r.top) / r.height;
    tgtPtrX = nx;
    tgtPtrY = ny;

    const ca = r.width / r.height;
    const ia = 512 / 768;
    const sx = (ca > ia ? ca / ia : 1) * 1.03;
    const sy = (ca > ia ? 1 : ia / ca) * 1.03;
    const ux = (nx - 0.5) * sx + 0.5;
    const uy = (ny - 0.5) * sy + 0.5;
    if (ux < 0 || ux > 1 || uy < 0 || uy > 1) return 0;
    const buf = view === 'back' ? assets.backId : assets.frontId;
    const ix = Math.min(ID_W - 1, Math.max(0, Math.floor(ux * ID_W)));
    const iy = Math.min(ID_H - 1, Math.max(0, Math.floor(uy * ID_H)));
    return buf[iy * ID_W + ix] || 0;
  }

  // Gesture state: short tap selects muscle; horizontal drag scrubs Front <-> Back
  const g = { active: false, id: -1, sx: 0, sy: 0, t0: 0, swiping: false, startMix: 0 };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    g.active = true;
    g.id = e.pointerId;
    g.sx = e.clientX;
    g.sy = e.clientY;
    g.t0 = performance.now();
    g.swiping = false;
    g.startMix = view === 'back' ? 1 : 0;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }, { signal: ac.signal });

  canvas.addEventListener('pointermove', (e) => {
    if (g.active && e.pointerId === g.id) {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (!g.swiping && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.1) {
        g.swiping = true;
        hoveredIdx = 0;
      }
      if (g.swiping) {
        const span = Math.max(140, Math.min(canvas.clientWidth * 0.55, 240));
        const p = Math.min(1, Math.abs(dx) / span);
        swipeOverride = g.startMix === 0 ? p : 1 - p;
        wake();
        return;
      }
    }
    const hit = pickAt(e.clientX, e.clientY);
    if (hit !== hoveredIdx) {
      hoveredIdx = hit;
      updateLabels();
    }
    wake();
  }, { signal: ac.signal });

  const endGesture = (/** @type {PointerEvent} */ e, cancelled) => {
    if (!g.active || e.pointerId !== g.id) return;
    const swiping = g.swiping;
    const dx = e.clientX - g.sx;
    const vel = Math.abs(dx) / Math.max(1, performance.now() - g.t0);
    g.active = false;
    g.swiping = false;
    swipeOverride = null;

    if (!cancelled && swiping) {
      const threshold = Math.max(40, Math.min(canvas.clientWidth * 0.22, 100));
      if (Math.abs(dx) >= threshold || vel >= 0.35) {
        view = view === 'back' ? 'front' : 'back';
        haptic(8);
        updateLabels();
      }
      wake();
      return;
    }

    // Увели палец по вертикали (прокрутка или свайп шторки) — это не тап по мышце.
    if (!cancelled && Math.hypot(dx, e.clientY - g.sy) < 10) {
      const hit = pickAt(e.clientX, e.clientY);
      if (hit > 0 && LUMEN_BY_INDEX[hit]) {
        selectedIdx = selectedIdx === hit ? 0 : hit;
        haptic(6);
        updateLabels();
        const m = LUMEN_BY_INDEX[hit];
        if (typeof opts.onSelect === 'function') {
          opts.onSelect(
            selectedIdx
              ? { id: m.id, label: lumenMuscleLabel(m.id, lang), pct: Math.round((weights[m.id] || 0) * 100) }
              : null
          );
        }
        wake();
      }
    }
  };

  canvas.addEventListener('pointerup', (e) => endGesture(e, false), { signal: ac.signal });
  canvas.addEventListener('pointercancel', (e) => endGesture(e, true), { signal: ac.signal });
  canvas.addEventListener('pointerleave', () => {
    if (g.active) return;
    hoveredIdx = 0;
    tgtPtrX = 0.5;
    tgtPtrY = 0.35;
    updateLabels();
    wake();
  }, { signal: ac.signal });

  // WebGL context loss -> silent SVG fallback (never breaks user UI)
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    cancelAnimationFrame(rafId);
    rafId = 0;
    if (typeof opts.onFallback === 'function') opts.onFallback('context-lost');
  }, { signal: ac.signal });

  const setSide = (/** @type {'front'|'back'} */ next) => {
    if (view === next) return;
    view = next;
    haptic(8);
    updateLabels();
    wake();
  };
  flipBtn.addEventListener('click', () => setSide(view === 'back' ? 'front' : 'back'), { signal: ac.signal });
  frontBtn.addEventListener('click', () => setSide('front'), { signal: ac.signal });
  backBtn.addEventListener('click', () => setSide('back'), { signal: ac.signal });

  silBtn.addEventListener('click', () => {
    silhouette = !silhouette;
    try { localStorage.setItem(prefKey, silhouette ? '1' : '0'); } catch { /* ignore */ }
    haptic(8); updateLabels(); wake();
  }, { signal: ac.signal });

  const themeObs = new MutationObserver(() => {
    themeU = resolveThemeUniforms(toneKey, bgToken);
    if (frameless) {
      curBg[0] = themeU.bg[0]; curBg[1] = themeU.bg[1]; curBg[2] = themeU.bg[2];
      curLight = themeU.isLight;
    }
    wake();
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const resizeObs = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => wake())
    : null;
  if (resizeObs) resizeObs.observe(canvas);

  updateLabels();
  wake();

  return {
    ok: true,
    setWeights(nextRaw, nextDisplay = nextRaw) {
      weights = { ...(nextRaw || {}) };
      displayWeights = { ...(nextDisplay || {}) };
      syncWeightsToTarget();
      updateLabels();
      wake();
    },
    setSelected(id) {
      const m = id ? LUMEN_BY_ID[id] : null;
      selectedIdx = m ? m.index : 0;
      if (m && !m.views.includes(view)) view = m.views[0];
      updateLabels();
      wake();
    },
    setView(nextView) {
      if (nextView !== 'front' && nextView !== 'back') return;
      view = nextView;
      updateLabels();
      wake();
    },
    wake,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(rafId);
      rafId = 0;
      ac.abort();
      themeObs.disconnect();
      if (resizeObs) resizeObs.disconnect();
      if (!contextLost) {
        gl.deleteTexture(textures.ba);
        gl.deleteTexture(textures.sa);
        gl.deleteTexture(textures.idf);
        gl.deleteTexture(textures.idb);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(program);
      }
    },
  };
}
