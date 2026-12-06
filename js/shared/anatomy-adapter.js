// @ts-check
/**
 * shared/anatomy-adapter.js — Pure 21-zone anatomical taxonomy & data adapter for MuscleLumen.
 * Zero DOM, zero WebGL, zero DB imports.
 * Bridges:
 *  - All 51 muscle strings in exercises-library.json -> 21 granular MuscleLumen zones
 *  - Legacy Heatmap.compute() scores (js/claude.store.js) -> 21 zones (read-only, legacy untouched)
 *  - Normalized bilateral zone polygons -> fast CPU ID-map & O(1) pointer hit-picking
 */

/**
 * @typedef {{
 *   id: string,
 *   index: number,
 *   ru: string,
 *   en: string,
 *   el: string,
 *   views: readonly ('front'|'back')[]
 * }} LumenMuscle
 */

/** @type {readonly LumenMuscle[]} */
export const LUMEN_MUSCLES = Object.freeze([
  { id: 'chest_upper', index: 1, ru: 'Верх груди', en: 'Upper Chest', el: 'Άνω στήθος', views: ['front'] },
  { id: 'chest_mid', index: 2, ru: 'Середина груди', en: 'Mid Chest', el: 'Μέσο στήθος', views: ['front'] },
  { id: 'chest_lower', index: 3, ru: 'Низ груди', en: 'Lower Chest', el: 'Κάτω στήθος', views: ['front'] },
  { id: 'chest_inner', index: 4, ru: 'Внутренняя грудь', en: 'Inner Chest', el: 'Έσω στήθος', views: ['front'] },
  { id: 'front_delts', index: 5, ru: 'Передняя дельта', en: 'Front Delts', el: 'Πρόσθιος δελτοειδής', views: ['front'] },
  { id: 'side_delts', index: 6, ru: 'Средняя дельта', en: 'Side Delts', el: 'Μέσος δελτοειδής', views: ['front', 'back'] },
  { id: 'rear_delts', index: 7, ru: 'Задняя дельта', en: 'Rear Delts', el: 'Οπίσθιος δελτοειδής', views: ['back'] },
  { id: 'biceps', index: 8, ru: 'Бицепс', en: 'Biceps', el: 'Δικέφαλος', views: ['front'] },
  { id: 'triceps', index: 9, ru: 'Трицепс', en: 'Triceps', el: 'Τρικέφαλος', views: ['back'] },
  { id: 'forearms', index: 10, ru: 'Предплечья', en: 'Forearms', el: 'Πήχεις', views: ['front', 'back'] },
  { id: 'abs', index: 11, ru: 'Пресс', en: 'Abs', el: 'Κοιλιακοί', views: ['front'] },
  { id: 'obliques', index: 12, ru: 'Косые', en: 'Obliques', el: 'Πλάγιοι', views: ['front'] },
  { id: 'traps', index: 13, ru: 'Трапеция', en: 'Traps', el: 'Τραπεζοειδής', views: ['front', 'back'] },
  { id: 'lats', index: 14, ru: 'Широчайшие', en: 'Lats', el: 'Πλατύς ραχιαίος', views: ['back'] },
  { id: 'lower_back', index: 15, ru: 'Поясница', en: 'Lower Back', el: 'Οσφύς', views: ['back'] },
  { id: 'glutes', index: 16, ru: 'Ягодицы', en: 'Glutes', el: 'Γλουτοί', views: ['back'] },
  { id: 'abductors', index: 17, ru: 'Отводящие бедра', en: 'Abductors', el: 'Απαγωγοί', views: ['front', 'back'] },
  { id: 'adductors', index: 18, ru: 'Приводящие бедра', en: 'Adductors', el: 'Προσαγωγοί', views: ['front', 'back'] },
  { id: 'quads', index: 19, ru: 'Квадрицепс', en: 'Quads', el: 'Τετρακέφαλος', views: ['front'] },
  { id: 'hamstrings', index: 20, ru: 'Бицепс бедра', en: 'Hamstrings', el: 'Οπίσθιοι μηριαίοι', views: ['back'] },
  { id: 'calves', index: 21, ru: 'Икры', en: 'Calves', el: 'Γάμπες', views: ['front', 'back'] },
]);

/** @type {Readonly<Record<string, LumenMuscle>>} */
export const LUMEN_BY_ID = Object.freeze(
  Object.fromEntries(LUMEN_MUSCLES.map((m) => [m.id, m]))
);

/** @type {Readonly<Record<number, LumenMuscle>>} */
export const LUMEN_BY_INDEX = Object.freeze(
  Object.fromEntries(LUMEN_MUSCLES.map((m) => [m.index, m]))
);

/**
 * Every muscle string present in exercises-library.json (51 unique names) -> 21-zone IDs.
 * Guarded by test/muscle-lumen.test.js so a new library muscle cannot silently drop.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const LIBRARY_TO_LUMEN = Object.freeze({
  'pectoralis major': ['chest_mid', 'chest_upper', 'chest_lower'],
  'pectoralis major (clavicular)': ['chest_upper', 'chest_inner'],
  'pectoralis major (sternal)': ['chest_mid', 'chest_inner'],
  'upper chest': ['chest_upper'],
  chest: ['chest_mid', 'chest_upper', 'chest_lower'],
  'anterior deltoid': ['front_delts'],
  'lateral deltoid': ['side_delts'],
  'rear deltoid': ['rear_delts'],
  deltoids: ['front_delts', 'side_delts', 'rear_delts'],
  shoulders: ['front_delts', 'side_delts', 'rear_delts'],
  'rotator cuff': ['rear_delts'],
  'external rotators': ['rear_delts'],
  biceps: ['biceps'],
  'biceps brachii': ['biceps'],
  'biceps brachii (long head)': ['biceps'],
  'biceps brachii (short head)': ['biceps'],
  brachialis: ['biceps'],
  triceps: ['triceps'],
  'triceps (long head)': ['triceps'],
  brachioradialis: ['forearms'],
  forearms: ['forearms'],
  'wrist flexors': ['forearms'],
  'wrist extensors': ['forearms'],
  core: ['abs', 'obliques'],
  'rectus abdominis': ['abs'],
  'rectus abdominis (lower)': ['abs'],
  'transverse abdominis': ['abs'],
  obliques: ['obliques'],
  'serratus anterior': ['obliques'],
  trapezius: ['traps'],
  'upper trapezius': ['traps'],
  'middle trapezius': ['traps'],
  'lower trapezius': ['traps'],
  'levator scapulae': ['traps'],
  'latissimus dorsi': ['lats'],
  rhomboids: ['traps', 'lats'],
  'teres major': ['lats'],
  'upper back': ['traps', 'lats'],
  'erector spinae': ['lower_back'],
  'gluteus maximus': ['glutes'],
  'gluteus medius': ['abductors'],
  'gluteus minimus': ['abductors'],
  'tensor fasciae latae': ['abductors'],
  piriformis: ['glutes', 'abductors'],
  adductors: ['adductors'],
  quadriceps: ['quads'],
  'hip flexors': ['quads'],
  hamstrings: ['hamstrings'],
  calves: ['calves'],
  gastrocnemius: ['calves'],
  soleus: ['calves'],
  legs: ['quads', 'hamstrings', 'glutes', 'calves'],
});

/**
 * Legacy Heatmap.compute() keys (js/claude.store.js) -> 21-zone IDs.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const HEATMAP_TO_LUMEN = Object.freeze({
  chest: ['chest_mid', 'chest_lower', 'chest_inner'],
  'upper-chest': ['chest_upper', 'chest_inner'],
  'front-delt': ['front_delts'],
  'mid-delt': ['side_delts'],
  'rear-delt': ['rear_delts'],
  rotator: ['rear_delts'],
  tricep: ['triceps'],
  bicep: ['biceps'],
  brachialis: ['biceps', 'forearms'],
  lat: ['lats'],
  trap: ['traps'],
  'upper-trap': ['traps'],
  'mid-trap': ['traps'],
  'lower-back': ['lower_back'],
  quad: ['quads'],
  hamstring: ['hamstrings'],
  glute: ['glutes', 'abductors'],
  calf: ['calves'],
});

/**
 * Legacy body-map.js zone keys -> 21-zone IDs (used when only resolved HINT-1 zones are passed).
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const BODYMAP_TO_LUMEN = Object.freeze({
  chest: ['chest_mid', 'chest_upper', 'chest_lower'],
  abs: ['abs'],
  obliques: ['obliques'],
  biceps: ['biceps'],
  triceps: ['triceps'],
  forearm: ['forearms'],
  front_deltoids: ['front_delts', 'side_delts'],
  back_deltoids: ['rear_delts', 'side_delts'],
  trapezius: ['traps'],
  upper_back: ['lats'],
  lower_back: ['lower_back'],
  gluteal: ['glutes'],
  adductors: ['adductors'],
  quadriceps: ['quads'],
  hamstring: ['hamstrings'],
  calves: ['calves'],
  soleus: ['calves'],
});

/** @param {number} v */
function clamp01(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

/**
 * Converts Heatmap.compute() output (`{ chest: 0.7, lat: 0.9, ... }`) into 21-zone weights.
 * @param {Record<string, number>|null|undefined} scores
 * @returns {Record<string, number>}
 */
export function heatmapToLumenWeights(scores) {
  /** @type {Record<string, number>} */
  const out = {};
  if (!scores || typeof scores !== 'object') return out;
  for (const [key, raw] of Object.entries(scores)) {
    const val = clamp01(raw);
    if (val <= 0) continue;
    const targets = HEATMAP_TO_LUMEN[key] || (LUMEN_BY_ID[key] ? [key] : []);
    for (const id of targets) {
      out[id] = Math.max(out[id] || 0, val);
    }
  }
  return out;
}

/**
 * Converts an exercise (name + optional library entry + optional legacy HINT-1 zones)
 * into 21-zone activation weights (`primary = 1.0`, `secondary = 0.42`) and preferred view.
 * Refines chest sub-zones by movement angle (Incline / Decline / Dip / Fly / Squeeze).
 * @param {string} exerciseName
 * @param {{ primaryMuscles?: string[], secondaryMuscles?: string[] }|null|undefined} libEntry
 * @param {{ primary?: string[], secondary?: string[] }|null|undefined} [fallbackZones]
 * @returns {{ weights: Record<string, number>, preferredView: 'front'|'back' }}
 */
export function exerciseToLumenWeights(exerciseName, libEntry, fallbackZones) {
  /** @type {Record<string, number>} */
  const weights = {};
  const name = String(exerciseName || '').toLowerCase();

  const applyList = (/** @type {string[]|undefined} */ list, /** @type {Record<string, readonly string[]>} */ dict, w) => {
    for (const raw of list || []) {
      const ids = dict[String(raw).toLowerCase()] || [];
      for (const id of ids) {
        weights[id] = Math.max(weights[id] || 0, w);
      }
    }
  };

  if (libEntry && ((libEntry.primaryMuscles?.length || 0) > 0 || (libEntry.secondaryMuscles?.length || 0) > 0)) {
    applyList(libEntry.primaryMuscles, LIBRARY_TO_LUMEN, 1.0);
    applyList(libEntry.secondaryMuscles, LIBRARY_TO_LUMEN, 0.42);
  } else if (fallbackZones) {
    applyList(fallbackZones.primary, BODYMAP_TO_LUMEN, 1.0);
    applyList(fallbackZones.secondary, BODYMAP_TO_LUMEN, 0.42);
  }

  // Refine 4-part chest angles when chest is engaged
  const hasChest = (weights.chest_upper || 0) + (weights.chest_mid || 0) + (weights.chest_lower || 0) > 0;
  if (hasChest) {
    if (/\b(incline|наклон)\b/i.test(name)) {
      weights.chest_upper = Math.max(weights.chest_upper || 0, 1.0);
      if (weights.chest_lower) weights.chest_lower = Math.min(weights.chest_lower, 0.25);
      weights.chest_inner = Math.max(weights.chest_inner || 0, 0.48);
    } else if (/\b(decline|dip|брусь|обратн.*наклон)\b/i.test(name)) {
      weights.chest_lower = Math.max(weights.chest_lower || 0, 1.0);
      if (weights.chest_upper) weights.chest_upper = Math.min(weights.chest_upper, 0.25);
    } else if (/\b(fly|crossover|pec\s*deck|сведен|кроссовер|бабочк|squeeze)\b/i.test(name)) {
      weights.chest_inner = Math.max(weights.chest_inner || 0, 1.0);
      weights.chest_mid = Math.max(weights.chest_mid || 0, 0.82);
    }
  }

  // Determine preferred initial view by weighted front vs back visibility
  let frontScore = 0;
  let backScore = 0;
  for (const [id, w] of Object.entries(weights)) {
    const meta = LUMEN_BY_ID[id];
    if (!meta) continue;
    if (meta.views.includes('front')) frontScore += w;
    if (meta.views.includes('back')) backScore += w;
  }
  const preferredView = backScore > frontScore * 1.05 ? 'back' : 'front';

  return { weights, preferredView };
}

/** @param {Array<[number, number]>} pts */
function mirrorX(pts) {
  return pts.map(([x, y]) => /** @type {[number, number]} */ ([1 - x, y]));
}

/** @param {Array<[number, number]>} pts */
function bi(pts) {
  return [pts, mirrorX(pts)];
}

/**
 * Compact normalized [0..1] anatomical zone polygons matching pre-baked anatomy-sdf-*.png.
 * Used at runtime strictly for fast (<2ms) 256x384 R8 ID-map & O(1) CPU pick buffer.
 */
export const ANATOMY_POLYGONS = Object.freeze({
  front: {
    traps: bi([[0.448, 0.155], [0.484, 0.165], [0.470, 0.197], [0.370, 0.199], [0.412, 0.175]]),
    side_delts: bi([[0.312, 0.196], [0.352, 0.194], [0.342, 0.268], [0.296, 0.264], [0.295, 0.226]]),
    front_delts: bi([[0.346, 0.194], [0.382, 0.203], [0.370, 0.266], [0.332, 0.266], [0.330, 0.224]]),
    chest_upper: bi([[0.376, 0.200], [0.478, 0.207], [0.472, 0.236], [0.362, 0.228], [0.366, 0.208]]),
    chest_mid: bi([[0.362, 0.228], [0.472, 0.236], [0.470, 0.268], [0.368, 0.264], [0.358, 0.246]]),
    chest_lower: bi([[0.370, 0.264], [0.472, 0.268], [0.486, 0.289], [0.424, 0.294], [0.376, 0.280]]),
    chest_inner: bi([[0.474, 0.212], [0.496, 0.218], [0.496, 0.284], [0.472, 0.282], [0.466, 0.248]]),
    biceps: bi([[0.290, 0.266], [0.354, 0.270], [0.318, 0.364], [0.258, 0.352]]),
    forearms: bi([[0.254, 0.356], [0.312, 0.368], [0.222, 0.478], [0.174, 0.464]]),
    abs: [[[0.434, 0.295], [0.566, 0.295], [0.562, 0.430], [0.500, 0.438], [0.438, 0.430]]],
    obliques: bi([[0.368, 0.288], [0.434, 0.296], [0.436, 0.426], [0.388, 0.420], [0.374, 0.352]]),
    abductors: bi([[0.356, 0.448], [0.394, 0.456], [0.392, 0.548], [0.350, 0.542], [0.348, 0.496]]),
    quads: bi([[0.354, 0.546], [0.454, 0.550], [0.456, 0.692], [0.376, 0.692], [0.352, 0.618]]),
    adductors: bi([[0.452, 0.546], [0.493, 0.550], [0.478, 0.654], [0.446, 0.630]]),
    calves: bi([[0.364, 0.714], [0.448, 0.714], [0.432, 0.876], [0.374, 0.876], [0.352, 0.788]]),
  },
  back: {
    traps: [[[0.442, 0.154], [0.558, 0.154], [0.618, 0.204], [0.578, 0.278], [0.500, 0.346], [0.422, 0.278], [0.382, 0.204]]],
    side_delts: bi([[0.300, 0.200], [0.334, 0.196], [0.326, 0.264], [0.290, 0.258], [0.292, 0.226]]),
    rear_delts: bi([[0.328, 0.198], [0.384, 0.202], [0.378, 0.264], [0.320, 0.264]]),
    lats: bi([[0.362, 0.264], [0.438, 0.282], [0.482, 0.350], [0.454, 0.398], [0.388, 0.388], [0.364, 0.322]]),
    lower_back: [[[0.418, 0.354], [0.582, 0.354], [0.604, 0.430], [0.396, 0.430]]],
    triceps: bi([[0.288, 0.264], [0.354, 0.268], [0.316, 0.368], [0.254, 0.356]]),
    forearms: bi([[0.250, 0.360], [0.308, 0.372], [0.228, 0.482], [0.186, 0.470]]),
    abductors: bi([[0.352, 0.436], [0.390, 0.442], [0.386, 0.532], [0.350, 0.526], [0.348, 0.480]]),
    glutes: bi([[0.388, 0.440], [0.496, 0.444], [0.494, 0.546], [0.386, 0.540]]),
    hamstrings: bi([[0.358, 0.548], [0.454, 0.552], [0.454, 0.696], [0.376, 0.696], [0.356, 0.620]]),
    adductors: bi([[0.452, 0.550], [0.493, 0.552], [0.478, 0.654], [0.446, 0.630]]),
    calves: bi([[0.364, 0.714], [0.448, 0.714], [0.434, 0.878], [0.376, 0.878], [0.354, 0.790]]),
  },
});

/**
 * Localized label for a 21-zone muscle ID.
 * @param {string} id
 * @param {'ru'|'en'|'el'} lang
 */
export function lumenMuscleLabel(id, lang = 'en') {
  const m = LUMEN_BY_ID[id];
  if (!m) return id;
  return m[lang] || m.en;
}

/**
 * Single authoritative ru/en/el dictionary for all legacy Heatmap.compute() / MUSCLE_MAP keys.
 * @type {Readonly<Record<string, readonly [string, string, string]>>}
 */
export const HEATMAP_LABELS = Object.freeze({
  chest: ['Грудь', 'Chest', 'Στήθος'],
  'upper-chest': ['Верх груди', 'Upper chest', 'Άνω στήθος'],
  'front-delt': ['Передняя дельта', 'Front delt', 'Πρόσθιος δελτοειδής'],
  'mid-delt': ['Средняя дельта', 'Side delt', 'Μέσος δελτοειδής'],
  'rear-delt': ['Задняя дельта', 'Rear delt', 'Οπίσθιος δελτοειδής'],
  rotator: ['Ротаторы', 'Rotator cuff', 'Στροφικό πέταλο'],
  tricep: ['Трицепс', 'Triceps', 'Τρικέφαλος'],
  bicep: ['Бицепс', 'Biceps', 'Δικέφαλος'],
  brachialis: ['Брахиалис', 'Brachialis', 'Βραχιόνιος'],
  lat: ['Широчайшие', 'Lats', 'Πλατύς ραχιαίος'],
  trap: ['Трапеция', 'Traps', 'Τραπεζοειδής'],
  'upper-trap': ['Верх трапеции', 'Upper traps', 'Άνω τραπεζοειδής'],
  'mid-trap': ['Середина трапеции', 'Mid traps', 'Μέσος τραπεζοειδής'],
  'lower-back': ['Поясница', 'Lower back', 'Οσφύς'],
  quad: ['Квадрицепс', 'Quads', 'Τετρακέφαλος'],
  hamstring: ['Бицепс бедра', 'Hamstrings', 'Οπίσθιοι μηριαίοι'],
  glute: ['Ягодицы', 'Glutes', 'Γλουτοί'],
  calf: ['Икры', 'Calves', 'Γάμπες'],
});

/**
 * Localized label for a Heatmap.compute() key (or 21-zone Lumen ID fallback).
 * @param {string} id
 * @param {'ru'|'en'|'el'} [lang]
 */
export function heatmapMuscleLabel(id, lang = 'en') {
  const row = HEATMAP_LABELS[id];
  if (row) return lang === 'ru' ? row[0] : lang === 'el' ? row[2] : row[1];
  return LUMEN_BY_ID[id] ? lumenMuscleLabel(id, lang) : id;
}
