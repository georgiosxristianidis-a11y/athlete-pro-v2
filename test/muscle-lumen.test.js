// @ts-check
/**
 * LUMEN-1 — MuscleLumen integration characterization & contract tests.
 * Verifies:
 *  1. Legacy Heatmap / MUSCLE_MAP / body-map.muscleZones remain intact (characterization).
 *  2. All 51 unique muscle strings in exercises-library.json map to valid 1..21 indices.
 *  3. 4-zone chest refinement (Incline / Decline / Fly) + Adductors / Abductors + Heatmap bridge.
 *  4. Feature flag 'muscle-lumen' defaults OFF, listed in LAB_FLAGS, localized in en/ru/el.
 *  5. Pre-baked anatomy assets exist and are excluded from SW precache (Variant A).
 *  6. mountMuscleLumen degrades cleanly via onFallback without throwing when DOM/WebGL2 is absent.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

globalThis.localStorage = /** @type {any} */ ({
  getItem: () => null,
  setItem() {},
  removeItem() {},
});

const read = (/** @type {string} */ p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { MUSCLE_MAP, COMPUTE_REST_HOURS } = await import('../js/claude.store.js');
const { muscleZones } = await import('../js/shared/body-map.js');
const { flag, LAB_FLAGS } = await import('../js/flags.js');
const {
  LUMEN_MUSCLES,
  LUMEN_BY_ID,
  LIBRARY_TO_LUMEN,
  HEATMAP_TO_LUMEN,
  ANATOMY_POLYGONS,
  heatmapToLumenWeights,
  exerciseToLumenWeights,
  lumenMuscleLabel,
} = await import('../js/shared/anatomy-adapter.js');
const { mountMuscleLumen, parseCssRgb01 } = await import('../js/shared/muscle-lumen.js');
const { collectAssets } = await import('../scripts/build-sw.mjs');

const library = JSON.parse(read('exercises-library.json')).exercises;

describe('Characterization: legacy muscle systems stay intact', () => {
  test('claude.store.js MUSCLE_MAP & 72h rest window snapshot', () => {
    assert.equal(COMPUTE_REST_HOURS, 72);
    assert.deepEqual(MUSCLE_MAP['Bench Press'], ['chest', 'front-delt', 'tricep']);
    assert.deepEqual(MUSCLE_MAP['Incline DB Press'], ['upper-chest', 'front-delt', 'tricep']);
    assert.deepEqual(MUSCLE_MAP.Deadlift, ['lower-back', 'glute', 'hamstring', 'trap', 'lat']);
    assert.deepEqual(MUSCLE_MAP.Squat, ['quad', 'glute', 'hamstring', 'lower-back']);
    assert.equal(Object.keys(MUSCLE_MAP).length, 21);
  });

  test('body-map.js muscleZones baseline mapping', () => {
    assert.deepEqual(
      muscleZones({ primaryMuscles: ['Pectoralis Major'], secondaryMuscles: ['Anterior Deltoid', 'Triceps'] }),
      { primary: ['chest'], secondary: ['front_deltoids', 'triceps'] }
    );
    assert.deepEqual(
      muscleZones({ primaryMuscles: ['Adductors'], secondaryMuscles: ['Gluteus Medius'] }),
      { primary: ['adductors'], secondary: ['gluteal'] }
    );
  });
});

describe('LUMEN-1: 21-zone adapter & 51-muscle library contract', () => {
  test('21 unique muscle indices 1..21 with polygons on front/back', () => {
    assert.equal(LUMEN_MUSCLES.length, 21);
    const polyIds = new Set([...Object.keys(ANATOMY_POLYGONS.front), ...Object.keys(ANATOMY_POLYGONS.back)]);
    const indices = new Set();
    for (const m of LUMEN_MUSCLES) {
      indices.add(m.index);
      assert.ok(polyIds.has(m.id), `missing polygon for ${m.id}`);
      assert.ok(lumenMuscleLabel(m.id, 'ru') && lumenMuscleLabel(m.id, 'en') && lumenMuscleLabel(m.id, 'el'));
    }
    assert.equal(indices.size, 21);
    for (let i = 1; i <= 21; i += 1) assert.ok(indices.has(i), `missing index ${i}`);
  });

  test('every muscle in exercises-library.json maps to valid 1..21 zones', () => {
    const muscles = new Set(
      library.flatMap((/** @type {any} */ e) => [...(e.primaryMuscles || []), ...(e.secondaryMuscles || [])]).map((/** @type {string} */ s) => s.toLowerCase())
    );
    assert.ok(muscles.size >= 50, `expected >=50 library muscles, got ${muscles.size}`);
    for (const m of muscles) {
      const mapped = LIBRARY_TO_LUMEN[m];
      assert.ok(mapped && mapped.length > 0, `unmapped library muscle: "${m}"`);
      for (const id of mapped) assert.ok(LUMEN_BY_ID[id], `invalid target zone "${id}" for "${m}"`);
    }
  });

  test('every legacy MUSCLE_MAP key maps through heatmapToLumenWeights', () => {
    const legacyKeys = new Set(Object.values(MUSCLE_MAP).flat());
    for (const k of legacyKeys) {
      assert.ok(HEATMAP_TO_LUMEN[k]?.length > 0, `unmapped Heatmap key: "${k}"`);
    }
    const w = heatmapToLumenWeights({ 'upper-chest': 0.8, lat: 0.9, glute: 0.6 });
    assert.equal(w.chest_upper, 0.8);
    assert.equal(w.lats, 0.9);
    assert.equal(w.glutes, 0.6);
    assert.equal(w.abductors, 0.6);
  });

  test('exerciseToLumenWeights refines 4-part chest angles & prefers back for pull lifts', () => {
    const incline = exerciseToLumenWeights('Incline DB Press', { primaryMuscles: ['Pectoralis Major'], secondaryMuscles: ['Anterior Deltoid'] });
    assert.equal(incline.weights.chest_upper, 1.0);
    assert.ok(incline.weights.chest_lower <= 0.25);
    assert.equal(incline.preferredView, 'front');

    const fly = exerciseToLumenWeights('Cable Fly', { primaryMuscles: ['Pectoralis Major'], secondaryMuscles: [] });
    assert.equal(fly.weights.chest_inner, 1.0);

    const dips = exerciseToLumenWeights('Chest Dip', { primaryMuscles: ['Pectoralis Major'], secondaryMuscles: ['Triceps'] });
    assert.equal(dips.weights.chest_lower, 1.0);

    const pull = exerciseToLumenWeights('Pull-Up', { primaryMuscles: ['Latissimus Dorsi'], secondaryMuscles: ['Biceps'] });
    assert.equal(pull.preferredView, 'back');
  });
});

describe('LUMEN-1: flag, locales, SW exclusion, and WebGL fallback', () => {
  test('flag muscle-lumen defaults OFF and is registered in LAB_FLAGS + ru/en/el', () => {
    assert.equal(flag('muscle-lumen'), false);
    assert.ok(LAB_FLAGS.includes('muscle-lumen'));
    const store = read('js/locale.store.js');
    const el = read('js/locale.el.js');
    assert.equal(store.split("'lab.muscle-lumen':").length - 1, 2);
    assert.equal(store.split("'lab.muscle-lumen_sub':").length - 1, 2);
    assert.ok(el.includes("'lab.muscle-lumen':"));
    assert.ok(el.includes("'lab.muscle-lumen_sub':"));
  });

  test('pre-baked WebP and SDF PNG atlases exist on disk and stay out of SW precache', () => {
    const files = [
      'assets/anatomy-atlas.webp',
      'assets/anatomy-sdf.png',
    ];
    for (const f of files) {
      assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), `missing pre-baked asset ${f}`);
    }
    const precached = new Set(collectAssets(new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')));
    for (const f of files) {
      assert.ok(!precached.has('/' + f), `${f} must stay runtime-cached, not in SW precache`);
    }
  });

  test('mountMuscleLumen degrades gracefully via onFallback when DOM/WebGL2 unavailable', async () => {
    let reason = '';
    const res = await mountMuscleLumen(/** @type {any} */ (null), {
      onFallback: (r) => { reason = r; },
    });
    assert.equal(res.ok, false);
    assert.equal(reason, 'no-dom');
    assert.doesNotThrow(() => res.destroy());

    const rgb = parseCssRgb01('rgb(255, 128, 0)');
    assert.equal(rgb[0], 1);
    assert.ok(Math.abs(rgb[1] - 128 / 255) < 0.001);
    assert.equal(rgb[2], 0);
  });
});
