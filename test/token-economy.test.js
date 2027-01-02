// Счётчик расхода: один ответ модели = один вызов, часовой кэш стоит 2x, а не 1.25x.
// Скрипт гоняется целиком, на подставном домашнем каталоге с фикстурой транскрипта.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'token-economy.mjs');
const MODEL = 'claude-opus-5'; // $5 вход, $25 выход за 1M

const line = (id, usage, content = [], timestamp = '2027-01-01T10:00:00.000Z', model = MODEL) => ({
  type: 'assistant',
  timestamp,
  message: { ...(id ? { id } : {}), model, usage, content },
});
const lineOf = (model, id, usage) => line(id, usage, [], undefined, model);

/** Вывод скрипта на фикстуре: { 'имя-сессии': [строки транскрипта] }. */
function exec(t, sessions, ...args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'token-economy-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cwd = path.join(home, 'demo-app');
  const dir = path.join(home, '.claude', 'projects', 'C--demo-app');
  fs.mkdirSync(cwd);
  fs.mkdirSync(dir, { recursive: true });
  for (const [sid, lines] of Object.entries(sessions)) {
    fs.writeFileSync(path.join(dir, `${sid}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n'));
  }
  return execFileSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
}
const run = (t, sessions) => JSON.parse(exec(t, sessions, '--json'));

test('ответ из нескольких строк считается один раз', (t) => {
  const usage = (out) => ({ input_tokens: 10, cache_read_input_tokens: 1000, output_tokens: out });
  const data = run(t, {
    a: [
      line('msg_0', usage(7), [], '2027-01-01T09:59:00.000Z'),
      line('msg_1', usage(50), [{ type: 'text', text: 'x' }]),
      line('msg_1', usage(50), [{ type: 'tool_use', id: 'tu_1', name: 'Bash' }]),
      line('msg_1', usage(50), [{ type: 'tool_use', id: 'tu_2', name: 'Read' }], '2027-01-01T10:05:00.000Z'),
    ],
  });
  const m = data.byModel[MODEL];
  assert.equal(m.calls, 2);
  assert.equal(m.in, 20);
  assert.equal(m.cr, 2000);
  assert.equal(m.out, 57);
  assert.deepEqual(data.tools, { Bash: 1, Read: 1 }, 'инструменты разных строк одного ответа не теряются');
  assert.equal(data.bySession.a.last, Date.parse('2027-01-01T10:05:00.000Z'));
});

test('история, скопированная в файл другой сессии, не считается повторно', (t) => {
  const copied = [
    line('msg_1', { input_tokens: 100, output_tokens: 1 }, [{ type: 'tool_use', id: 'tu_1', name: 'Bash' }]),
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'abcd' }] } },
  ];
  const data = run(t, { a: copied, b: [...copied, line('msg_2', { input_tokens: 5, output_tokens: 1 })] });
  assert.equal(data.byModel[MODEL].calls, 2);
  assert.equal(data.byModel[MODEL].in, 105);
  assert.deepEqual(data.tools, { Bash: 1 });
  assert.deepEqual(data.toolBytes, { Bash: { calls: 1, bytes: 4 } });
});

test('запись кэша: часовая 2x, пятиминутная 1.25x, без разбивки — 1.25x', (t) => {
  const M = 1_000_000;
  const cost = (sid, usage) => run(t, { [sid]: [line('msg_1', usage)] }).bySession[sid].cost;
  const split = (h, m) => ({
    cache_creation_input_tokens: h + m,
    cache_creation: { ephemeral_1h_input_tokens: h, ephemeral_5m_input_tokens: m },
  });
  assert.equal(cost('hour', split(M, 0)), 10);
  assert.equal(cost('five', split(0, M)), 6.25);
  assert.equal(cost('mixed', split(M, M)), 16.25);
  assert.equal(cost('legacy', { cache_creation_input_tokens: M }), 6.25);
});

test('строки без message.id не склеиваются между собой', (t) => {
  const data = run(t, { a: [line(null, { input_tokens: 1 }), line(null, { input_tokens: 1 })] });
  assert.equal(data.byModel[MODEL].calls, 2);
});

test('доля записи кэша в текстовом отчёте считается по тем же множителям', (t) => {
  const usage = {
    input_tokens: 2_000_000,
    cache_creation_input_tokens: 1_000_000,
    cache_creation: { ephemeral_1h_input_tokens: 1_000_000, ephemeral_5m_input_tokens: 0 },
  };
  const out = exec(t, { a: [line('msg_1', usage)] });
  // 1M записи x2 = 2M входных эквивалентов против 2M входа: ровно половина.
  assert.match(out, /cache WRITE\s+50\.0%\s+1,000,000 ток \(часовой кэш 100\.0%\)/);
});

// $ за 1M: вход, выход, чтение кэша. Столбцы прайса Anthropic на 02.01.2027, не множители.
const LIST_PRICE = {
  'claude-fable-5-2': [8, 40, 0.2],
  'claude-fable-5-1': [10, 50, 0.25],
  'claude-fable-5': [10, 50, 1],
  'claude-opus-5-6': [4, 20, 0.2],
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-opus-5': [5, 25, 0.5],
  'claude-opus-4-8': [5, 25, 0.5],
  'claude-opus-4-7': [5, 25, 0.5],
  'claude-opus-4-6': [5, 25, 0.5],
  'claude-sonnet-5-6': [2, 10, 0.1],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-sonnet-5': [2, 10, 0.2],
  'claude-sonnet-4-6': [3, 15, 0.3],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
  'claude-haiku-4-5-20251001': [1, 5, 0.1],
};

test('цена берётся по точной версии модели, дата в хвосте id не мешает', (t) => {
  const N = 100_000; // ровно порог Haiku 5.5: цена ещё базовая
  const sessions = {};
  for (const model of Object.keys(LIST_PRICE)) {
    sessions[`${model}.in`] = [lineOf(model, `${model}.in`, { input_tokens: N })];
    sessions[`${model}.out`] = [lineOf(model, `${model}.out`, { output_tokens: N })];
    sessions[`${model}.read`] = [lineOf(model, `${model}.read`, { cache_read_input_tokens: N })];
  }
  const { bySession, byModel } = run(t, sessions);
  for (const [model, expected] of Object.entries(LIST_PRICE)) {
    const perMillion = ['in', 'out', 'read'].map((k) => +(bySession[`${model}.${k}`].cost * 10).toFixed(6));
    assert.deepEqual(perMillion, expected, model);
    assert.equal(byModel[model].pricedAs, undefined, `${model} есть в таблице`);
  }
});

test('Haiku 5.5: промпт длиннее 100k впятеро дороже, кэш входит в длину промпта', (t) => {
  const usage = (input) => ({
    input_tokens: input, cache_creation_input_tokens: 40_000, cache_read_input_tokens: 50_000, output_tokens: 1000,
  });
  const { bySession } = run(t, {
    edge: [lineOf('claude-haiku-5-5', 'msg_1', usage(10_000))],
    long: [lineOf('claude-haiku-5-5', 'msg_2', usage(10_001))],
  });
  // 10k входа + 40k записи x1.25 + 50k чтения x0.1 = 65k токенов по цене входа.
  assert.equal(bySession.edge.cost.toFixed(9), ((65_000 * 0.1 + 1000 * 0.5) / 1e6).toFixed(9));
  assert.equal(bySession.long.cost.toFixed(9), ((65_001 * 0.5 + 1000 * 2.5) / 1e6).toFixed(9));
});

test('версия не из таблицы считается по новейшей в семействе и помечена в отчёте', (t) => {
  const sessions = {
    a: [
      lineOf('claude-opus-9-9', 'msg_1', { input_tokens: 1_000_000 }),
      lineOf(MODEL, 'msg_2', { input_tokens: 1_000_000 }),
      lineOf('<synthetic>', 'msg_3', { input_tokens: 0, output_tokens: 0 }),
    ],
  };
  const unknown = run(t, sessions).byModel['claude-opus-9-9'];
  assert.equal(unknown.pricedAs, 'claude-opus-5-6');
  assert.equal(unknown.cost, 4);
  const flagged = exec(t, sessions).split('\n').filter((s) => s.includes('нет в таблице цен'));
  assert.equal(flagged.length, 1, 'помечена только незнакомая модель с расходом');
  assert.match(flagged[0], /claude-opus-9-9 .*claude-opus-5-6/);
});

test('доли в «ГДЕ ДЕНЬГИ» считаются в долларах, а не в токенах', (t) => {
  const out = exec(t, {
    a: [
      lineOf('claude-opus-5', 'msg_1', { input_tokens: 2_000_000 }), // $10
      lineOf('claude-sonnet-5-5', 'msg_2', { output_tokens: 1_000_000 }), // $10
    ],
  });
  assert.match(out, /output\s+50\.0%/);
  assert.match(out, /uncached in\s+50\.0%/);
});
