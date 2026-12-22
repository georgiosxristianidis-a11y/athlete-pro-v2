// @ts-check
/** BACK-1: каждый `.modal-overlay` обязан встать в реестр «назад». */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const JS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'js');
const CREATE = /(?:className\s*=\s*|node\('div',\s*)['"`]modal-overlay/g;
const ATTACH = /\b(?:attachSheet|registerOverlay\??\.?)\(/g;

test('BACK-1: на каждый созданный лист есть регистрация', () => {
  const bad = [];
  for (const f of /** @type {string[]} */ (fs.readdirSync(JS, { recursive: true }))) {
    if (!f.endsWith('.js') || f.endsWith('sheet.js')) continue;
    const src = fs.readFileSync(path.join(JS, f), 'utf8');
    const made = src.match(CREATE)?.length ?? 0;
    const reg = src.match(ATTACH)?.length ?? 0;
    if (made > reg) bad.push(`${f}: листов ${made}, регистраций ${reg}`);
  }
  assert.deepEqual(bad, []);
});
