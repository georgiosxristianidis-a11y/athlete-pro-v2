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

const line = (id, usage, content = [], timestamp = '2027-01-01T10:00:00.000Z') => ({
  type: 'assistant',
  timestamp,
  message: { ...(id ? { id } : {}), model: MODEL, usage, content },
});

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
