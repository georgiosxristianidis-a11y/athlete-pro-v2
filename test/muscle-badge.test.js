// @ts-check
// MUSCLE-BADGE — the exercise-card muscle badge must never show UNKNOWN for a
// lift that ships in the default plans. Root cause: getMuscleBadge (workout
// .view/render.js) matched exercise names against exercises-library.json by
// exact-then-one-direction-substring only. Plan display names diverge from
// the library's naming ("Butterfly Machine" vs "Pec Deck Fly", "Chest-
// Supported T-Bar Row" vs "T-Bar Row") so several lifts across PPL | GIO and
// PPL | Hybrid resolved to nothing. Fixed by extracting a pure
// resolveMuscleGroup(name, library) — bidirectional substring match plus a
// manual override table for names the library has no textual overlap with —
// so the guard below can run without mocking DOM/IDB/fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PPL_GIO_PLAN, PPL_HYBRID_PLAN } from '../js/workout.store.js';
import { resolveMuscleGroup } from '../js/workout.view/picker-muscles.js';
import libraryJson from '../exercises-library.json' with { type: 'json' };

const library = libraryJson.exercises;

/** Every exercise name across every week/day of a plan (deduped). */
function planNames(plan) {
  const names = new Set();
  for (const week of Object.values(plan)) {
    for (const day of Object.values(week)) {
      for (const ex of day) names.add(ex.name);
    }
  }
  return names;
}

// ── Baseline — reproduces the reported bug ──────────────────────────────────

test('baseline: old exact/one-direction-substring match leaves plan lifts unresolved', () => {
  const oldResolve = (name) => {
    const clean = name.toLowerCase().trim();
    const matched = library.find(i => i.name.toLowerCase().trim() === clean)
      || library.find(i => i.name.toLowerCase().includes(clean));
    return matched ? matched.muscleGroup.toLowerCase() : null;
  };
  const unresolved = [...planNames(PPL_GIO_PLAN)].filter(n => !oldResolve(n));
  // These are exactly the names reported as UNKNOWN in the app.
  assert.ok(unresolved.includes('Incline DB Press'));
  assert.ok(unresolved.includes('Butterfly Machine'));
  assert.ok(unresolved.includes('Chest-Supported T-Bar Row'));
  assert.ok(unresolved.length > 0);
});

// ── Fix — resolveMuscleGroup resolves every plan lift ───────────────────────

test('resolveMuscleGroup: every PPL_GIO_PLAN exercise resolves to a known muscle group', () => {
  for (const name of planNames(PPL_GIO_PLAN)) {
    const group = resolveMuscleGroup(name, library);
    assert.ok(group, `"${name}" resolved to ${group} (expected a muscle group)`);
  }
});

test('resolveMuscleGroup: every PPL_HYBRID_PLAN exercise resolves to a known muscle group', () => {
  for (const name of planNames(PPL_HYBRID_PLAN)) {
    const group = resolveMuscleGroup(name, library);
    assert.ok(group, `"${name}" resolved to ${group} (expected a muscle group)`);
  }
});

test('resolveMuscleGroup: previously-broken names resolve to the correct group', () => {
  const cases = {
    'Incline DB Press': 'chest',
    'Butterfly Machine': 'chest',
    'Dips (Chest Focus)': 'chest',
    'Alternating Dumbbell Curls': 'biceps',
    'Preacher Curls': 'biceps',
    'Hanging Leg Raises': 'abs',
    'Hyperextensions': 'lower back',
    'Chest-Supported T-Bar Row': 'back',
    'Overhead Tricep Ext.': 'triceps',
    'Wide-Grip Upright Row': 'shoulders',
    'Leg Extensions': 'quadriceps',
    'Hip Adductor Machine': 'adductors',
    'Hip Abductor Machine': 'glutes',
    'Iso-Lateral Seated Row': 'back',
  };
  for (const [name, expected] of Object.entries(cases)) {
    assert.equal(resolveMuscleGroup(name, library), expected, name);
  }
});

test('resolveMuscleGroup: still-working exact/fuzzy matches keep resolving', () => {
  assert.equal(resolveMuscleGroup('Bench Press', library), 'chest');
  assert.equal(resolveMuscleGroup('Hammer Curl', library), 'biceps');
  assert.equal(resolveMuscleGroup('Pull-up', library), 'back');
  assert.equal(resolveMuscleGroup('Leg Press', library), 'quadriceps');
  assert.equal(resolveMuscleGroup('Barbell Hip Thrust', library), 'glutes');
  assert.equal(resolveMuscleGroup('Leg Curl', library), 'hamstrings');
  assert.equal(resolveMuscleGroup('Calf Raise', library), 'calves');
});

test('resolveMuscleGroup: unmatched free-text name returns null (no fake UNKNOWN group)', () => {
  assert.equal(resolveMuscleGroup('Totally Made Up Exercise Xyz', library), null);
  assert.equal(resolveMuscleGroup('', library), null);
});

// ── MUSCLE-BADGE 16.12 — UNKNOWN never reaches the card ─────────────────────
// Root cause: resolveMuscleGroup kept its own override table (third dictionary)
// without canonicalName / db→dumbbell folding — five plan aliases plus
// DEFAULT_PLAN's "Bicep Curl" rendered UNKNOWN. Now it reuses findLibraryExercise.

const { DEFAULT_PLAN } = await import('../js/workout.store.js');
const { HINTS } = await import('../js/shared/exercise-hints.js');
const { muscleBadgeHtml, muscleFamily } = await import('../js/workout.view/picker-muscles.js');

/** Every name, alias, across all seed plans, plus every HINTS key. */
function allSeedNames() {
  const names = new Set(Object.keys(HINTS));
  const walk = (o) => {
    if (Array.isArray(o)) {
      for (const ex of o) {
        if (!ex?.name) continue;
        names.add(ex.name);
        for (const a of ex.alias || []) names.add(a);
      }
    } else if (o && typeof o === 'object') Object.values(o).forEach(walk);
  };
  walk(PPL_GIO_PLAN); walk(PPL_HYBRID_PLAN); walk(DEFAULT_PLAN);
  return names;
}

test('MUSCLE-BADGE: every plan name, alias and HINTS key resolves to a muscle group', () => {
  const names = allSeedNames();
  assert.ok(names.size > 40, `seed names collected: ${names.size}`);
  const unresolved = [...names].filter((n) => !resolveMuscleGroup(n, library));
  assert.deepEqual(unresolved, []);
});

test('MUSCLE-BADGE: former UNKNOWN names resolve to the intended group', () => {
  const cases = {
    'Bicep Curl': 'biceps',
    'Incline Dumbbell Press': 'chest',
    'Low Block Cable Row': 'back',
    'Overhead Cable Extension': 'triceps',
    'Machine Lateral Raises': 'shoulders',
  };
  for (const [name, expected] of Object.entries(cases)) {
    assert.equal(resolveMuscleGroup(name, library), expected, name);
  }
});

test('MUSCLE-BADGE: every library exercise resolves to its own muscle group', () => {
  for (const ex of library) {
    assert.equal(resolveMuscleGroup(ex.name, library), ex.muscleGroup.toLowerCase(), ex.name);
  }
});

test('MUSCLE-BADGE: unknown muscle → no badge markup, never UNKNOWN', () => {
  for (const ds of [false, true]) {
    assert.equal(muscleBadgeHtml(resolveMuscleGroup('Totally Made Up Xyz', library), { ds }), '');
    assert.equal(muscleBadgeHtml(null, { ds }), '');
    assert.equal(muscleBadgeHtml('', { ds }), '');
  }
  for (const n of allSeedNames()) {
    const html = muscleBadgeHtml(resolveMuscleGroup(n, library), { ds: true });
    assert.ok(html && !/unknown/i.test(html), `${n}: ${html}`);
  }
});

test('MUSCLE-BADGE: ds badge — localized label in PPL-family tone', () => {
  assert.match(muscleBadgeHtml('chest', { ds: true }), /^<span class="muscle-badge muscle-badge-ds ex-tone-push"><svg class="muscle-badge-ic"[^]*<\/svg>Chest<\/span>$/);
  assert.match(muscleBadgeHtml('quadriceps', { ds: true }), /ex-tone-legs".*<\/svg>Quads</);
  assert.match(muscleBadgeHtml('rear delts', { ds: true }), /ex-tone-pull".*<\/svg>Rear delts</);
  assert.match(muscleBadgeHtml('abs', { ds: true }), /ex-tone-core".*<\/svg>Abs</);
  assert.equal(muscleBadgeHtml('chest'), '<span class="muscle-badge">CHEST</span>');
});

test('MUSCLE-BADGE: every library muscle group has a family and a label', () => {
  const groups = new Set(library.map((e) => e.muscleGroup.toLowerCase()));
  const fam = { push: ['chest', 'shoulders', 'triceps'], pull: ['back', 'biceps', 'rear delts', 'traps', 'forearms'],
    legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors'], core: ['abs', 'lower back', 'full body', 'cardio'] };
  for (const [f, list] of Object.entries(fam)) for (const g of list) assert.equal(muscleFamily(g), f, g);
  for (const g of groups) {
    assert.ok(Object.values(fam).flat().includes(g), `unclassified group ${g}`);
    assert.doesNotMatch(muscleBadgeHtml(g, { ds: true }), new RegExp(`>${g}<`), `raw key leaks for ${g}`);
  }
});

// ── REG-MUSCLE — реестр упражнений (флаг exercise-registry) не меняет мышцу ──

test('REG-MUSCLE: exercise-registry ON keeps the muscle of every plan and library name', () => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let registry = '0';
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => (k === 'ap-flag-exercise-registry' ? registry : null) },
  });
  try {
    const names = [...new Set([
      ...planNames(PPL_GIO_PLAN), ...planNames(PPL_HYBRID_PLAN), ...library.map((ex) => ex.name),
    ])];
    const off = names.map((n) => resolveMuscleGroup(n, library));
    registry = '1';
    const changed = names.flatMap((n, i) => {
      const on = resolveMuscleGroup(n, library);
      return on === off[i] ? [] : [`${n}: ${off[i]} -> ${on}`];
    });
    assert.deepEqual(changed, []);
    // Имя, которое знает только реестр, по-прежнему находит мышцу через каноническое.
    assert.equal(resolveMuscleGroup('Dips', library), 'chest');
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  }
});
