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
  assert.match(dock, /if \(!flag\('cmd-pill'\) \|\| photoGen\) return '';/);
});

test('cmd-pill: кольцо focus-visible на инпуте композера погашено', () => {
  assert.match(css, /\.intel-cmd-input:focus-visible\s*\{\s*box-shadow:\s*none;/);
});

test('cmd-pill: цвета пилюли только токенами', () => {
  const block = css.slice(css.indexOf('.intel-cmd-bar.intel-cmd-bar--pill {'));
  assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|rgba?\(/i);
});
