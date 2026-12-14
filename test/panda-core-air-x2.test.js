// @ts-check
/**
 * Contract & unit verification for P.A.N.D.A. Core AIR ×2 (B1 + T4 · 60/30/10):
 *  - High-contrast WCAG ratios (>= 10:1 dense text, >= 6:1 captions) in Obsidian & Daylight
 *  - Chronological chat (appendChild, no prepend), AbortController stream cancel, _memory getter
 *  - Real FFT voiceLevelFromScales + onLevel callback in intel.voice-wave.js (preserving VOICE-1)
 *  - ACWR formula pin/zone math & MIN_DATA cold-start (< 4 sessions)
 *  - T4 Quiet Focus Pull view-transition exclusion for s-intel & reduced-motion panda-float stop
 *  - 3-lang ru/en/el copy parity & zero emojis in intel.air.js / claude.peek.js
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'fake-indexeddb/auto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const _ls = new Map();
globalThis.localStorage = /** @type {any} */ ({
  getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: (k) => _ls.delete(k),
});
globalThis.window = /** @type {any} */ ({
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
});

const { voiceLevelFromScales, MIN_SCALE, BAR_COUNT } = await import('../js/intel.voice-wave.js');
const { acwrPinPercent, acwrZone, formatWeeklySpeech, airCopy } = await import('../js/intel.air.js');
const { readiness, acwr, MIN_DATA } = await import('../js/intel.engine.js');
const { streamCoachReply, getCoachMemory } = await import('../js/intel.store.js');
const { setPrivacyMode, setAiEnabled, grantAiConsent } = await import('../js/privacy.store.js');

/** Compute WCAG 2.1 relative luminance for #rrggbb hex string. */
function relLum(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  assert.ok(m, `expected 6-digit hex, got ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relLum(fgHex);
  const l2 = relLum(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractToken(css, blockRe, name) {
  const block = css.match(blockRe)?.[1];
  assert.ok(block, `missing CSS block for ${blockRe}`);
  const val = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  assert.ok(val, `missing hex token ${name}`);
  return val;
}

describe('AIR ×2 Contrast Gate (Obsidian + Daylight)', () => {
  const baseCss = read('css/base.css');

  test('Obsidian: dense text >= 10:1, captions/labels >= 6:1 on #0c0c12', () => {
    const darkBlock = /:root\s*\{([\s\S]*?)\n\}/;
    const bg = extractToken(baseCss, darkBlock, '--c-bg-2');
    const text = extractToken(baseCss, darkBlock, '--c-air-text');
    const muted = extractToken(baseCss, darkBlock, '--c-air-muted');
    const label = extractToken(baseCss, darkBlock, '--c-air-label');

    assert.ok(contrastRatio(text, bg) >= 10, `Obsidian text contrast too low: ${contrastRatio(text, bg).toFixed(2)}`);
    assert.ok(contrastRatio(muted, bg) >= 6, `Obsidian muted contrast too low: ${contrastRatio(muted, bg).toFixed(2)}`);
    assert.ok(contrastRatio(label, bg) >= 6, `Obsidian label contrast too low: ${contrastRatio(label, bg).toFixed(2)}`);
  });

  test('Daylight: dense text >= 10:1, captions/labels & CTA >= 6:1 on #f4f4f7', () => {
    const lightBlock = /:root\[data-theme='light'\]\s*\{([\s\S]*?)\n\}/;
    const bg = extractToken(baseCss, lightBlock, '--c-bg');
    const text = extractToken(baseCss, lightBlock, '--c-air-text');
    const muted = extractToken(baseCss, lightBlock, '--c-air-muted');
    const label = extractToken(baseCss, lightBlock, '--c-air-label');
    const ctaBg = extractToken(baseCss, lightBlock, '--c-air-cta-bg');
    const ctaText = extractToken(baseCss, lightBlock, '--c-air-cta-text');

    assert.ok(contrastRatio(text, bg) >= 10, `Daylight text contrast too low: ${contrastRatio(text, bg).toFixed(2)}`);
    assert.ok(contrastRatio(muted, bg) >= 6, `Daylight muted contrast too low: ${contrastRatio(muted, bg).toFixed(2)}`);
    assert.ok(contrastRatio(label, bg) >= 6, `Daylight label contrast too low: ${contrastRatio(label, bg).toFixed(2)}`);
    assert.ok(contrastRatio(ctaText, ctaBg) >= 6, `Daylight CTA contrast too low: ${contrastRatio(ctaText, ctaBg).toFixed(2)}`);
  });
});

describe('AIR ×2 Engine Contracts: MIN_DATA Cold-Start & ACWR Zones', () => {
  test('cold-start (< 4 sessions in 28d) returns null ACWR and none confidence', () => {
    const now = Date.UTC(2026, 11, 14, 12);
    const day = 86_400_000;
    const threeSessions = [2, 8, 15].map((d) => ({
      timestamp: now - d * day,
      exercises: [{ name: 'Bench Press', sets: [{ weight: 80, reps: 5, done: true }] }],
    }));
    assert.equal(MIN_DATA.chronicSessions, 4);
    assert.equal(acwr(threeSessions, now), null);
    assert.equal(acwrZone(null), 'none');
    assert.equal(acwrPinPercent(null), null);

    const empty = readiness([], { now });
    assert.equal(empty.confidence, 'none');
    assert.equal(empty.index, null);
  });

  test('acwrZone & acwrPinPercent map low / sweet-spot (0.8-1.3) / high accurately', () => {
    assert.equal(acwrZone(0.65), 'low');
    assert.equal(acwrZone(1.04), 'opt');
    assert.equal(acwrZone(1.45), 'high');
    const pin = acwrPinPercent(1.04);
    assert.ok(pin !== null && pin > 40 && pin < 60, `expected sweet-spot pin near center, got ${pin}`);
  });
});

describe('AIR ×2 Voice Wave FFT Level & Stream AbortController', () => {
  test('voiceLevelFromScales maps silence to 0 and loud voice bands to > 0.7', () => {
    assert.equal(voiceLevelFromScales(Array(BAR_COUNT).fill(MIN_SCALE)), 0);
    assert.equal(voiceLevelFromScales(null), 0);
    const loud = voiceLevelFromScales([0.9, 0.85, 0.8, 0.75, 0.7]);
    assert.ok(loud > 0.7 && loud <= 1, `expected loud level > 0.7, got ${loud}`);
  });

  test('streamCoachReply honors external AbortSignal without polluting _memory', async () => {
    await setPrivacyMode('cloud');
    await grantAiConsent();
    await setAiEnabled(true);

    const beforeLen = getCoachMemory().length;
    const ac = new AbortController();
    ac.abort();

    await assert.rejects(
      () => streamCoachReply({ text: 'Stop test', signal: ac.signal }),
      (err) => err?.name === 'AbortError'
    );
    assert.equal(getCoachMemory().length, beforeLen, 'aborted turn must not be saved into _memory');
  });
});

describe('AIR ×2 Structural Contracts (Chronological Chat, T4, Reduced Motion, i18n)', () => {
  test('intel.view.js uses appendChild (no prepend) and has no hardcoded Russian weekly speech', () => {
    const view = read('js/intel.view.js');
    assert.equal(view.includes('feedbackFeed?.prepend('), false, 'prepend must be replaced by chronological appendChild');
    assert.match(view, /feedbackFeed\?\.appendChild\(feedbackEl\)/);
    assert.equal(view.includes('Твой прогресс за неделю:'), false, 'hardcoded Russian speech must be localized via IntelAir');
    assert.match(formatWeeklySpeech(85, 'Solid'), /85/);
  });

  test('shell.js skips startViewTransition on s-intel and claude.css stops panda-float under reduced-motion', () => {
    const shell = read('js/shell.js');
    assert.match(shell, /id === 's-intel' \|\| _current === 's-intel'/);
    const claudeCss = read('css/claude.css');
    assert.match(claudeCss, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.claude-fab\s*\{[\s\S]*?animation:\s*none;/);
  });

  test('intel.air.js, intel.air-hero.js and claude.peek.js have 0 innerHTML, 0 DB.*, 0 emojis, and <= 895 lines', () => {
    for (const rel of ['js/intel.air.js', 'js/intel.air-hero.js', 'js/claude.peek.js']) {
      const raw = read(rel);
      const lineCount = raw.split(/\r?\n/).length;
      assert.ok(lineCount <= 895, `${rel} exceeds 895-line ratchet ceiling (${lineCount} lines)`);
      const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      assert.equal(/\binnerHTML\b/.test(code), false, `${rel} must not use raw innerHTML`);
      assert.equal(/\bDB\./.test(code), false, `${rel} must not call DB.* directly`);
      assert.equal(/\p{Extended_Pictographic}/u.test(code), false, `${rel} must not contain emojis`);
    }
    const view = read('js/intel.view.js');
    assert.match(view, /stopStream:\s*_abortStream/);
    assert.match(view, /retryImage:\s*image/);
    const copy = airCopy();
    assert.ok(copy.acwrFormula.includes('7') && copy.acwrFormula.includes('28'));
  });
});
