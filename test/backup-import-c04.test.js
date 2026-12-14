// @ts-check
/**
 * AUD-C04 — импорт бэкапа.
 * (a) Файл неизвестной версии отклоняется: поля будущего формата здесь не понять.
 * (b) Метрика (вес/рост — PII) ложится в IDB шифром, как после Metrics.save,
 *     а не открытым текстом.
 * Worker-стаб отвечает «шифром» (base64), чтобы encryptAsync работал в Node.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

globalThis.Worker = /** @type {any} */ (
  class {
    /** @type {((e: any) => void) | null} */
    onmessage = null;
    /** @param {{ id: number, type: string, payload: any }} m */
    postMessage({ id, type, payload }) {
      const result =
        type === 'ENCRYPT'
          ? { encrypted: Buffer.from(JSON.stringify(payload)).toString('base64'), iv: 'iv' }
          : JSON.parse(Buffer.from(payload.encrypted, 'base64').toString());
      queueMicrotask(() => this.onmessage?.({ data: { id, type: 'SUCCESS', result } }));
    }
    terminate() {}
  }
);

const { DB } = await import('../js/db.js');
const { Backup, BACKUP_VERSION } = await import('../js/db/backup.js');
const { getAll, S } = await import('../js/db/core.js');

/** @param {unknown} [version] */
const file = (version) =>
  JSON.stringify({
    ...(version === undefined ? {} : { version }),
    workouts: [],
    orm: [],
    settings: {},
    plans: [],
    metrics: [{ weight: 82.5, height: 180, bmi: 25.5, timestamp: 1765000000000 }],
  });

beforeEach(async () => {
  await DB.clearAll();
});

test('C04a: бэкап будущей версии отклоняется и ничего не пишет', async () => {
  await assert.rejects(() => Backup.import(file(99)), /version/i);
  await assert.rejects(() => Backup.import(file('1')), /version/i);
  assert.equal((await getAll(S.METRICS)).length, 0);
});

test('C04a: текущая версия и файл без поля (старый экспорт) принимаются', async () => {
  assert.equal(BACKUP_VERSION, 1);
  assert.equal(await Backup.import(file(1)), true);
  assert.equal(await Backup.import(file()), true);
});

test('C04b: импортированная метрика лежит шифром и читается обратно', async () => {
  await Backup.import(file(1));
  const raw = await getAll(S.METRICS);
  assert.equal(raw.length, 1);
  assert.equal(raw[0].weight, undefined, `вес открытым текстом: ${JSON.stringify(raw[0])}`);
  assert.equal(raw[0].height, undefined);
  assert.ok(raw[0]._encrypted && raw[0]._iv, 'нет _encrypted/_iv');
  assert.equal(raw[0].timestamp, 1765000000000, 'дата замера сохраняется');

  const [m] = await DB.Metrics.getAll();
  assert.equal(m.weight, 82.5);
  assert.equal(m.height, 180);
});

test('C04b: экспорт → импорт сохраняет метрику (круг замкнут)', async () => {
  await Backup.import(file(1));
  const exported = await Backup.export();
  await DB.clearAll();
  await Backup.import(exported);
  const list = await DB.Metrics.getAll();
  assert.equal(list.length, 1);
  assert.equal(list[0].weight, 82.5);
});
