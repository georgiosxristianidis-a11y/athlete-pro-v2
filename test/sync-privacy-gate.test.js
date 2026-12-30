/**
 * A11 — движок синка обязан молчать в air-gapped режиме.
 *
 * Корень находки: гейт приватности живёт в `safeFetch` (js/privacy.store.js),
 * а Supabase SDK ходит наружу своим собственным `fetch` — мимо обёртки.
 * Поэтому «сеть закрыта в airgap» держалось не на общем барьере, а на ручных
 * проверках режима в каждой функции js/sync.js. Такая проверка была ровно
 * одна — в `pull()`, с комментарием «mirror the push privacy gate» про
 * зеркало, которого не существовало: ни `process()`, ни keep-alive, ни
 * `signIn()` режим не спрашивали.
 *
 * Сценарий отказа: пользователь один раз вошёл в Cloud, потом переключился в
 * airgap. Сессия жива → очередь продолжает отгружать записи в Supabase.
 * Ломается не дефолт (новый пользователь и так airgap), а ОТЗЫВ согласия —
 * то есть ровно то действие, ради которого режим в приложении и есть.
 *
 * Гард поведенческий, а не по исходнику: шпион стоит на самом объекте
 * `supabase`, и тест спрашивает «сколько раз движок потянулся наружу», а не
 * «есть ли в файле нужная строка». Строку можно переставить, вызов — нет.
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'fake-indexeddb/auto'; // sync-down пишет в настоящую IDB-схему, а не в заглушку

/* ── Браузерное окружение, которого в node нет ────────────────────────────
   Ставится ДО импорта js/sync.js: модуль на верхнем уровне вешает слушатель
   'online', а очередь живёт в localStorage. */
const _ls = new Map();
globalThis.localStorage = /** @type {*} */ ({
  getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: (k) => _ls.delete(k),
  clear: () => _ls.clear(),
});
globalThis.window = /** @type {*} */ ({
  addEventListener() {},
  dispatchEvent() {},
});
// navigator в node есть, но без onLine: без этого process() выйдет по
// «оффлайн» и тест позеленеет, ничего не проверив.
Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });

const { supabase } = await import('../js/supabase.js');
const { getPrivacyMode, setPrivacyMode } = await import('../js/privacy.store.js');
const { SyncManager } = await import('../js/sync.js');
const { DB } = await import('../js/db.js');

const QUEUE_KEY = 'ap-sync-queue';

/** Каждое обращение к Supabase — строка в этом списке. Пустой список = тишина. */
let reached = [];
/** Ответы сервера на чтение по таблицам; нет записи — пустая таблица без ошибки. */
let server = {};
/** Что реально уехало наверх: { table, payload, onConflict }. */
let upserts = [];
/** Фильтры `.in()` на чтении: { table, column, ids }. */
let reads = [];

function installSpy() {
  reached = [];
  server = {};
  upserts = [];
  reads = [];
  const user = { id: 'user-under-test' };
  supabase.auth.getUser = async () => { reached.push('auth.getUser'); return { data: { user } }; };
  supabase.auth.getSession = async () => { reached.push('auth.getSession'); return { data: { session: { user } } }; };
  supabase.auth.refreshSession = async () => { reached.push('auth.refreshSession'); return { data: { session: null } }; };
  supabase.auth.signInAnonymously = async () => { reached.push('auth.signInAnonymously'); return { data: { user }, error: null }; };
  supabase.auth.signOut = async () => { reached.push('auth.signOut'); return { error: null }; };
  supabase.from = (table) => {
    reached.push(`from:${table}`);
    const rows = server[table] ?? { data: [], error: null };
    const chain = {
      select: () => chain, eq: () => chain, in: async (column, ids) => { reads.push({ table, column, ids }); return rows; }, gt: () => chain,
      upsert: async (payload, opts) => { reached.push(`upsert:${table}`); upserts.push({ table, payload, onConflict: opts?.onConflict }); return { data: null, error: null }; },
      then: (res) => res(rows), // прямой `await q` в pull()
    };
    return chain;
  };
}

/**
 * Гонит движок без планировщика.
 *
 * Негейтованный `process()` на каждой неудаче заводит retry-таймер на 10-15 с
 * и переставляет его снова и снова: без этой обёртки сломанный гейт не валит
 * тест, а вешает прогон насмерть — а зависший прогон читается как флак, не как
 * находка. Таймеры глушатся только на время вызова.
 */
async function runWithoutTimers(fn) {
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = /** @type {*} */ (() => undefined);
  try { return await fn(); }
  finally { globalThis.setTimeout = realSetTimeout; }
}

function seedQueue() {
  _ls.set(QUEUE_KEY, JSON.stringify([
    { store: 'workouts', id: 'w-1', timestamp: Date.now(), retry: 0, _key: 'workouts::w-1' },
  ]));
}

beforeEach(() => {
  _ls.clear();
  installSpy();
});

describe('A11: в air-gapped режиме движок синка не ходит в Supabase', () => {
  test('режим теста — действительно airgap (иначе проверять нечего)', () => {
    assert.equal(getPrivacyMode(), 'airgap',
      'дефолт приватности уехал — гард ниже потеряет смысл, его надо переписать под новый дефолт');
  });

  test('process() не отгружает очередь наружу', async () => {
    seedQueue();
    await runWithoutTimers(() => SyncManager.process());
    assert.deepEqual(reached, [],
      'очередь ушла в Supabase при airgap — отзыв согласия не работает. Достали: ' + reached.join(', '));
  });

  test('process() оставляет очередь на месте — это локальный журнал, не потеря', async () => {
    seedQueue();
    await runWithoutTimers(() => SyncManager.process());
    const queue = JSON.parse(_ls.get(QUEUE_KEY));
    assert.equal(queue.length, 1,
      'записи выброшены из очереди в airgap — при возврате в Cloud они не доедут');
  });

  test('pull() не тянет чужие правки с сервера', async () => {
    await runWithoutTimers(() => SyncManager.pull());
    assert.deepEqual(reached, [], 'pull() сходил наружу при airgap: ' + reached.join(', '));
  });

  test('signIn() не создаёт облачную сессию', async () => {
    await runWithoutTimers(() => SyncManager.signIn());
    assert.deepEqual(reached, [],
      'signIn() поднял анонимную сессию в airgap — движок сам себе выдал право возить данные');
  });

  test('push() продолжает вести локальную очередь', async () => {
    await runWithoutTimers(() => SyncManager.push('workouts', { id: 'w-2', timestamp: Date.now() }));
    const queue = JSON.parse(_ls.get(QUEUE_KEY) || '[]');
    assert.equal(queue.length, 1,
      'push() перестал писать в очередь — движок мёртв, и три теста выше зеленеют впустую');
    assert.deepEqual(reached, [], 'push() дёрнул сеть напрямую: ' + reached.join(', '));
  });

  test('signOut() не стучится в Supabase и не рапортует об успехе', async () => {
    await assert.rejects(() => runWithoutTimers(() => SyncManager.signOut()),
      'signOut() промолчал: сессия на месте, а интерфейс покажет «отключено»');
    assert.deepEqual(reached, [], 'signOut() сходил наружу при airgap: ' + reached.join(', '));
  });
});

/* ════════════════════════════════════════════════════════
   CLOUD-2: поведение движка в режиме cloud и на смене режима
   ════════════════════════════════════════════════════════ */

/** Ждёт условия, отдавая тики: движок запускает process()/pull() без await. */
async function until(cond, what) {
  for (let i = 0; i < 500; i++) {
    if (cond()) return;
    await new Promise((r) => setImmediate(r));
  }
  assert.fail('не дождались: ' + what);
}

/** Включает cloud и съедает хвост: сама смена режима — это запись настройки, она уезжает в синк. */
async function enterCloud() {
  await setPrivacyMode('cloud');
  await until(() => reached.includes('upsert:settings') && SyncManager.queueLength() === 0
    && SyncManager.getStatus() === 'idle', 'очередь после смены режима');
  installSpy();
}

/** Как runWithoutTimers, но возвращает задержки заведённых таймеров (retry — это ≥10 с). */
async function runCollectingTimers(fn) {
  const real = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = /** @type {*} */ ((_fn, ms) => { delays.push(ms); return undefined; });
  try { await fn(); } finally { globalThis.setTimeout = real; }
  return delays;
}

const T0 = Date.parse('2026-12-01T10:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const enqueue = (...tasks) => _ls.set(QUEUE_KEY, JSON.stringify(
  tasks.map(([store, id, timestamp]) => ({ store, id, timestamp, retry: 0, _key: `${store}::${id}` }))));
const queueIds = () => JSON.parse(_ls.get(QUEUE_KEY) || '[]').map((t) => t.id);

describe('CLOUD-2: сбой чтения сервера не превращается в запись поверх него', () => {
  beforeEach(enterCloud);
  afterEach(() => setPrivacyMode('airgap'));

  const broken = {
    'ошибка чтения': { data: null, error: new Error('timeout') },
    'ошибка вместе с пустым массивом': { data: [], error: new Error('partial') },
    'data: null без ошибки': { data: null, error: null },
    'data не массив': { data: {}, error: null },
  };
  for (const [name, answer] of Object.entries(broken)) {
    test(`${name}: 0 upsert, задача остаётся в очереди, заведён повтор`, async () => {
      await DB._putRaw('oneRM', { id: 'bench', value: 100, updatedAt: T0 });
      enqueue(['oneRM', 'bench', T0]);
      server.one_rm = answer;
      const delays = await runCollectingTimers(() => SyncManager.process());
      assert.deepEqual(upserts, [], 'upsert ушёл вслепую — более свежая строка сервера затёрта');
      assert.deepEqual(queueIds(), ['bench'], 'задача выброшена из очереди');
      assert.equal(SyncManager.getStatus(), 'error');
      assert.ok(delays.some((ms) => ms >= 10000), 'повтор не заведён');
    });
  }

  test('сбой одной таблицы не держит остальные', async () => {
    await DB._putRaw('oneRM', { id: 'bench', value: 100, updatedAt: T0 });
    await DB._putRaw('bodyMetrics', { id: 'm-1', weight: 80, timestamp: T0, updatedAt: T0 });
    enqueue(['oneRM', 'bench', T0], ['bodyMetrics', 'm-1', T0]);
    server.one_rm = { data: null, error: new Error('timeout') };
    await runWithoutTimers(() => SyncManager.process());
    assert.deepEqual(upserts.map((u) => u.table), ['body_metrics']);
    assert.deepEqual(queueIds(), ['bench']);
  });

  test('контроль: успешное чтение пустой таблицы запись пропускает', async () => {
    await DB._putRaw('oneRM', { id: 'bench', value: 100, updatedAt: T0 });
    enqueue(['oneRM', 'bench', T0]);
    await runWithoutTimers(() => SyncManager.process());
    assert.equal(upserts.length, 1, 'движок не пишет вообще — тесты выше зеленеют впустую');
    assert.deepEqual(queueIds(), []);
  });
});

describe('CLOUD-2: сервер новее — process() приносит строку в локальную базу', () => {
  beforeEach(enterCloud);
  afterEach(() => setPrivacyMode('airgap'));

  test('строка сервера записана локально, наверх ничего, эха в очереди нет', async () => {
    await DB._putRaw('oneRM', { id: 'bench', value: 100, updatedAt: T0 });
    enqueue(['oneRM', 'bench', T0]);
    server.one_rm = { data: [{ id: 'bench', value: 120, user_id: 'u', updated_at: iso(T0 + 5000) }], error: null };
    await runWithoutTimers(() => SyncManager.process());
    const row = await DB._getRaw('oneRM', 'bench');
    assert.equal(row.value, 120, 'свежая строка сервера не доехала — устройства разошлись');
    assert.equal(row.updatedAt, T0 + 5000);
    assert.equal(row.user_id, undefined, 'серверная колонка протекла в локальную запись');
    assert.deepEqual(upserts, []);
    assert.deepEqual(queueIds(), []);
  });

  test('удаление на сервере удаляет локально — и для тренировки с упражнениями', async () => {
    const exercises = [{ name: 'Bench', sets: [{ weight: 100, reps: 5 }] }];
    await DB._putRaw('oneRM', { id: 'bench', value: 100, updatedAt: T0 });
    await DB._putRaw('workouts', { id: 'w-1', timestamp: T0, type: 'push', exercises, updatedAt: T0 });
    enqueue(['oneRM', 'bench', T0], ['workouts', 'w-1', T0]);
    server.one_rm = { data: [{ id: 'bench', _deleted: true, updated_at: iso(T0 + 5000) }], error: null };
    server.workouts = { data: [{ id: 'w-1', _deleted: true, exercises, updated_at: iso(T0 + 5000) }], error: null };
    await runWithoutTimers(() => SyncManager.process());
    assert.equal((await DB._getRaw('oneRM', 'bench'))._deleted, true);
    assert.equal((await DB._getRaw('workouts', 'w-1'))._deleted, true, 'удалённая тренировка ожила через слияние подходов');
    assert.deepEqual(upserts, []);
  });

  test('правка, сделанная во время запроса, не затирается', async () => {
    await DB._putRaw('oneRM', { id: 'bench', value: 100, updatedAt: T0 });
    enqueue(['oneRM', 'bench', T0]);
    server.one_rm = { data: [{ id: 'bench', value: 120, updated_at: iso(T0 + 5000) }], error: null };
    await DB._putRaw('oneRM', { id: 'bench', value: 130, updatedAt: T0 + 9000 });
    await runWithoutTimers(() => SyncManager.process());
    assert.equal((await DB._getRaw('oneRM', 'bench')).value, 130);
  });

  test('локальная новее — уходит наверх, локальная база не тронута', async () => {
    await DB._putRaw('oneRM', { id: 'bench', value: 130, updatedAt: T0 + 9000 });
    enqueue(['oneRM', 'bench', T0 + 9000]);
    server.one_rm = { data: [{ id: 'bench', value: 120, updated_at: iso(T0) }], error: null };
    await runWithoutTimers(() => SyncManager.process());
    assert.equal(upserts[0]?.payload[0].value, 130);
    assert.equal((await DB._getRaw('oneRM', 'bench')).value, 130);
  });

  test('pull(): тот же путь применения — строка, удаление, секрет не втягивается', async () => {
    await DB._putRaw('oneRM', { id: 'squat', value: 1, updatedAt: T0 });
    server.one_rm = { data: [
      { id: 'pulled', value: 90, updated_at: iso(T0) },
      { id: 'squat', _deleted: true, updated_at: iso(T0 + 1) },
    ], error: null };
    server.settings = { data: [
      { key: 'gemini-key', value: 'x', updated_at: iso(T0) },
      { key: 'theme-test', value: 'dark', updated_at: iso(T0) },
    ], error: null };
    await runWithoutTimers(() => SyncManager.pull());
    assert.equal((await DB._getRaw('oneRM', 'pulled')).value, 90);
    assert.equal((await DB._getRaw('oneRM', 'squat'))._deleted, true);
    assert.equal(await DB._getRaw('settings', 'gemini-key'), undefined, 'секрет вернулся с сервера');
    assert.equal((await DB._getRaw('settings', 'theme-test')).value, 'dark');
  });
});

describe('CLOUD-3: settings синкается по `key`, остальные таблицы по `id`', () => {
  beforeEach(enterCloud);
  afterEach(() => setPrivacyMode('airgap'));

  test('чтение и upsert идут по ключу своей таблицы', async () => {
    await DB._putRaw('settings', { key: 'theme-test', value: 'dark', updatedAt: T0 });
    await DB._putRaw('oneRM', { id: 'bench', value: 100, updatedAt: T0 });
    enqueue(['settings', 'theme-test', T0], ['oneRM', 'bench', T0]);
    await runWithoutTimers(() => SyncManager.process());
    assert.deepEqual(reads, [
      { table: 'settings', column: 'key', ids: ['theme-test'] },
      { table: 'one_rm', column: 'id', ids: ['bench'] },
    ]);
    assert.deepEqual(upserts.map((u) => [u.table, u.onConflict]), [['settings', 'key,user_id'], ['one_rm', 'id,user_id']]);
    assert.equal(upserts[0].payload[0].key, 'theme-test');
    assert.equal('id' in upserts[0].payload[0], false, 'в таблице settings колонки id нет');
  });

  test('сервер новее: настройка приезжает вниз, а не затирается старой', async () => {
    await DB._putRaw('settings', { key: 'theme-test', value: 'dark', updatedAt: T0 });
    enqueue(['settings', 'theme-test', T0]);
    server.settings = { data: [{ key: 'theme-test', value: 'light', user_id: 'u', updated_at: iso(T0 + 5000) }], error: null };
    await runWithoutTimers(() => SyncManager.process());
    assert.deepEqual(upserts, [], 'строка сервера не найдена по key — старая настройка легла поверх новой');
    assert.equal((await DB._getRaw('settings', 'theme-test')).value, 'light');
    assert.deepEqual(queueIds(), []);
  });

  test('локальная новее: настройка уходит наверх', async () => {
    await DB._putRaw('settings', { key: 'theme-test', value: 'dark', updatedAt: T0 + 9000 });
    enqueue(['settings', 'theme-test', T0 + 9000]);
    server.settings = { data: [{ key: 'theme-test', value: 'light', updated_at: iso(T0) }], error: null };
    await runWithoutTimers(() => SyncManager.process());
    assert.equal(upserts[0]?.payload[0].value, 'dark');
  });
});

describe('CLOUD-2: барьер спрашивает режим на каждом обращении, а не на входе в функцию', () => {
  beforeEach(enterCloud);
  afterEach(() => setPrivacyMode('airgap'));

  test('airgap включён посреди process(): дальше ни запроса, очередь цела, повтор не заведён', async () => {
    await DB._putRaw('oneRM', { id: 'bench', value: 100, updatedAt: T0 });
    enqueue(['oneRM', 'bench', T0]);
    supabase.auth.getUser = async () => { await setPrivacyMode('airgap'); return { data: { user: { id: 'u' } } }; };
    const delays = await runCollectingTimers(() => SyncManager.process());
    assert.deepEqual(reached, [], 'согласие отозвано, а записи ушли: ' + reached.join(', '));
    assert.deepEqual(queueIds(), ['bench']);
    assert.notEqual(SyncManager.getStatus(), 'error', 'закрытая дверь — не авария');
    assert.ok(delays.every((ms) => ms < 10000), 'движок будит себя таймером в airgap');
  });

  test('тик keep-alive с живым таймером молчит после ухода в airgap', async () => {
    const real = globalThis.setInterval;
    /** @type {null | (() => Promise<void>)} */
    let tick = null;
    globalThis.setInterval = /** @type {*} */ ((fn) => { tick = fn; return 1; });
    try { await SyncManager.signIn(); } finally { globalThis.setInterval = real; }
    assert.ok(tick, 'signIn() не завёл keep-alive');
    await until(() => SyncManager.getStatus() === 'idle' && reached.includes('from:planned_workouts'), 'pull после входа');

    reached = [];
    await tick();
    assert.ok(reached.includes('auth.refreshSession'), 'контроль: в cloud тик обязан обновлять сессию');
    await until(() => reached.includes('from:planned_workouts'), 'pull на тике');

    await setPrivacyMode('airgap');
    reached = [];
    await tick();
    assert.deepEqual(reached, [], 'keep-alive стучится в Supabase в airgap: ' + reached.join(', '));

    await setPrivacyMode('cloud');
    await SyncManager.signOut(); // гасит таймер, чтобы тест не оставил состояние соседям
  });
});

/* ════════════════════════════════════════════════════════
   Структурный довесок: поведенческие тесты видят только те функции, что есть
   сегодня. Новая сетевая функция обязана пройти через `cloud` — мимо него в
   модуле нет ни одного имени, способного выйти в сеть.
   ════════════════════════════════════════════════════════ */
describe('CLOUD-2: в js/sync.js один выход наружу', () => {
  const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  /** Комментарии вырезаются: гард, зеленеющий на закомментированной строке, — не гард. */
  const strip = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  const source = strip(fs.readFileSync(path.join(REPO_ROOT, 'js/sync.js'), 'utf8'));

  /** Нарушения единственного выхода; пусто — всё идёт через шлюз. */
  function leaks(src) {
    const found = [];
    const rest = src
      .replace(/^import \{ supabase \} from '\.\/supabase\.js';$/m, '')
      .replace(/^\s*const cloud = _gate\(supabase\);$/m, '');
    if (/\bsupabase\b/i.test(rest)) found.push('supabase мимо шлюза');
    for (const re of [/\bfetch\s*\(/, /\bsafeFetch\b/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\bEventSource\b/, /\bsendBeacon\b/, /\bimport\s*\(/]) {
      if (re.test(rest)) found.push(String(re));
    }
    return found;
  }

  test('supabase в модуле встречается только в импорте и в шлюзе, другой сети нет', () => {
    assert.match(source, /const cloud = _gate\(supabase\);/, 'шлюз `cloud` исчез');
    assert.deepEqual(leaks(source), [], 'обращение к сети мимо airgap-барьера — зови cloud.*, не supabase.*');
  });

  test('сторож ловит свои поломки (baseline)', () => {
    for (const bad of ["await supabase.from('x').select('*');", "fetch('/x');", 'const s = supabase;', "await import('./supabase.js');", "navigator.sendBeacon('/x');"]) {
      assert.notDeepEqual(leaks(source + '\n' + bad), [], 'не пойман обход: ' + bad);
    }
  });

  test('_netBlocked закрыт именно на airgap, а не на что попало', () => {
    const decl = source.match(/function _netBlocked\(\)\s*\{([\s\S]*?)\}/);
    assert.ok(decl, 'в js/sync.js нет _netBlocked — гейт растащили по функциям, проверять нечего');
    assert.match(decl[1], /getPrivacyMode\(\)\s*===\s*'airgap'/,
      'единственная дверь гейта перестала спрашивать режим приватности');
  });
});
