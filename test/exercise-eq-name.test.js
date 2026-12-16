// @ts-check
/**
 * HINT-2 — «Упражнение (снаряд)» (флаг exercise-eq-name): близнецы различаются
 * отображаемым именем на ru и en при ON; при OFF имя прежнее. Только отображение.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = /** @type {any} */ ({ getItem: () => null, setItem() {}, removeItem() {} });

const read = (/** @type {string} */ p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { flag, LAB_FLAGS } = await import('../js/flags.js');
const { HINTS } = await import('../js/shared/exercise-hints.js');
const { displayName } = await import('../js/shared/hint-resolve.js');
const { exerciseLabel } = await import('../js/shared/exercise-label.js');
const { withEquipment, EQ } = await import('../js/shared/equipment-label.js');

const library = JSON.parse(read('exercises-library.json')).exercises;
const name = (/** @type {string} */ n, /** @type {string} */ lang, eqName = true) =>
  displayName(n, { hints: HINTS, library, lang, eqName });

/** Группы близнецов — те же, что в test/exercise-hint.test.js (HINT-2 ф.0). */
const TWINS = {
  curls: ['Alternating Dumbbell Curls', 'Bicep Curl', 'Hammer Curl', 'Preacher Curls', 'Cable Curl'],
  presses: ['Bench Press', 'Incline DB Press', 'Close-Grip Bench Press', 'Machine Chest Press', 'Overhead Press', 'Dips (Chest Focus)'],
  flys: ['Butterfly Machine', 'Cable Fly', 'Reverse Pec Deck'],
  rows: ['Pull-up', 'Lat Pulldown', 'Chest-Supported T-Bar Row', 'Cable Row', 'Iso-Lateral Seated Row', 'Barbell Row', 'Face Pull', 'Wide-Grip Upright Row'],
  triceps: ['Tricep Pushdown', 'Overhead Tricep Ext.', 'Close-Grip Bench Press', 'Dips (Chest Focus)'],
  hinges: ['Deadlift', 'Romanian Deadlift', 'Hyperextensions'],
  legMachines: ['Leg Extensions', 'Leg Curl', 'Hip Adductor Machine', 'Hip Abductor Machine'],
};

describe('HINT-2: снаряд в имени, флаг ON', () => {
  for (const [group, keys] of Object.entries(TWINS)) {
    for (const lang of ['ru', 'en']) {
      test(`${group} / ${lang}: имена разные`, () => {
        const seen = new Map();
        for (const k of keys) {
          const n = name(k, lang);
          assert.ok(n, `${k}: пустое имя`);
          if (lang === 'ru') assert.doesNotMatch(n, /[A-Za-z]{4,}/, `${k}: ru-имя на латинице — «${n}»`);
          assert.ok(!seen.has(n), `«${n}» — и у ${seen.get(n)}, и у ${k}`);
          seen.set(n, k);
        }
      });
    }
  }

  test('сгибания: снаряд и способ видны на ru и en', () => {
    assert.equal(name('Bicep Curl', 'ru'), 'Подъём штанги на бицепс');
    assert.equal(name('Alternating Dumbbell Curls', 'ru'), 'Поочерёдный подъём гантелей на бицепс');
    assert.equal(name('Hammer Curl', 'ru'), 'Молотковые сгибания (гантели)');
    assert.equal(name('Bicep Curl', 'en'), 'Bicep Curl (Barbell)');
    assert.equal(name('Alternating Dumbbell Curls', 'en'), 'Alternating Dumbbell Curls');
    assert.equal(name('Hammer Curl', 'en'), 'Hammer Curl (Dumbbells)');
  });

  test('ru-имя и снаряд из одной записи; скобки сливаются', () => {
    assert.equal(name('Overhead Tricep Ext.', 'ru'), 'Разгибание рук за головой на блоке');
    assert.equal(name('Deadlift', 'ru'), 'Становая тяга (классика, штанга)');
  });

  test('снаряд/способ, уже видные в имени, не дублируются; свой вес без суффикса', () => {
    assert.equal(withEquipment('Жим штанги лёжа', 'Bench Press', 'barbell', 'ru'), 'Жим штанги лёжа');
    assert.equal(withEquipment('Curl', 'Alternating Curl', 'dumbbell', 'en'), 'Curl (Dumbbells, alternating)');
    assert.equal(withEquipment('Подтягивания', 'Pull-up', 'bodyweight', 'ru'), 'Подтягивания');
    assert.equal(withEquipment('X', 'X', '', 'en'), 'X');
  });
});

describe('HINT-2: флаг OFF — имя прежнее', () => {
  test('OFF = exerciseLabel на ru, имя карточки на en', () => {
    for (const k of Object.values(TWINS).flat()) {
      assert.equal(name(k, 'ru', false), exerciseLabel(k, { library, lang: 'ru' }));
      assert.equal(name(k, 'en', false), k);
    }
  });

  test('флаг по умолчанию OFF, тумблер в Лаборатории, подписи на 3 языках', () => {
    assert.equal(flag('exercise-eq-name'), false);
    assert.ok(LAB_FLAGS.includes('exercise-eq-name'));
    const lab = read('js/locale.lab.js');
    assert.equal(lab.match(/'lab\.exercise-eq-name':/g)?.length, 3);
    assert.equal(lab.match(/'lab\.exercise-eq-name_sub':/g)?.length, 3);
  });

  test('словарь снаряда один — exercise-hint.js импортирует, не дублирует', () => {
    const src = read('js/workout.view/exercise-hint.js');
    assert.match(src, /import \{ EQ \} from '\.\.\/shared\/equipment-label\.js'/);
    assert.doesNotMatch(src, /const EQ\s*=/);
    assert.deepEqual(EQ.dumbbell, ['гантели', 'dumbbells', 'αλτήρες']);
  });
});

describe('HINT-2: ru-имена без флага (корень жалобы)', () => {
  test('Bicep Curl — русский, Alternating — с «поочерёдно»', () => {
    assert.equal(exerciseLabel('Bicep Curl', { library, lang: 'ru' }), 'Подъём штанги на бицепс');
    assert.match(exerciseLabel('Alternating Dumbbell Curls', { library, lang: 'ru' }), /^Поочерёдный/);
  });
});
