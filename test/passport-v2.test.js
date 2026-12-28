// @ts-check
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderTrophySvg } from '../js/shared/trophy-svg.js';
import { rollDiffBi, applyBiRoll } from '../js/shared/digit-roll.js';
import {
  availableYears,
  computePassportMetrics,
  computeWeeklyBamboo,
  ladderToTrophy,
} from '../js/profile.view/passport-v2.calc.js';
import { allFlags, LAB_FLAGS } from '../js/flags.js';
import { LAB_DICT } from '../js/locale.lab.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (/** @type {string} */ rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const _ls = new Map();
globalThis.localStorage = /** @type {any} */ ({
  getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: (k) => _ls.delete(k),
});

describe('PR-A · trophy-svg.js (<3 КБ inline-SVG)', () => {
  test('размер исходника строго меньше 3 КБ (3072 B)', () => {
    const rawBytes = Buffer.byteLength(read('js/shared/trophy-svg.js').replace(/\r\n/g, '\n'), 'utf8');
    assert.ok(rawBytes < 3072, `trophy-svg.js весит ${rawBytes} B >= 3072 B`);
  });

  test('mini рендерит 3 гранёных ромба и 0 <use>-лап; hero рендерит 3 <use>-лапы', () => {
    const mini = renderTrophySvg({ tier: 4, paws: 2, variant: 'mini', size: 40 });
    assert.ok(mini.startsWith('<svg') && mini.endsWith('</svg>'));
    assert.equal((mini.match(/<use /g) || []).length, 0, 'в mini не должно быть микро-лап');
    assert.equal((mini.match(/l6 7-6 7-6-7Z/g) || []).length, 3, 'в mini должно быть 3 ромба');

    const hero = renderTrophySvg({ tier: 5, paws: 3, variant: 'hero', size: 240 });
    assert.equal((hero.match(/<use /g) || []).length, 3, 'в hero должно быть 3 силуэта лапы');
  });

  test('авто-тема использует CSS-токены --tr-*, явный lightMode подставляет прямые цвета', () => {
    const autoSvg = renderTrophySvg({ tier: 4, paws: 3 });
    assert.ok(autoSvg.includes('var(--tr-rim,'), 'по умолчанию нужны CSS-переменные для живой темы');

    const lightSvg = renderTrophySvg({ tier: 4, paws: 3, lightMode: true });
    assert.ok(lightSvg.includes('stroke="#234c"'));

    const darkSvg = renderTrophySvg({ tier: 4, paws: 3, lightMode: false });
    assert.ok(darkSvg.includes('stroke="#fff6"'));
  });

  test('locked и санитизация className (XSS-защита)', () => {
    const svg = renderTrophySvg({
      tier: 99,
      paws: -4,
      locked: true,
      className: 'ok-cls " onclick="alert(1)',
    });
    assert.ok(svg.includes('class="ok-cls"'));
    assert.ok(!svg.includes('onclick'));
    assert.ok(svg.includes('opacity=".34"'));
  });
});

describe('PR-A · двунаправленный digit-roll (rollDiffBi + applyBiRoll)', () => {
  test('rollDiffBi различает рост, спад, равенство и смену маски', () => {
    assert.deepEqual(rollDiffBi('128', '142'), { dir: 'up', indices: [1, 2] });
    assert.deepEqual(rollDiffBi('142', '128'), { dir: 'down', indices: [1, 2] });
    assert.equal(rollDiffBi('142', '142'), null);
    assert.equal(rollDiffBi('142', '38'), null);
    assert.equal(rollDiffBi(null, '142'), null);
  });

  test('applyBiRoll строит DOM-узлы вверх и вниз без innerHTML, textContent == next', () => {
    const makeEl = (tag) => {
      /** @type {any} */
      const el = {
        tagName: tag,
        className: '',
        _t: '',
        dataset: {},
        style: { _p: {}, setProperty(k, v) { this._p[k] = v; } },
        children: [],
        get textContent() {
          return this.children.length
            ? this.children.map((x) => x.textContent ?? x.data ?? '').join('')
            : this._t;
        },
        set textContent(v) {
          this.children = [];
          this._t = String(v);
        },
        append(...n) { this.children.push(...n); },
        replaceChildren(...n) {
          this.children = n;
          this._t = '';
        },
      };
      return el;
    };
    const prevDoc = globalThis.document;
    globalThis.document = /** @type {any} */ ({
      createElement: (t) => makeEl(t),
      createTextNode: (d) => ({ data: d, textContent: d }),
    });
    try {
      const host = makeEl('span');
      applyBiRoll(host, '142', '128', 1);
      assert.equal(host.textContent, '128');
      assert.equal(host.children.length, 3);
      assert.equal(host.children[1].children[0].className, 'dig-roll-col dig-roll-col--down');
      assert.equal(host.children[1].children[0].dataset.trail, '3\n4');

      applyBiRoll(host, '128', '38', 0);
      assert.equal(host.textContent, '38');
    } finally {
      globalThis.document = prevDoc;
    }
  });
});

describe('PR-A · passport-v2.calc.js (чистая математика)', () => {
  const workouts = [
    {
      timestamp: Date.UTC(2025, 10, 10, 10, 0),
      tonnage: 12000,
      duration: 3600000,
      prs: [{ exercise: 'Bench Press' }],
      exercises: [{ name: 'Bench Press', sets: [{ weight: 90, reps: 5, done: true }] }],
    },
    {
      timestamp: Date.UTC(2026, 2, 10, 10, 0),
      tonnage: 15500,
      duration: 5400000,
      prs: [{ exercise: 'Bench Press' }, { exercise: 'Squat' }],
      exercises: [
        { name: 'Bench Press', sets: [{ weight: 100, reps: 5, done: true }] },
        { name: 'Squat', sets: [{ weight: 120, reps: 5, done: true }] },
      ],
    },
    {
      timestamp: Date.UTC(2026, 2, 14, 10, 0),
      tonnage: 10000,
      duration: 3600000,
      prs: [],
      exercises: [{ name: 'Bench Press', sets: [{ weight: 102.5, reps: 3, done: true }] }],
    },
    { timestamp: Date.UTC(2024, 5, 1), tonnage: 99999, _deleted: true },
  ];

  test('availableYears возвращает all + уникальные годы по убыванию без _deleted', () => {
    assert.deepEqual(availableYears(workouts), ['all', 2026, 2025]);
    assert.deepEqual(availableYears([]), ['all']);
  });

  test('computePassportMetrics корректно считает all и отдельный год + коронное движение', () => {
    const now = Date.UTC(2026, 2, 20, 12, 0);
    const all = computePassportMetrics(workouts, 'all', now);
    assert.equal(all.workoutCount, 3);
    assert.equal(all.tonnageText, '37.5');
    assert.equal(all.hoursText, '3.5');
    assert.equal(all.prsText, '3');
    assert.equal(all.pacePerWeek, null);
    assert.equal(all.crownExercise?.name, 'Bench Press');
    assert.equal(all.crownExercise?.weight, 102.5);

    const y2026 = computePassportMetrics(workouts, 2026, now);
    assert.equal(y2026.workoutCount, 2);
    assert.equal(y2026.tonnageText, '25.5');
    assert.equal(y2026.prsText, '2');
    assert.ok(typeof y2026.pacePerWeek === 'number' && y2026.pacePerWeek > 0);
  });

  test('computeWeeklyBamboo различает активную серию и паузу на текущей неделе', () => {
    const DAY = 86400000;
    const now = new Date(2026, 2, 25, 12, 0).getTime(); // среда
    const prevWeek = [
      { timestamp: now - 7 * DAY },
      { timestamp: now - 6 * DAY },
      { timestamp: now - 14 * DAY },
      { timestamp: now - 13 * DAY },
    ];
    const paused = computeWeeklyBamboo(prevWeek, now);
    assert.equal(paused.weeks, 2);
    assert.equal(paused.paused, true);
    assert.equal(paused.filled, 2);

    const active = computeWeeklyBamboo([...prevWeek, { timestamp: now - DAY }, { timestamp: now }], now);
    assert.equal(active.weeks, 3);
    assert.equal(active.paused, false);
    assert.equal(active.filled, 3);
  });

  test('ladderToTrophy маппит закрытые, промежуточные и пустые лестницы', () => {
    assert.deepEqual(ladderToTrophy({ id: 'w', value: 0, rungs: [10], reached: 0, segs: [0], next: 10 }), {
      tier: 1,
      paws: 0,
      locked: true,
    });
    assert.deepEqual(ladderToTrophy({ id: 'w', value: 300, rungs: [10, 50], reached: 2, segs: [1, 1], next: null }), {
      tier: 5,
      paws: 3,
      locked: false,
    });
    assert.deepEqual(
      ladderToTrophy({ id: 'w', value: 30, rungs: [10, 50, 100], reached: 1, segs: [1, 0.5, 0], next: 50 }),
      { tier: 1, paws: 2, locked: false },
    );
  });
});

describe('PR-A · System Unity, флаг passport-v2 и инварианты', () => {
  test('в css/athlete-room.css не осталось битых var(--font)', () => {
    const css = read('css/athlete-room.css');
    assert.equal((css.match(/var\(--font\)/g) || []).length, 0);
  });

  test('флаг passport-v2 по умолчанию OFF, в LAB_FLAGS и есть на en/ru/el', () => {
    assert.equal(allFlags()['passport-v2'], false);
    assert.ok(LAB_FLAGS.includes('passport-v2'));
    for (const lang of /** @type {const} */ (['en', 'ru', 'el'])) {
      assert.ok(LAB_DICT[lang]['lab.passport-v2']?.length > 0, `${lang}: lab.passport-v2`);
      assert.ok(LAB_DICT[lang]['lab.passport-v2_sub']?.length > 0, `${lang}: lab.passport-v2_sub`);
    }
  });

  test('новые модули Паспорта не используют innerHTML и не импортируют DB', () => {
    for (const rel of ['js/profile.view/passport-v2.js', 'js/profile.view/passport-v2.calc.js', 'js/shared/trophy-svg.js']) {
      const src = read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.equal(/\binnerHTML\b/.test(src), false, `${rel} содержит innerHTML`);
      assert.equal(/\bDB\./.test(src), false, `${rel} обращается к DB напрямую`);
    }
  });
});
