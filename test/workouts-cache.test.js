// Read-through кэш DB.Workouts.getAllRaw()/getAll(): одно чтение IDB на поколение,
// копия каждому вызову, сброс на любой записи в стор тренировок.
import { test, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import 'fake-indexeddb/auto';

const ROOT = path.resolve(import.meta.dirname, '..');
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => void mem.set(k, String(v)),
  removeItem: (k) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
};

let DB;
let setFlag;
let reads = 0;
const realGetAll = IDBIndex.prototype.getAll;

const session = (over = {}) => ({
  type: 'push',
  timestamp: 1000,
  tonnage: 1000,
  exercises: [{ name: 'Bench', sets: [{ weight: 100, reps: 10, done: true }] }],
  ...over,
});
const ids = async () => (await DB.Workouts.getAll()).map((w) => w.id);

before(async () => {
  ({ DB } = await import('../js/db.js'));
  ({ setFlag } = await import('../js/flags.js'));
});

beforeEach(async () => {
  await DB.clearAll();
  IDBIndex.prototype.getAll = function (...a) {
    if (this.objectStore.name === 'workouts') reads++;
    return realGetAll.apply(this, a);
  };
  reads = 0;
});

afterEach(() => {
  IDBIndex.prototype.getAll = realGetAll;
  setFlag('working-sets', false);
  setFlag('workouts-cache', true);
});

test('серия и параллельные вызовы — одно чтение IDB', async () => {
  await DB.Workouts.save(session());
  const lists = await Promise.all([DB.Workouts.getAll(), DB.Workouts.getAll(), DB.Workouts.getAllRaw()]);
  await DB.Workouts.getAll();
  await DB.Workouts.getAllRaw();
  assert.equal(reads, 1);
  for (const l of lists) assert.equal(l.length, 1);
});

test('правка и сортировка результата не портят кэш и соседний вызов', async () => {
  await DB.Workouts.save(session({ id: 'a', timestamp: 1 }));
  await DB.Workouts.save(session({ id: 'b', timestamp: 2 }));
  const [first, second] = await Promise.all([DB.Workouts.getAllRaw(), DB.Workouts.getAllRaw()]);
  first.reverse();
  first.push({ id: 'junk' });
  first[0].type = 'legs';
  first[0].exercises[0].sets[0].weight = 1;
  first[0].exercises.length = 0;

  for (const list of [second, await DB.Workouts.getAllRaw(), await DB.Workouts.getAll()]) {
    assert.deepEqual(list.map((w) => w.id), ['b', 'a']);
    assert.ok(list.every((w) => w.type === 'push' && w.exercises[0].sets[0].weight === 100));
  }
  assert.equal(reads, 1);
});

test('копия равна записи в IDB: Date, null, "__proto__" из чужого файла', async () => {
  const row = {
    ...session({ id: 'x', sessionRpe: null, at: new Date(5) }),
    ...JSON.parse('{"extra":{"__proto__":{"polluted":1},"n":[1,[2]]}}'),
  };
  await DB._putRaw('workouts', row);
  const [got] = await DB.Workouts.getAllRaw();
  assert.deepEqual(got, await DB._getRaw('workouts', 'x'));
  assert.ok(got.at instanceof Date);
  assert.equal(got.extra.polluted, undefined);
  assert.ok(Object.hasOwn(got.extra, '__proto__'));
});

test('working-sets переключается на горячем кэше, сырые данные не меняются', async () => {
  const sets = [40, 100].map((weight) => ({ weight, reps: 10, done: true })); // 40 — подводящий
  await DB.Workouts.save(session({ tonnage: 1400, exercises: [{ name: 'Bench', sets }] }));
  assert.equal((await DB.Workouts.getAll())[0].tonnage, 1400);
  setFlag('working-sets', true);
  assert.equal((await DB.Workouts.getAll())[0].tonnage, 1000);
  assert.equal((await DB.Workouts.getAllRaw())[0].tonnage, 1400);
  setFlag('working-sets', false);
  assert.equal((await DB.Workouts.getAll())[0].tonnage, 1400);
  assert.equal(reads, 1);

  // Снимок, прогретый при включённом флаге, тоже сырой: из него берётся бэкап.
  setFlag('working-sets', true);
  await DB.Workouts.update((await ids())[0], { note: 'x' });
  assert.equal((await DB.Workouts.getAll())[0].tonnage, 1000);
  assert.equal((await DB.Workouts.getAllRaw())[0].tonnage, 1400);
});

test('каждая запись видна следующему getAll()', async (t) => {
  const steps = {
    save: [() => DB.Workouts.save(session({ id: 'n' })), ['n', 'a']],
    update: [() => DB.Workouts.update('a', { type: 'legs' }), ['a'], 'legs'],
    delete: [() => DB.Workouts.delete('a'), []],
    deleteById: [() => DB.Workouts.deleteById('a'), []],
    clear: [() => DB.Workouts.clear(), []],
    _putRaw: [() => DB._putRaw('workouts', session({ id: 'n' })), ['n', 'a']],
    _delRaw: [() => DB._delRaw('workouts', 'a'), []],
    clearAll: [() => DB.clearAll(), []],
    import: [
      () => DB.Backup.import(JSON.stringify({ version: 1, workouts: [session({ id: 'n' })] })),
      ['n', 'a'],
    ],
  };
  for (const [name, [write, expected, type]] of Object.entries(steps)) {
    await t.test(name, async () => {
      await DB.clearAll();
      await DB.Workouts.save(session({ id: 'a', timestamp: 1 }));
      assert.deepEqual(await ids(), ['a']); // кэш прогрет
      await write();
      assert.deepEqual(await ids(), expected);
      if (type) assert.equal((await DB.Workouts.getAll())[0].type, type);
    });
  }
});

test('запись в чужой стор кэш не сбрасывает', async () => {
  await DB.Workouts.getAll();
  await DB.Settings.set('ap-x', 1);
  await DB.Workouts.getAll();
  assert.equal(reads, 1);
});

test('гонка: чтение, начатое до записи, не оседает в кэше и не достаётся тем, кто пришёл после', async () => {
  await DB.Workouts.save(session({ id: 'a', timestamp: 1 }));
  // Держим ответ IDB, пока не пройдёт запись.
  let release;
  const gate = new Promise((r) => (release = r));
  const counting = IDBIndex.prototype.getAll;
  let started;
  const reading = new Promise((r) => (started = r));
  IDBIndex.prototype.getAll = function (...a) {
    IDBIndex.prototype.getAll = counting;
    const req = counting.apply(this, a);
    const held = {};
    req.onsuccess = (e) => gate.then(() => held.onsuccess(e));
    started();
    return held;
  };
  const slow = DB.Workouts.getAll();
  await reading;
  await DB.Workouts.save(session({ id: 'b', timestamp: 2 }));
  const after = DB.Workouts.getAll(); // slow ещё в полёте
  assert.deepEqual((await after).map((w) => w.id), ['b', 'a']);
  release();
  assert.deepEqual((await slow).map((w) => w.id), ['a']);
  assert.deepEqual(await ids(), ['b', 'a']);
});

test('сбой чтения достаётся всем ждущим, но не кэшируется', async () => {
  await DB.Workouts.save(session({ id: 'a' }));
  const counting = IDBIndex.prototype.getAll;
  IDBIndex.prototype.getAll = () => {
    throw new Error('boom');
  };
  const res = await Promise.allSettled([DB.Workouts.getAll(), DB.Workouts.getAll()]);
  assert.deepEqual(res.map((r) => r.status), ['rejected', 'rejected']);
  IDBIndex.prototype.getAll = counting;
  assert.deepEqual(await ids(), ['a']);
});

test('запись другой вкладки сбрасывает кэш, своя — оповещает её', async () => {
  const peer = new BroadcastChannel('ap-idb-workouts');
  try {
    const heard = new Promise((r, no) => {
      const t = setTimeout(() => no(new Error('другая вкладка не узнала о записи')), 1000);
      peer.onmessage = () => r(clearTimeout(t));
    });
    await DB.Workouts.save(session({ id: 'a', timestamp: 1 }));
    await heard;
    await DB.Workouts.getAll();
    assert.equal(reads, 1);
    peer.postMessage(1);
    for (let i = 0; i < 100 && reads < 2; i++) {
      await new Promise((r) => setTimeout(r, 10));
      await DB.Workouts.getAll();
    }
    assert.equal(reads, 2);
  } finally {
    peer.close();
  }
});

test('браузер закрыл соединение сам: кэш сброшен, база открыта заново', async () => {
  const { openDB } = await import('../js/db/core.js');
  await DB.Workouts.save(session({ id: 'a' }));
  await ids();
  reads = 0;
  const conn = await openDB();
  conn.close();
  conn.onclose(); // fake-indexeddb это событие сам не шлёт
  assert.deepEqual(await ids(), ['a']);
  assert.equal(reads, 1);
  assert.notEqual(await openDB(), conn);
});

test('clear() отвечает после коммита: поколение дальше не двигается', async () => {
  const { workoutsGen } = await import('../js/db/core.js');
  await DB.Workouts.save(session());
  await DB.Workouts.clear();
  const gen = workoutsGen();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(workoutsGen(), gen);
});

test('соединение умерло без onclose: переоткрытие из чужого стора сбрасывает кэш', async () => {
  const { openDB } = await import('../js/db/core.js');
  await DB.Workouts.save(session({ id: 'a' }));
  await ids();
  reads = 0;
  (await openDB()).close();
  await DB.Settings.get('ap-x');
  assert.deepEqual(await ids(), ['a']);
  assert.equal(reads, 1);
});

test('BroadcastChannel запрещён или падает: модуль грузится, запись сбрасывает кэш', async () => {
  const Real = globalThis.BroadcastChannel;
  const broken = {
    ctor: class { constructor() { throw new Error('SecurityError'); } },
    post: class { postMessage() { throw new Error('InvalidStateError'); } },
    none: undefined,
  };
  try {
    for (const [name, stub] of Object.entries(broken)) {
      globalThis.BroadcastChannel = stub;
      const core = await import(`../js/db/core.js?channel=${name}`);
      const store = await core.tx('workouts', 'readwrite');
      const before = core.workoutsGen();
      await core.req2pSafe(store.put(session({ id: name })), store.transaction);
      assert.equal(core.workoutsGen(), before + 1, name);
    }
  } finally {
    globalThis.BroadcastChannel = Real;
  }
});

test('рубильник workouts-cache: ON по умолчанию, OFF читает базу на каждый вызов', async () => {
  const { allFlags } = await import('../js/flags.js');
  mem.delete('ap-flag-workouts-cache');
  assert.equal(allFlags()['workouts-cache'], true);
  await DB.Workouts.save(session({ id: 'a', timestamp: 1 }));
  await DB.Workouts.save(session({ id: 'b', timestamp: 2 }));
  await ids();
  reads = 0;
  setFlag('workouts-cache', false);
  assert.deepEqual(await ids(), ['b', 'a']);
  await DB.Workouts.delete('b');
  assert.deepEqual((await DB.Workouts.getAllRaw()).map((w) => w.id), ['a']);
  assert.equal(reads, 2);
  setFlag('workouts-cache', true);
  assert.deepEqual(await ids(), ['a']);
});

test('транзакции открывает только openTx: запись мимо него оставит кэш протухшим', () => {
  const files = fs
    .readdirSync(path.join(ROOT, 'js'), { recursive: true })
    .map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.js') && !f.startsWith('vendor/') && f !== 'workers/crypto.worker.js');
  const hits = files.flatMap((f) => {
    const code = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...code.matchAll(/\.transaction\(/g)].map(() => f);
  });
  assert.deepEqual(hits, ['db/core.js']);
});
