#!/usr/bin/env node
/**
 * Проба RLS под anon (карточка AUD-15): закрытость синхронизируемых таблиц
 * доказывается командой, а не взглядом в дашборд.
 *
 *   npm run probe:rls
 *
 * Список таблиц берётся из js/sync.js (SYNCED_STORES + _mapStoreToTable), не
 * отсюда. По каждой — один GET /rest/v1/<таблица>?select=*&limit=1 с anon-ключом
 * и БЕЗ сессии пользователя. Закрыто: 200 с пустым массивом или 401/403.
 * Дыра: 200 с хотя бы одной строкой — выход 1, строки не печатаются.
 *
 * Только SELECT. insert/update под anon против прода — развилка Gio: если RLS
 * нет, запись реально ляжет в прод.
 *
 * Ключ: SUPABASE_URL + SUPABASE_ANON_KEY (или VITE_-варианты) из окружения или
 * .env в cwd. Ключ не печатается. service_role и sb_secret_ скрипт отвергает:
 * они обходят RLS, и проба была бы зелёной всегда.
 *
 * Оговорка: «0 строк» значит «закрыта ИЛИ пуста». Доказательство — только в паре
 * с supabase/rls.sql (выгрузка политик), его сверяет test/supabase-rls.test.js.
 *
 * Коды выхода: 0 — всё закрыто; 1 — дыра; 2 — проба не состоялась
 * (нет ключа, чужой проект, не тот ключ, сеть, таблицы нет).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// --- маппинг таблиц из js/sync.js ------------------------------------------

/** Код без комментариев: гард на регекспе не должен зеленеть на закомментированной строке. */
function stripJsComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/**
 * Таблицы Supabase, в которые синхронизирует js/sync.js.
 * @returns {{ stores: string[], map: Record<string, string>, tables: string[] }}
 */
export function syncedTables(syncSrc) {
  const src = stripJsComments(syncSrc);
  const list = src.match(/const SYNCED_STORES\s*=\s*\[([^\]]*)\]/);
  if (!list) throw new Error('в js/sync.js нет `const SYNCED_STORES = [...]`');
  const stores = [...list[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);

  const body = src.match(/function _mapStoreToTable\(store\)\s*\{\s*const maps\s*=\s*\{([\s\S]*?)\};/);
  if (!body) throw new Error('в js/sync.js нет `_mapStoreToTable` с объектом `maps`');
  const map = Object.fromEntries([...body[1].matchAll(/'(\w+)'\s*:\s*'(\w+)'/g)].map((m) => [m[1], m[2]]));

  return { stores, map, tables: [...new Set(Object.values(map))].sort() };
}

// --- сверка выгрузки supabase/rls.sql ---------------------------------------

export const EXPORT_MARKER = '-- AUD-15 выгрузка RLS:';

/** Ячейка из грида SQL Editor может приехать в кавычках CSV — снять их. */
export function unwrapCell(text) {
  const t = text.trim();
  if (t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1).replace(/""/g, '"');
  return t;
}

/** Содержимое сбалансированных скобок, начиная с открывающей на позиции `open`. */
function balanced(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return s.slice(open + 1, i);
  }
  return null;
}

function clause(stmt, keyword) {
  const at = stmt.search(new RegExp(`\\s${keyword}\\s*\\(`));
  if (at === -1) return null;
  return balanced(stmt, stmt.indexOf('(', at));
}

/** Выражение пускает только владельца строки: auth.uid() против user_id, без `or`. */
function ownerOnly(expr) {
  return /auth\.uid\(\)/.test(expr) && /\buser_id\b/.test(expr) && /=/.test(expr) && !/\bor\b/.test(expr);
}

/**
 * Проблемы безопасности в выгрузке для данных таблиц. Пустой массив = чисто.
 * @param {string} sqlText содержимое supabase/rls.sql
 * @param {string[]} tables таблицы из маппинга
 */
export function auditRlsSql(sqlText, tables) {
  const problems = [];
  const raw = unwrapCell(sqlText);
  if (!raw.startsWith(EXPORT_MARKER)) {
    problems.push(`первая строка не «${EXPORT_MARKER} …» — файл не выгрузка supabase/rls-export.sql`);
  }
  const sql = raw.replace(/--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase();
  const stmts = sql.split(';').map((s) => s.trim()).filter(Boolean);

  const tableOf = (s) => (s.match(/\bon public\.("?)(\w+)\1/) ?? s.match(/^alter table public\.("?)(\w+)\1/) ?? [])[2];

  for (const t of tables) {
    const enabled = stmts.includes(`alter table public.${t} enable row level security`);
    const disabled = stmts.includes(`alter table public.${t} disable row level security`);
    if (disabled) problems.push(`${t}: RLS выключен (disable row level security)`);
    else if (!enabled) problems.push(`${t}: таблицы нет в выгрузке — RLS не доказан`);
  }

  for (const s of stmts.filter((x) => x.startsWith('create policy '))) {
    const t = tableOf(s);
    if (!tables.includes(t)) continue;
    const name = (s.match(/^create policy ("[^"]+"|\S+)/) ?? [])[1];
    const cmd = (s.match(/\bfor (all|select|insert|update|delete)\b/) ?? [])[1];
    if (!cmd) {
      problems.push(`${t}: политика ${name} без команды — выгрузка не того формата`);
      continue;
    }
    if (/\bas restrictive\b/.test(s)) continue; // ограничительная только сужает доступ
    const using = clause(s, 'using');
    const check = clause(s, 'with check');
    if (cmd !== 'insert' && using == null) problems.push(`${t}: политика ${name} (${cmd}) без using — пускает все строки`);
    if (cmd === 'insert' && check == null) problems.push(`${t}: политика ${name} (insert) без with check — пишет любой user_id`);
    for (const [kind, expr] of [['using', using], ['with check', check]]) {
      if (expr != null && !ownerOnly(expr)) {
        problems.push(`${t}: политика ${name} ${kind} (${expr.trim()}) пускает не только владельца`);
      }
    }
  }
  return problems;
}

// --- проба под anon -----------------------------------------------------------

/** Роль и ref ключа без печати самого ключа. */
export function keyInfo(key) {
  if (key.startsWith('sb_publishable_')) return { role: 'anon', ref: null, jwt: false };
  if (key.startsWith('sb_secret_')) return { role: 'service_role', ref: null, jwt: false };
  const parts = key.split('.');
  if (parts.length !== 3) return { role: 'unknown', ref: null, jwt: false };
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return { role: String(payload.role ?? 'unknown'), ref: payload.ref ?? null, jwt: true };
  } catch {
    return { role: 'unknown', ref: null, jwt: false };
  }
}

/**
 * Вердикт по ответу PostgREST на select. Тело читается только ради счёта строк.
 * @returns {{ state: 'closed'|'open'|'missing'|'error', note: string }}
 */
export function classify(status, bodyText) {
  if (status === 401 || status === 403) return { state: 'closed', note: `отказ ${status}` };
  if (status === 404 || /PGRST205/.test(bodyText)) return { state: 'missing', note: `таблицы нет (${status})` };
  if (status >= 200 && status < 300) {
    let rows;
    try {
      rows = JSON.parse(bodyText);
    } catch {
      return { state: 'error', note: `${status}, ответ не JSON` };
    }
    if (!Array.isArray(rows)) return { state: 'error', note: `${status}, ответ не массив` };
    return rows.length === 0 ? { state: 'closed', note: '0 строк' } : { state: 'open', note: `ОТДАЛА ${rows.length}+ строк` };
  }
  return { state: 'error', note: `HTTP ${status}` };
}

async function probe() {
  try {
    await import('dotenv/config');
  } catch {
    /* без dotenv — только окружение */
  }
  const passport = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'supabase/project.json'), 'utf8'));
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();

  const stop = (msg) => {
    console.error(`probe:rls — проба не состоялась: ${msg}`);
    process.exit(2);
  };
  if (!url || !key) stop('нет SUPABASE_URL / SUPABASE_ANON_KEY в окружении или .env.');
  if (url !== `https://${passport.ref}.supabase.co`) stop(`SUPABASE_URL ведёт не на проект ${passport.name} (${passport.ref}).`);
  const info = keyInfo(key);
  if (info.role !== 'anon') stop(`ключ с ролью «${info.role}», нужен anon: service_role обходит RLS, проба была бы зелёной всегда.`);
  if (info.ref && info.ref !== passport.ref) stop(`anon-ключ выдан другому проекту (ref ${info.ref}).`);

  const { tables } = syncedTables(fs.readFileSync(path.join(REPO_ROOT, 'js/sync.js'), 'utf8'));
  const headers = { apikey: key, Accept: 'application/json' };
  if (info.jwt) headers.Authorization = `Bearer ${key}`;

  const results = [];
  for (const t of tables) {
    try {
      const res = await fetch(`${url}/rest/v1/${t}?select=*&limit=1`, { headers, signal: AbortSignal.timeout(15000) });
      results.push({ table: t, ...classify(res.status, await res.text()) });
    } catch (e) {
      results.push({ table: t, state: 'error', note: `сеть: ${e.name} (проект спит?)` });
    }
  }

  const date = new Date().toISOString().slice(0, 10);
  const verdict = results.some((r) => r.state === 'open')
    ? 'ДЫРА — стоп, карточка P0 и слово Gio'
    : results.every((r) => r.state === 'closed')
      ? 'закрыто (0 строк = закрыта или пуста; доказательство вместе с supabase/rls.sql)'
      : 'проба неполная';
  console.log(`Проба RLS под anon ${date}, ref ${passport.ref}: ${results.map((r) => `${r.table} — ${r.note}`).join('; ')}. Итог: ${verdict}.`);

  if (results.some((r) => r.state === 'open')) process.exit(1);
  if (!results.every((r) => r.state === 'closed')) process.exit(2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await probe();
}
