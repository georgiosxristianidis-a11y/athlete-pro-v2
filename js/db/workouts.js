// @ts-check
/* ════════════════════════════════════════════════════════
   db/workouts.js — WORKOUTS  (completed sessions)
   ════════════════════════════════════════════════════════ */

import { S, tx, req2p, req2pSafe, withMeta, workoutsGen, _triggerSync } from './core.js';
import { flag } from '../flags.js';
import { sessionWorkingTonnage } from '../shared/working-sets.js';

/**
 * WSET-1: при флаге 'working-sets' читатели видят тоннаж рабочих подходов
 * (без подводящих, пресса и поясницы). Копия — запись в IDB не меняется,
 * бэкап читает getAllRaw().
 * @param {any} w
 */
function view(w) {
  if (!w || !flag('working-sets')) return w;
  return { ...w, tonnage: sessionWorkingTonnage(w) };
}

/**
 * Копия записи из IDB. Не structuredClone: на 300 сессиях он почти так же дорог,
 * как само чтение базы (18 против 23 мс при CPU x4), ручной обход — 3 мс.
 * Spread, а не присваивание по ключу: свой ключ "__proto__" из чужого бэкапа
 * остаётся данными. Не простые объекты (Date, Map) уходят в structuredClone.
 * @param {any} v
 * @returns {any}
 */
function copy(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(copy);
  if (Object.getPrototypeOf(v) !== Object.prototype) return structuredClone(v);
  const out = { ...v };
  for (const k of Object.keys(out)) {
    if (out[k] !== null && typeof out[k] === 'object') out[k] = copy(out[k]);
  }
  return out;
}

/** Живые сессии прямо из IDB, новые первыми. @returns {Promise<any[]>} */
function readRaw() {
  return tx(S.WORKOUTS)
    .then((s) => req2p(s.index('timestamp').getAll()))
    .then((rows) => rows.reverse().filter((w) => !w._deleted));
}

/** @type {{ gen: number, list: Promise<any[]> }|null} */
let _snapshot = null;

/**
 * Сырые сессии одним чтением IDB на поколение. Хранится промис, поэтому
 * параллельные вызовы делят одно чтение; запись посреди чтения сдвигает
 * поколение, и его результат следующему вызову уже не достанется.
 * Наружу список отдавать только через copy().
 * @returns {Promise<any[]>}
 */
function snapshot() {
  const gen = workoutsGen();
  if (_snapshot && _snapshot.gen === gen) return _snapshot.list;
  const list = readRaw();
  const entry = { gen, list };
  _snapshot = entry;
  list.catch(() => {
    if (_snapshot === entry) _snapshot = null; // сбой не кэшируем
  });
  return list;
}

export const Workouts = {
  /**
   * Save a completed session. Returns new id.
   * @param {import('../db.js').WorkoutRecord} session
   * @returns {Promise<number>}
   */
  save(session) {
    session.timestamp = session.timestamp || Date.now();
    withMeta(session);
    return tx(S.WORKOUTS, 'readwrite').then((s) =>
      req2pSafe(s.add(session), s.transaction).then(() => {
        _triggerSync(S.WORKOUTS, session);
        return session.id;
      })
    );
  },

  /**
   * Active (non-tombstoned) session by id, or null.
   * @param {string|number} id
   * @returns {Promise<import('../db.js').WorkoutRecord|null>}
   */
  get(id) {
    return tx(S.WORKOUTS).then((s) => req2p(s.get(id)).then((r) => (r && !r._deleted ? view(r) : null)));
  },

  /**
   * Patch an existing session in place. Used when the calendar retags a day
   * so a completed session is never replaced by an empty stub. Returns the
   * updated record, or null when the id is missing or already tombstoned.
   * `id` in the patch is ignored — the primary key stays put.
   * @param {string|number} id
   * @param {Record<string, unknown>} patch
   * @returns {Promise<import('../db.js').WorkoutRecord|null>}
   */
  update(id, patch) {
    if (!patch || typeof patch !== 'object') return Promise.resolve(null);
    return tx(S.WORKOUTS, 'readwrite').then((s) =>
      req2p(s.get(id)).then((record) => {
        if (!record || record._deleted) return null;
        const { id: _ignore, ...safe } = patch;
        Object.assign(record, safe);
        withMeta(record);
        return req2pSafe(s.put(record), s.transaction).then(() => {
          _triggerSync(S.WORKOUTS, record);
          return record;
        });
      })
    );
  },

  /**
   * Get all sessions, sorted newest first.
   * @returns {Promise<import('../db.js').WorkoutRecord[]>}
   */
  getAll() {
    return this.getAllRaw().then((list) => list.map(view));
  },

  /**
   * Все сессии как лежат в IDB, новые первыми — для бэкапа (WSET-1).
   * Из кэша, но каждый вызов получает свою копию: её можно править и сортировать.
   * @returns {Promise<import('../db.js').WorkoutRecord[]>}
   */
  getAllRaw() {
    if (!flag('workouts-cache')) return readRaw();
    return snapshot().then(copy);
  },

  /**
   * Get last N sessions.
   * @param {number} n
   * @returns {Promise<import('../db.js').WorkoutRecord[]>}
   */
  getLast(n = 5) {
    return tx(S.WORKOUTS).then((s) => {
      const idx = s.index('timestamp');
      return new Promise((res, rej) => {
        const list = [];
        const req = idx.openCursor(null, 'prev');
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor && list.length < n) {
            if (!cursor.value._deleted) list.push(view(cursor.value));
            cursor.continue();
          } else {
            res(list);
          }
        };
        req.onerror = (e) => rej(e.target.error);
      });
    });
  },

  /**
   * Delete a workout by id.
   * @param {number} id
   * @returns {Promise<void>}
   */
  deleteById(id) {
    // Delegate to delete() so the edit-workout flow also queues a cloud tombstone.
    return this.delete(id);
  },

  /**
   * Get last session of a specific type (push/pull/legs).
   * @param {'push'|'pull'|'legs'} type
   * @returns {Promise<import('../db.js').WorkoutRecord|undefined>}
   */
  getLastByType(type) {
    return tx(S.WORKOUTS).then((s) => {
      const idx = s.index('type');
      const req = idx.openCursor(IDBKeyRange.only(type), 'prev');
      return new Promise((res, rej) => {
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) {
            res(null);
            return;
          }
          if (cursor.value._deleted) {
            cursor.continue();
          } else {
            res(view(cursor.value));
          }
        };
        req.onerror = (e) => rej(e.target.error);
      });
    });
  },

  /**
   * Weekly volume (kg) — last 7 days.
   * @returns {Promise<number>}
   */
  weeklyVolume() {
    const since = Date.now() - 7 * 86400000;
    return tx(S.WORKOUTS).then((s) => {
      const idx = s.index('timestamp');
      const req = idx.openCursor(IDBKeyRange.lowerBound(since));
      return new Promise((res) => {
        let total = 0;
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            if (!cursor.value._deleted) total += view(cursor.value).tonnage || 0;
            cursor.continue();
          } else {
            res(total);
          }
        };
      });
    });
  },

  /**
   * Monthly volume (kg) — last 30 days.
   * @returns {Promise<number>}
   */
  monthlyVolume() {
    const since = Date.now() - 30 * 86400000;
    return tx(S.WORKOUTS).then((s) => {
      const idx = s.index('timestamp');
      const req = idx.openCursor(IDBKeyRange.lowerBound(since));
      return new Promise((res) => {
        let total = 0;
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            if (!cursor.value._deleted) total += view(cursor.value).tonnage || 0;
            cursor.continue();
          } else {
            res(total);
          }
        };
      });
    });
  },

  /**
   * Sessions this calendar month.
   * @returns {Promise<number>}
   */
  monthlyCount() {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return tx(S.WORKOUTS).then((s) => {
      const idx = s.index('timestamp');
      return req2p(idx.getAll(IDBKeyRange.lowerBound(from))).then(
        (list) => list.filter((w) => !w._deleted).length
      );
    });
  },

  /**
   * PPL split totals: { push, pull, legs } tonnage.
   * @returns {Promise<{push: number, pull: number, legs: number}>}
   */
  async pplTonnage() {
    const r = { push: 0, pull: 0, legs: 0 };
    await Promise.all(
      ['push', 'pull', 'legs'].map(async (type) => {
        const s = await tx(S.WORKOUTS);
        const idx = s.index('type');
        const req = idx.openCursor(IDBKeyRange.only(type));
        return new Promise((res) => {
          req.onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
              if (!cursor.value._deleted) r[type] += view(cursor.value).tonnage || 0;
              cursor.continue();
            } else {
              res();
            }
          };
        });
      })
    );
    return r;
  },

  /**
   * Weekly tonnage per week for last N weeks (for chart).
   * @param {number} weeks
   * @returns {Promise<Array<{label: string, kg: number}>>}
   */
  weeklyTrend(weeks = 12) {
    return this.getAll().then((list) => {
      const buckets = Array.from({ length: weeks }, (_, i) => {
        const end = Date.now() - i * 7 * 86400000;
        const start = end - 7 * 86400000;
        return { label: `W-${i}`, start, end, tonnage: 0 };
      }).reverse();
      list.forEach((w) => {
        const b = buckets.find((b) => w.timestamp >= b.start && w.timestamp < b.end);
        if (b) b.tonnage += w.tonnage || 0;
      });
      return buckets;
    });
  },

  /** Delete one session by id. */
  delete(id) {
    return tx(S.WORKOUTS, 'readwrite').then((s) => {
      return req2p(s.get(id)).then((record) => {
        if (!record) return;
        record._deleted = true;
        withMeta(record);
        return req2pSafe(s.put(record), s.transaction).then(() => {
          _triggerSync(S.WORKOUTS, record);
        });
      });
    });
  },

  /** Wipe all sessions. Ждёт коммита: сразу после него бывает reload, а соседнюю
      вкладку оповещает именно коммит. */
  clear() {
    return tx(S.WORKOUTS, 'readwrite').then((s) => req2pSafe(s.clear(), s.transaction));
  },

  /**
   * Find and remove duplicate workouts based on timestamp and type.
   * Флаг 'dedupe-content': ключ несёт состав сессии и id импорта, иначе разные
   * сессии с одной датой (импорт) схлопывались в одну. OFF — прежний ключ.
   * @returns {Promise<number>} Number of duplicates removed.
   */
  async deduplicate() {
    const all = await this.getAll();
    const seen = new Set();
    const toDelete = [];
    // Динамически: db/workouts.js в бут-графе, статический импорт утянул бы модуль в первый кадр.
    const contentKey = flag('dedupe-content')
      ? (await import('../shared/workout-dedupe-key.js')).contentDedupeKey
      : null;

    for (const w of all) {
      const key = contentKey ? contentKey(w) : `${w.timestamp}-${w.type}`;
      if (seen.has(key)) {
        toDelete.push(w.id);
      } else {
        seen.add(key);
      }
    }

    if (toDelete.length > 0) {
      await Promise.all(toDelete.map((id) => this.delete(id)));
    }

    return toDelete.length;
  },
};
