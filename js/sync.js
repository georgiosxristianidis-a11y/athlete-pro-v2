// @ts-check
import { supabase } from './supabase.js';
import { DB } from './db.js';
import { lwwWins } from './shared/lww.js';
import { mergeWorkoutExercises, pickWinner } from './shared/sync-merge.js';
import { getPrivacyMode } from './privacy.store.js';
import { isSecretKey } from './shared/sync-secrets.js';

/**
 * #GIO: Elite Sync Engine V2.1 — LWW Conflict Resolution
 * Resilient, batched, offline-capable sync with Last-Write-Wins semantics.
 *
 * LWW Strategy:
 *   Before upserting, fetch server `updated_at`. If server record is newer,
 *   skip — the remote wins. Local record wins only if its timestamp is strictly newer.
 *
 * Queue Deduplication:
 *   Multiple pushes for the same store+id collapse into a single task (latest wins).
 *
 * Keep-alive:
 *   Heartbeat every 10 min prevents anonymous Supabase session expiry.
 */
export const SyncManager = (() => {
  const QUEUE_KEY = 'ap-sync-queue';
  const PULL_CURSOR_KEY = 'ap-sync-pulled-at'; // high-water mark of server updated_at we've merged
  let _processing = false;
  let _pulling = false;
  let _status = 'idle'; // 'idle' | 'syncing' | 'error' | 'offline'
  let _keepAliveTimer = null;
  let _retryTimer = null;
  let _uiTimer = null;
  let _lastServerTime = 0;

  /** @typedef {{ store: string, data: any, timestamp: number, retry: number }} SyncTask */

  /**
   * Дверь наружу у этого модуля одна — `cloud`. Supabase SDK ходит своим `fetch`,
   * мимо `safeFetch()` из privacy.store.js, поэтому барьер приватности стоит здесь,
   * на самом выходе: в airgap любое обращение к `cloud.*` бросает AirgapBlocked до
   * запроса. Новая сетевая функция закрыта по построению; звать `supabase` в обход
   * запрещает test/sync-privacy-gate.test.js.
   *
   * Режим спрашивается на каждом обращении, а не на входе в функцию: согласие можно
   * отозвать, пока process() ждёт ответа, и следующий запрос уже не уйдёт.
   *
   * Барьер закрывает ОТПРАВКУ, а не запись в очередь: локальный журнал в localStorage
   * продолжает вестись (push ниже), и при возврате в Cloud накопленное доезжает.
   */
  function _netBlocked() {
    return getPrivacyMode() === 'airgap';
  }

  /** Сеть закрыта режимом приватности. Это не авария: ни статуса error, ни повторов. */
  class AirgapBlocked extends Error {
    constructor() { super('Sync is blocked in air-gapped mode'); }
  }

  /**
   * Обёртка SDK: проверка режима на чтении свойства и ещё раз на вызове (метод могли
   * сохранить в переменную до смены режима). Вложенные объекты (`auth`) — под ней же.
   * Построитель из `from()` не обёрнут: его нужно ждать в том же тике, где собрали.
   * @param {any} target
   * @returns {any}
   */
  function _gate(target) {
    return new Proxy(target, {
      get(obj, prop) {
        if (_netBlocked()) throw new AirgapBlocked();
        const value = obj[prop];
        if (typeof value === 'function') {
          return (...args) => {
            if (_netBlocked()) throw new AirgapBlocked();
            return value.apply(obj, args);
          };
        }
        return value && typeof value === 'object' ? _gate(value) : value;
      },
    });
  }
  const cloud = _gate(supabase);

  // ── Key extractor per store (for LWW deduplication) ─────────────────────
  function _recordKey(store, data) {
    if (store === 'workouts')    return `workouts::${data.id ?? data.timestamp}`;
    if (store === 'oneRM')       return `oneRM::${data.id}`;
    if (store === 'bodyMetrics') return `bodyMetrics::${data.id ?? data.timestamp}`;
    if (store === 'settings')    return `settings::${data.key}`;
    if (store === 'nutritionLogs') return `nutritionLogs::${data.id ?? data.timestamp}`;
    if (store === 'plannedWorkouts') return `plannedWorkouts::${data.id ?? data.timestamp}`;
    return `${store}::${JSON.stringify(data).slice(0, 60)}`;
  }

  /**
   * Add a record to the sync queue (deduplicates by LWW).
   * @param {string} store 
   * @param {any} data 
   */
  async function push(store, data) {
    if (!data) return;
    // Секреты не уезжают с устройства. Барьер стоит и в DB.Settings.set, здесь —
    // второй: очередь принимает записи и от прямых вызовов, мимо того барьера.
    if (store === 'settings' && isSecretKey(data.key)) return;

    const tasks = _loadQueue();
    const key = _recordKey(store, data);
    // Surgical Fix 2 & 3: Store only ID, and prevent LWW Clock Skew
    const id = (store === 'settings') ? data.key : (data.id ?? data.timestamp);
    const timestamp = Math.max(Date.now(), _lastServerTime + 1);
    const newTask = { store, id, timestamp, retry: 0, _key: key };

    // LWW deduplication: replace existing task for same key with newer data
    const existingIdx = tasks.findIndex(t => t._key === key);
    if (existingIdx >= 0) {
      tasks.splice(existingIdx, 1, newTask); // replace with latest
    } else {
      tasks.push(newTask);
    }
    _saveQueue(tasks);

    if (navigator.onLine) {
      process();
    } else {
      _status = 'offline';
      _updateUI();
    }
  }

  /**
   * Process all pending tasks in the queue with LWW conflict resolution.
   */
  async function process() {
    if (_processing || !navigator.onLine) return;

    const tasks = _loadQueue();
    if (!tasks.length) {
      _status = 'idle';
      _updateUI();
      return;
    }

    _processing = true;
    _status = 'syncing';
    _updateUI();

    // Get current user once
    let user = null;
    try {
      const { data: { user: u } } = await cloud.auth.getUser();
      user = u;
    } catch (err) {
      if (err instanceof AirgapBlocked) { // очередь ждёт возврата в Cloud, таймер не нужен
        _processing = false;
        _status = 'idle';
        _updateUI();
        return;
      }
      /* offline */
    }

    if (!user) {
      _processing = false;
      _status = 'offline';
      _updateUI();
      if (_retryTimer) clearTimeout(_retryTimer);
      _retryTimer = setTimeout(process, 15000);
      return;
    }

    // Group by store for batching
    const groups = {};
    tasks.forEach(t => {
      if (!groups[t.store]) groups[t.store] = [];
      groups[t.store].push(t);
    });

    const failed = [];
    let blocked = false; // airgap включили посреди прохода
    let pulledDown = false;

    for (const [store, storeTasks] of Object.entries(groups)) {
      try {
        const table = _mapStoreToTable(store);
        if (!table) continue;
        const keyColumn = _keyColumn(store);

        // ── LWW: fetch server timestamps for each record ─────────────────
        const ids = storeTasks
          .map(t => t.id)
          .filter(Boolean);

        let serverRowsMap = {};
        if (ids.length > 0) {
          const { data: serverRows, error: fetchError } = await cloud
            .from(table)
            .select('*')
            .eq('user_id', user.id)
            .in(keyColumn, ids);

          // Без ответа сервера «строки там нет» неотличимо от «не прочитали», и upsert
          // затёр бы более свежую запись. Задачи уходят в failed и ждут повтора.
          if (fetchError) throw fetchError;
          if (!Array.isArray(serverRows)) throw new Error('Sync read returned no rows array');

          serverRows.forEach(r => {
            serverRowsMap[r[keyColumn]] = r;
          });
        }

        const toSync = [];
        for (const t of storeTasks) {
          const freshData = await DB._getRaw(t.store, t.id);
          if (!freshData) continue; // Deleted locally
          t.data = freshData;

          const servRow = serverRowsMap[t.id];
          if (!servRow) {
            toSync.push(t);
            continue;
          }

          const servTs = new Date(servRow.updated_at).getTime();
          if (servTs > _lastServerTime) _lastServerTime = servTs; // Update safe time

          // CRDT-lite: Deep merge for workouts to prevent lost sets.
          // Удалённую на сервере не сливаем: bump метки оживил бы её, судит LWW ниже.
          if (store === 'workouts' && servRow.exercises && !servRow._deleted) {
            t.data.exercises = mergeWorkoutExercises(t.data.exercises, servRow.exercises, t.timestamp >= servTs);
            t.timestamp = Math.max(t.timestamp, servTs) + 1; // Bump timestamp so local wins the merge
            toSync.push(t);
          } else {
            // Standard LWW for non-nested stores (deviceId breaks timestamp ties)
            const localMeta = { updatedAt: t.timestamp, deviceId: t.data.deviceId ?? DB.getDeviceId() };
            const remoteMeta = { updatedAt: servTs, deviceId: servRow.device_id ?? servRow.deviceId };
            if (lwwWins(localMeta, remoteMeta)) {
              toSync.push(t);
            } else if (await _applyServerRow(store, servRow)) {
              pulledDown = true; // remote newer → sync down
            }
          }
        }

        if (toSync.length === 0) continue;

        const payload = toSync.map(t => {
          // CRDT meta lives locally; server schema has its own updated_at column
          const { updatedAt: _u, deviceId: _d, ...clean } = t.data;
          return {
            ...clean,
            user_id: user.id,
            updated_at: new Date(t.timestamp).toISOString(),
          };
        });

        const { error } = await cloud.from(table).upsert(payload, {
          onConflict: `${keyColumn},user_id`,
          ignoreDuplicates: false,
        });

        if (error) throw error;
        console.log('[Sync]');
      } catch (err) {
        if (err instanceof AirgapBlocked) blocked = true;
        else console.error('[Sync]');
        failed.push(...storeTasks);
      }
    }

    const currentQueue = _loadQueue();
    const newQueue = currentQueue.filter(t => {
      if (failed.some(f => f.store === t.store && f.id === t.id)) return true;
      const original = tasks.find(orig => orig.store === t.store && orig.id === t.id);
      if (!original) return true;
      if (t.timestamp > original.timestamp) return true;
      return false;
    });

    _saveQueue(newQueue);
    _processing = false;
    _status = failed.length && !blocked ? 'error' : 'idle';
    _updateUI();
    if (pulledDown) window.dispatchEvent(new CustomEvent('ap-sync-pulled'));

    if (failed.length && !blocked) {
      if (_retryTimer) clearTimeout(_retryTimer);
      _retryTimer = setTimeout(process, 10000);
    }
  }

  /* ════════════════════════════════════════════════════════
     PULL — download server changes and merge them into local IDB.
     This is the half that makes the engine converge: process() only
     pushes up; pull() brings other devices' edits down. Writes go
     through DB._putRaw/_delRaw (no _triggerSync) so a merged row is
     never re-queued as an upstream push (no echo loop).
     ════════════════════════════════════════════════════════ */

  /**
   * All synced stores (same set process() maps to tables).
   * До включения облака: в выгрузке supabase/rls.sql есть только `workouts` и
   * `nutrition_logs`. Таблиц `one_rm`, `body_metrics`, `settings`, `planned_workouts`
   * в базе нет — их сторы будут падать на чтении и ждать в очереди (карточка CLOUD-2).
   */
  const SYNCED_STORES = ['workouts', 'oneRM', 'bodyMetrics', 'settings', 'nutritionLogs', 'plannedWorkouts'];

  /**
   * Ключевая колонка стора — одна и та же в IDB и в таблице: у `settings` это `key`,
   * у остальных `id`. Таблице `settings` нужен unique (key, user_id): на нём стоит upsert.
   */
  function _keyColumn(store) {
    return store === 'settings' ? 'key' : 'id';
  }

  /** Map a server row (snake_case + server-only columns) back to the local record shape. */
  function _fromServerRow(servRow) {
    const { user_id: _uid, updated_at, device_id, ...rest } = servRow;
    const row = { ...rest };
    if (updated_at != null) row.updatedAt = new Date(updated_at).getTime();
    if (device_id != null) row.deviceId = device_id;
    return row;
  }

  /**
   * Pull server rows newer than our high-water mark and merge them locally.
   * Silent in air-gapped mode (the `cloud` gate throws) and requires auth.
   */
  async function pull() {
    if (_pulling || !navigator.onLine) return;

    let user = null;
    try {
      const { data: { user: u } } = await cloud.auth.getUser();
      user = u;
    } catch (_) { return; } // air-gapped / offline / not configured
    if (!user) return;

    _pulling = true;
    const since = Number(localStorage.getItem(PULL_CURSOR_KEY) || 0);
    let maxSeen = since;
    let touched = false;

    try {
      for (const store of SYNCED_STORES) {
        const table = _mapStoreToTable(store);
        if (!table) continue;

        let q = cloud.from(table).select('*').eq('user_id', user.id);
        if (since > 0) q = q.gt('updated_at', new Date(since).toISOString());
        const { data: rows, error } = await q;
        if (error) throw error;
        if (!rows || !rows.length) continue;

        for (const servRow of rows) {
          const servTs = new Date(servRow.updated_at).getTime();
          if (servTs > maxSeen) maxSeen = servTs;

          if (await _applyServerRow(store, servRow)) touched = true;
        }
      }

      // Advance the cursor only after a clean full sweep.
      if (maxSeen > since) localStorage.setItem(PULL_CURSOR_KEY, String(maxSeen));
      if (touched) window.dispatchEvent(new CustomEvent('ap-sync-pulled'));
    } catch (err) {
      // leave cursor unadvanced; next pull retries the window
      if (!(err instanceof AirgapBlocked)) console.error('[Sync] pull');
    } finally {
      _pulling = false;
    }
  }

  /**
   * Применить строку сервера к локальной базе — общий путь pull() и process().
   * Пишет через DB._putRaw/_delRaw (без _triggerSync), поэтому эха в очереди нет.
   * Локальная запись перечитывается здесь: за время запроса её могли поправить.
   * @param {string} store
   * @param {any} servRow
   * @returns {Promise<boolean>} true, если локальная база изменилась
   */
  async function _applyServerRow(store, servRow) {
    const remote = _fromServerRow(servRow);
    const key = remote[_keyColumn(store)];
    if (key == null) return false;
    // Симметрия к push: секрет, лежащий на сервере с прошлых версий,
    // не втягивается обратно в локальную базу.
    if (store === 'settings' && isSecretKey(key)) return false;

    const local = await DB._getRaw(store, key);
    // Remote must beat local to be applied (deviceId breaks ties deterministically).
    if (local && pickWinner(local, remote) === 'local') return false;

    if (remote._deleted) {
      await DB._delRaw(store, key);
      return true;
    }

    // Workouts: set-level merge so a set logged only locally survives the pull.
    if (store === 'workouts' && local && local.exercises && remote.exercises) {
      remote.exercises = mergeWorkoutExercises(local.exercises, remote.exercises, false);
    }

    await DB._putRaw(store, remote);
    return true;
  }

  /* ── Keep-alive: refresh anonymous session every 10 min ── */
  function _startKeepAlive() {
    if (_keepAliveTimer) return;
    _keepAliveTimer = setInterval(async () => {
      // В airgap таймер не гасим: тик упирается в `cloud` и молчит, а после возврата
      // в Cloud следующий же тик работает без перезахода.
      try {
        const { data: { session } } = await cloud.auth.getSession();
        if (session) {
          await cloud.auth.refreshSession();
          console.log('[Sync]', 'Session refreshed (keep-alive)');
          pull();      // periodic convergence: catch other devices' edits
          process();
        }
      } catch (e) {
        if (!(e instanceof AirgapBlocked)) console.error('[Sync]');
      }
    }, 10 * 60 * 1000); // 10 minutes
  }

  /* ── Internal Helpers ── */

  function _loadQueue() {
    try {
      return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    } catch { return []; }
  }

  function _saveQueue(tasks) {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(tasks));
  }

  function _mapStoreToTable(store) {
    const maps = {
      'workouts':    'workouts',
      'oneRM':       'one_rm',
      'bodyMetrics': 'body_metrics',
      'settings':    'settings',
      'nutritionLogs': 'nutrition_logs',
      'plannedWorkouts': 'planned_workouts'
    };
    return maps[store];
  }

  function _updateUI() {
    if (_uiTimer) clearTimeout(_uiTimer);
    _uiTimer = setTimeout(() => {
      window.dispatchEvent(new CustomEvent('ap-sync-status', { detail: { status: _status } }));
    }, 100);
  }

  // Listen for online recovery
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      console.log('[Sync]');
      pull();
      process();
    });
  }

  async function signIn() {
    // Анонимная сессия — это и есть право возить данные. В airgap движок не
    // выдаёт его себе сам: сперва осознанная смена режима в настройках.
    try {
      _status = 'syncing';
      _updateUI();
      const { data, error } = await cloud.auth.signInAnonymously();
      if (error) throw error;
      console.log('[Sync]');
      _startKeepAlive();
      pull();      // bring this device up to date before pushing local queue
      process();
      return data.user;
    } catch (err) {
      const blocked = err instanceof AirgapBlocked;
      if (!blocked) console.error('[Sync]');
      _status = blocked ? 'idle' : 'error';
      _updateUI();
      return null;
    }
  }

  async function signOut() {
    if (_keepAliveTimer) {
      clearInterval(_keepAliveTimer);
      _keepAliveTimer = null;
    }
    // В airgap бросает: отзыв сессии — тоже запрос. Молчаливый успех был бы ложью,
    // сессия осталась бы на месте; вызывающий покажет отказ.
    await cloud.auth.signOut();
    console.log('[Sync]');
    _status = 'idle';
    _updateUI();
  }

  /**
   * Get current queue length (for diagnostics).
   * @returns {number}
   */
  function queueLength() {
    return _loadQueue().length;
  }

  return { push, pull, process, getStatus: () => _status, queueLength, signIn, signOut };
})();
