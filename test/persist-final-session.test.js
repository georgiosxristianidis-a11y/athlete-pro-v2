// @ts-check
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { persistFinalSession, buildSessionSummary, State } from '../js/workout.store.js';
import { DB } from '../js/db.js';

beforeEach(async () => {
  await DB.clearAll();
});

afterEach(async () => {
  await DB.clearAll();
});

// ── Fixtures ────────────────────────────────────────────────────────────────

const baseState = () => ({
  type: 'push',
  startedAt: Date.now() - 3600000,
  plan: [],
  blockTimings: {},
});

const ex = (overrides = {}) => ({
  name: 'Bench Press',
  block: 'power',
  isUnilateral: false,
  isBW: false,
  noDb: false,
  sets: [],
  ...overrides,
});

const set = (w, r, done = true) => ({ weight: w, reps: r, done });

const noOneRM = async () => undefined;

async function persist(state, durationMs = 600_000) {
  const summary = await buildSessionSummary(state, durationMs, { oneRMLookup: noOneRM });
  await persistFinalSession(state, summary, durationMs);
  return summary;
}

// ── Workout row ──────────────────────────────────────────────────────────────

describe('persistFinalSession — Workouts row', () => {
  test('saves type, tonnage and duration matching the summary', async () => {
    const state = { ...baseState(), plan: [ex({ sets: [set(100, 5), set(100, 5)] })] };
    await persist(state, 600_000);
    const [row] = await DB.Workouts.getAll();
    assert.equal(row.type, 'push');
    assert.equal(row.tonnage, 1000);
    assert.equal(row.duration, 600_000);
  });

  test('Camera 4 (noDb) exercises never enter the saved row', async () => {
    const state = { ...baseState(), plan: [
      ex({ name: 'Bench', sets: [set(100, 5)] }),
      ex({ name: 'Plank', block: 'core', noDb: true, sets: [set(0, 60)] }),
    ] };
    await persist(state);
    const [row] = await DB.Workouts.getAll();
    assert.equal(row.exercises.length, 1);
    assert.equal(row.exercises[0].name, 'Bench');
  });

  test('tag survives onto the saved exercise only when present', async () => {
    const state = { ...baseState(), plan: [
      ex({ name: 'Bench', tag: 'AMRAP', sets: [set(100, 5)] }),
      ex({ name: 'Squat', sets: [set(100, 5)] }),
    ] };
    await persist(state);
    const [row] = await DB.Workouts.getAll();
    const bench = row.exercises.find((e) => e.name === 'Bench');
    const squat = row.exercises.find((e) => e.name === 'Squat');
    assert.equal(bench.tag, 'AMRAP');
    assert.equal('tag' in squat, false);
  });

  test('prs and blockTimings from the summary land on the saved row', async () => {
    const state = { ...baseState(),
      blockTimings: { power: { startedAt: 1000, endedAt: 1000 + 18 * 60_000 } },
      plan: [ex({ sets: [set(60, 8)] })],
    };
    const summary = await persist(state);
    const [row] = await DB.Workouts.getAll();
    assert.deepEqual(row.prs, summary.prs);
    assert.deepEqual(row.blockTimings, state.blockTimings);
  });
});

// ── Events log ───────────────────────────────────────────────────────────────

describe('persistFinalSession — Events log', () => {
  test('logs workout_complete with type and total tonnage', async () => {
    const state = { ...baseState(), plan: [ex({ sets: [set(50, 10)] })] };
    await persist(state);
    const [event] = await DB.Events.getAll();
    assert.equal(event.type, 'workout_complete');
    assert.equal(event.payload.type, 'push');
    assert.equal(event.payload.tonnage, 500);
  });
});

// ── OneRM updates ────────────────────────────────────────────────────────────

describe('persistFinalSession — OneRM updates', () => {
  test('updates 1RM from the best completed set per exercise', async () => {
    const state = { ...baseState(), plan: [
      ex({ name: 'Squat', sets: [set(90, 5), set(110, 3), set(100, 4)] }),
    ] };
    await persist(state);
    const record = await DB.OneRM.get('Squat');
    assert.equal(record.value, DB.OneRM.epley(110, 3));
  });

  test('AUD-L07: лучший подход = максимум e1RM, не самый тяжёлый (100x1 + 90x10 → 120)', async () => {
    const state = { ...baseState(), plan: [ex({ name: 'Bench', sets: [set(100, 1), set(90, 10)] })] };
    await persist(state);
    const record = await DB.OneRM.get('Bench');
    assert.equal(record.value, DB.OneRM.epley(90, 10));
  });

  test('Camera 4 (noDb) exercises never get a 1RM record', async () => {
    const state = { ...baseState(), plan: [
      ex({ name: 'Plank', block: 'core', noDb: true, sets: [set(0, 60)] }),
    ] };
    await persist(state);
    const record = await DB.OneRM.get('Plank');
    assert.equal(record, undefined);
  });

  test('an exercise with no completed sets does not touch 1RM', async () => {
    const state = { ...baseState(), plan: [
      ex({ name: 'Bench', sets: [set(100, 5, false)] }),
    ] };
    await persist(state);
    const record = await DB.OneRM.get('Bench');
    assert.equal(record, undefined);
  });
});

// ── AUD-L02 (+C07): повторный финиш не пишет дубль ──────────────────────────
// До: store не смотрел на фазу и не обнулял State (фазу сбрасывал только
// renderSelect) — второй оверлей сводки после двойного тапа «Завершить» писал
// вторую запись: задвоены тоннаж, недельный счёт, стрик, 1RM. На 1.27.262 три
// первых кейса красные.

describe('persistFinalSession — guard повторного финиша (AUD-L02)', () => {
  const summary = () => ({ totalTonnage: 1280, prs: [], sessionRpe: null });
  const rows = async () => (await DB.Workouts.getAll()).filter((w) => !w._deleted);
  const start = () =>
    Object.assign(State, {
      type: 'push',
      phase: 'active',
      startedAt: Date.now() - 3600000,
      plan: [ex({ sets: [set(80, 8), set(80, 8)] })],
      blockTimings: { power: 1200000 },
    });
  const finish = () => persistFinalSession(State, summary(), 3600, { oneRM: false });

  beforeEach(() => {
    Object.assign(State, { phase: 'select', plan: [], startedAt: 0, blockTimings: {} });
  });

  test('второй вызов после финиша — null, в журнале одна запись', async () => {
    start();
    assert.ok(await finish());
    State.phase = 'select'; // renderSelect() (render.js:232)
    assert.equal(await finish(), null);
    const all = await rows();
    assert.equal(all.length, 1, `ожидалась 1 тренировка, в журнале ${all.length}`);
    assert.equal(all[0].exercises.length, 1, 'запись несёт план, захваченный до сброса');
    assert.deepEqual(all[0].blockTimings, { power: 1200000 });
  });

  test('State обнулён синхронно, до первого await (C07: сторож видит конец)', async () => {
    start();
    const p = finish();
    assert.equal(State.phase, 'select');
    assert.deepEqual(State.plan, []);
    assert.equal(State.startedAt, 0);
    assert.deepEqual(State.blockTimings, {});
    await p;
  });

  test('два одновременных финиша — одна запись', async () => {
    start();
    const ids = await Promise.all([finish(), finish()]);
    assert.equal(ids.filter(Boolean).length, 1);
    assert.equal((await rows()).length, 1);
  });

  test('сбой save возвращает сессию в State, повтор пишет одну запись', async () => {
    start();
    const { plan, startedAt } = State;
    const orig = DB.Workouts.save;
    DB.Workouts.save = async () => {
      throw new Error('quota');
    };
    try {
      await assert.rejects(finish());
    } finally {
      DB.Workouts.save = orig;
    }
    assert.equal(State.phase, 'active');
    assert.equal(State.plan, plan);
    assert.equal(State.startedAt, startedAt);
    assert.ok(await finish());
    assert.equal((await rows()).length, 1);
  });

  test('отдельный объект (снимок спасения) guard не блокирует, State не трогает', async () => {
    const snap = { ...baseState(), plan: [ex({ sets: [set(60, 10)] })] };
    assert.ok(await persistFinalSession(snap, summary(), 3600, { oneRM: false }));
    assert.ok(await persistFinalSession(snap, summary(), 3600, { oneRM: false }));
    assert.equal(State.phase, 'select');
    assert.equal((await rows()).length, 2);
  });
});
