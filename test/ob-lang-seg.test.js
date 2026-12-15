// OB-LANG-SEG (UX-2o, вариант A — решение Gio 15.12): переключатель языка в онбординге
// под флагом — нейтральный сегмент без зелёного Push. Гард держит три вещи:
// флаг выключен по умолчанию и выведен в Лабораторию с подписями на трёх языках;
// разметка сегмента появляется только под флагом; активная кнопка сегмента
// нейтральная (стекло + hairline), а не акцентная.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const flags = read('js/flags.js');
const onboarding = read('js/onboarding.js');
const lab = read('js/locale.lab.js');

test('ob-lang-seg: флаг OFF по умолчанию и стоит в LAB_FLAGS', () => {
  assert.match(flags, /'ob-lang-seg':\s*false,/);
  const labList = flags.slice(flags.indexOf('export const LAB_FLAGS'));
  assert.match(labList.slice(0, labList.indexOf(']);')), /'ob-lang-seg',/);
});

test('ob-lang-seg: подписи Лаборатории на en/ru/el', () => {
  assert.equal(lab.match(/'lab\.ob-lang-seg':/g)?.length, 3);
  assert.equal(lab.match(/'lab\.ob-lang-seg_sub':/g)?.length, 3);
});

test('ob-lang-seg: сегмент рендерится только под флагом', () => {
  assert.match(onboarding, /const seg = flag\('ob-lang-seg'\);/);
  assert.match(onboarding, /\$\{seg \? '<div class="ob-lang-seg">' : ''\}/);
});

test('ob-lang-seg: активная кнопка нейтральная, без --c-accent', () => {
  const rules = onboarding.split('\n').filter((l) => l.includes('.ob-lang-seg'));
  assert.ok(rules.length >= 3, 'правила .ob-lang-seg на месте');
  for (const r of rules) assert.doesNotMatch(r, /--c-accent/, r.trim());
  const active = rules.find((r) => r.includes('.ob-lang-btn.active'));
  assert.ok(active, 'есть правило активной кнопки сегмента');
  assert.match(active, /background:var\(--c-chrome-t\)/);
  assert.match(active, /border-color:var\(--c-border-h\)/);
});
