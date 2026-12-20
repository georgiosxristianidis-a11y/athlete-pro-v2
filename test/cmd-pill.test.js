// CMD-PILL (референс Gio 17.12): строка ассистента — чёрная пилюля с ореолом.
// Гард держит: флаг OFF и в Лаборатории на трёх языках; класс пилюли и иконка
// только под флагом; зелёное кольцо глобального input:focus-visible на инпуте
// композера погашено всегда; цвета пилюли — только токенами.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const flags = read('js/flags.js');
const view = read('js/intel.view.js');
const dock = read('js/intel.dock.js');
const lab = read('js/locale.lab.js');
const css = read('css/intel.css');

test('cmd-pill: флаг OFF по умолчанию и стоит в LAB_FLAGS', () => {
  assert.match(flags, /'cmd-pill':\s*false,/);
  const labList = flags.slice(flags.indexOf('export const LAB_FLAGS'));
  assert.match(labList.slice(0, labList.indexOf(']);')), /'cmd-pill',/);
});

test('cmd-pill: подписи Лаборатории на en/ru/el', () => {
  assert.equal(lab.match(/'lab\.cmd-pill':/g)?.length, 3);
  assert.equal(lab.match(/'lab\.cmd-pill_sub':/g)?.length, 3);
});

test('cmd-pill: класс пилюли и иконка только под флагом', () => {
  assert.match(view, /intel-cmd-bar\$\{Dock\.cmdPillClass\(\)\}/);
  assert.match(dock, /flag\('cmd-pill'\) \? ' intel-cmd-bar--pill' : ''/);
});

test('cmd-pill: стрелка отправки и «+» камеры только под флагом, иначе прежние иконки', () => {
  assert.match(view, /\$\{Dock\.sendIconHtml\(\)\}/);
  assert.match(view, /\$\{Dock\.cameraIconHtml\(\)\}/);
  for (const fn of ['sendIconHtml', 'cameraIconHtml']) {
    const body = dock.slice(dock.indexOf(`export function ${fn}()`));
    assert.match(body.slice(0, body.indexOf('\n}')), /if \(flag\('cmd-pill'\)\)/);
  }
  assert.doesNotMatch(dock, /cmdLeadHtml/);
});

test('core-local-insights: флаг OFF, не лаб, разбор при открытии только под ним', () => {
  assert.match(flags, /'core-local-insights':\s*false,/);
  const labList = flags.slice(flags.indexOf('export const LAB_FLAGS'));
  assert.doesNotMatch(labList.slice(0, labList.indexOf(']);')), /'core-local-insights'/);
  assert.match(view, /if \(local && flag\('core-local-insights'\)\) _renderLocalInsights\(\);/);
  const settings = read('js/profile.view/settings.js');
  // без импорта хендлер settings:toggleLocalInsights падает ReferenceError
  assert.match(settings, /import \{[^}]*\bsetLabFlag\b[^}]*\} from '\.\.\/flags\.js'/);
});

test('core-local-chip: флаг OFF, в LAB_FLAGS, подписи на en/ru/el', () => {
  assert.match(flags, /'core-local-chip':\s*false,/);
  const labList = flags.slice(flags.indexOf('export const LAB_FLAGS'));
  assert.match(labList.slice(0, labList.indexOf(']);')), /'core-local-chip',/);
  assert.equal(lab.match(/'lab\.core-local-chip':/g)?.length, 3);
  assert.equal(lab.match(/'lab\.core-local-chip_sub':/g)?.length, 3);
});

test('cmd-pill: кольцо focus-visible на инпуте композера погашено', () => {
  assert.match(css, /\.intel-cmd-input:focus-visible\s*\{\s*box-shadow:\s*none;/);
});

test('cmd-pill: цвета пилюли только токенами', () => {
  const block = css.slice(css.indexOf('.intel-cmd-bar.intel-cmd-bar--pill {'));
  assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|rgba?\(/i);
});

// Поиск упражнений (добавить / заменить / план) — тот же паттерн под тем же флагом.
const modals = read('js/workout.view/modals.js');
const picker = read('js/workout.view/picker-muscles.js');
const base = read('css/base.css');

test('cmd-pill: поиск упражнений пилюлей только под флагом, на всех трёх полях', () => {
  assert.match(picker, /flag\('cmd-pill'\) \? ' search-pill' : ''/);
  assert.equal(modals.match(/add-ex-search-wrap\$\{searchPillClass\(\)\}">\$\{searchLeadHtml\(\)\}/g)?.length, 2);
  assert.match(modals, /plan-search-wrap\$\{searchPillClass\(\)\}/);
});

test('cmd-pill: пилюля поиска гасит кольцо фокуса и красится только токенами', () => {
  const block = base.slice(base.indexOf('.search-pill {'), base.indexOf('.search-pill {') + 900);
  assert.match(block, /\.search-pill > input:focus-visible\s*\{[^}]*box-shadow:\s*var\(--c-cmd-pill-glow-h\)/);
  assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|rgba?\(/i);
});
