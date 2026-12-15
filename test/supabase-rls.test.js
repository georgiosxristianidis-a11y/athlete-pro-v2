/**
 * AUD-15: RLS синхронизируемых таблиц Supabase доказан файлом в репо, а не
 * взглядом в дашборд.
 *
 * Список таблиц — из js/sync.js (SYNCED_STORES + _mapStoreToTable), не отсюда.
 * Выгрузка — supabase/rls.sql, её снимает read-only запрос
 * supabase/rls-export.sql в SQL Editor. Руками файл не пишется: сверщик требует
 * строку-метку выгрузки.
 *
 * Сверщик сначала ловит свои поломки на синтетике (выключенный RLS, таблицы нет,
 * using (true), insert без with check), потом читает настоящий файл. Путь к
 * выгрузке переопределяется: RLS_SQL=/tmp/x.sql node --test test/supabase-rls.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncedTables, auditRlsSql, classify, keyInfo, EXPORT_MARKER } from '../scripts/probe-rls.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RLS_SQL = process.env.RLS_SQL || path.join(REPO_ROOT, 'supabase/rls.sql');
const { stores, map, tables } = syncedTables(fs.readFileSync(path.join(REPO_ROOT, 'js/sync.js'), 'utf8'));

const owner = '(auth.uid() = user_id)';
const good = (ts) =>
  [
    `${EXPORT_MARKER} postgres, 2026-12-15 10:00 UTC`,
    ...ts.flatMap((t) => [
      `alter table public.${t} enable row level security;`,
      `create policy "own ${t}" on public.${t} as permissive for all to authenticated\n  using ${owner}\n  with check ${owner};`,
    ]),
  ].join('\n');

test('маппинг js/sync.js: у каждого синхронизируемого стора есть таблица', () => {
  assert.ok(stores.length > 0, 'SYNCED_STORES пуст — парсер не нашёл список');
  assert.deepEqual(Object.keys(map).sort(), [...stores].sort(), 'SYNCED_STORES и _mapStoreToTable разошлись');
  assert.ok(tables.includes('workouts'));
});

test('сверщик: чистая выгрузка проходит, ячейка в кавычках CSV тоже', () => {
  assert.deepEqual(auditRlsSql(good(tables), tables), []);
  const quoted = `"${good(tables).replace(/"/g, '""')}"`;
  assert.deepEqual(auditRlsSql(quoted, tables), []);
  const subselect = good(['workouts']).replaceAll(owner, '(( select auth.uid() as uid) = user_id)');
  assert.deepEqual(auditRlsSql(subselect, ['workouts']), []);
});

test('сверщик ловит свои поломки (baseline)', () => {
  const t = 'workouts';
  const cases = [
    ['без метки выгрузки', good([t]).split('\n').slice(1).join('\n'), /не выгрузка/],
    ['RLS выключен', good([t]).replace('enable row level', 'disable row level'), /RLS выключен/],
    ['таблицы нет', good([t]).replace(/alter table public\.workouts[^\n]*\n/, ''), /нет в выгрузке/],
    ['using (true)', good([t]).replace(`using ${owner}`, 'using (true)'), /не только владельца/],
    ['or в using', good([t]).replace(`using ${owner}`, `using (${owner} or true)`), /не только владельца/],
    ['select без using', `${EXPORT_MARKER} x\nalter table public.${t} enable row level security;\ncreate policy p on public.${t} as permissive for select to anon;`, /без using/],
    ['insert без with check', `${EXPORT_MARKER} x\nalter table public.${t} enable row level security;\ncreate policy p on public.${t} as permissive for insert to public;`, /без with check/],
  ];
  for (const [name, sql, re] of cases) {
    const problems = auditRlsSql(sql, [t]);
    assert.ok(problems.some((p) => re.test(p)), `не пойман случай «${name}»: ${JSON.stringify(problems)}`);
  }
});

test('проба: вердикт по ответу и роль ключа', () => {
  assert.equal(classify(200, '[]').state, 'closed');
  assert.equal(classify(401, '{"code":"42501"}').state, 'closed');
  assert.equal(classify(200, '[{"id":1}]').state, 'open');
  assert.equal(classify(404, '{"code":"PGRST205"}').state, 'missing');
  assert.equal(classify(500, '').state, 'error');
  const jwt = (p) => `x.${Buffer.from(JSON.stringify(p)).toString('base64url')}.y`;
  assert.equal(keyInfo(jwt({ role: 'anon', ref: 'r' })).role, 'anon');
  assert.equal(keyInfo(jwt({ role: 'service_role' })).role, 'service_role');
  assert.equal(keyInfo('sb_secret_abc').role, 'service_role');
  assert.equal(keyInfo('sb_publishable_abc').role, 'anon');
});

test('запрос выгрузки только читает и снимает RLS и политики', () => {
  const sql = fs.readFileSync(path.join(REPO_ROOT, 'supabase/rls-export.sql'), 'utf8');
  // Литералы раньше комментариев: метка выгрузки сама начинается с `--`.
  const code = sql.replace(/'[^']*'/g, "''").replace(/--.*$/gm, '').toLowerCase();
  assert.match(code, /^\s*select\b/, 'запрос выгрузки начинается не с select');
  assert.equal(code.split(';').filter((s) => s.trim()).length, 1, 'в запросе выгрузки больше одного оператора');
  assert.doesNotMatch(code, /\b(insert|update|delete|alter|create|drop|grant|revoke|truncate)\b/, 'запрос выгрузки что-то меняет');
  assert.match(code, /relrowsecurity/);
  assert.match(code, /pg_policies/);
  assert.ok(sql.includes(`'${EXPORT_MARKER} '`), 'метка в запросе разошлась с EXPORT_MARKER сверщика');
});

// Выгрузка 15.12: этих таблиц в public нет вовсе — утечь нечему, но синк их сторов
// уходит в 404. Список явный: таблица появилась в выгрузке — тест красный, пока её
// не уберут отсюда, и тогда сверщик требует от неё RLS, как от остальных.
const ABSENT_IN_DB = ['body_metrics', 'one_rm', 'planned_workouts', 'settings'];

test('supabase/rls.sql: у каждой таблицы из маппинга RLS включён, политики только по владельцу', () => {
  assert.ok(
    fs.existsSync(RLS_SQL),
    'нет supabase/rls.sql — выгрузить запросом supabase/rls-export.sql в SQL Editor и вставить результат как есть'
  );
  const sql = fs.readFileSync(RLS_SQL, 'utf8');
  assert.deepEqual(auditRlsSql(sql, tables.filter((t) => !ABSENT_IN_DB.includes(t))), []);
  for (const t of ABSENT_IN_DB) {
    assert.ok(tables.includes(t), `${t} больше не в маппинге js/sync.js — убрать из ABSENT_IN_DB`);
    assert.ok(
      !new RegExp(`\\bpublic\\.${t}\\b`).test(sql),
      `${t} появилась в базе — убрать из ABSENT_IN_DB, сверщик проверит её RLS`
    );
  }
});
