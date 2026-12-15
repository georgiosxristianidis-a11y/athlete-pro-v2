// @ts-check
/* ════════════════════════════════════════════════════════
   analytics.store.js — Analytics data layer
   Calendar state, data fetching, formatters
   ════════════════════════════════════════════════════════ */

import { DB, startOfWeek } from './db.js';
import { estimate1RM } from './strength-engine.js';
import {
  calculateProgressionCurves,
  computeProgressionCacheKey,
} from './analytics.progression-curves.js';
import {
  getProgressionCurvesCache,
  setProgressionCurvesCache,
  PROGRESSION_CACHE_VERSION,
} from './db/progression-cache.js';
import { flag } from './flags.js';
import { warmupFlags } from './shared/working-sets.js';
import { canonicalKey, canonicalName } from './shared/exercise-identity.js';

/* ══════════════════════════════════════════════
   CALENDAR STATE
   ══════════════════════════════════════════════ */
const now = new Date();
let _calYear = now.getFullYear();
let _calMonth = now.getMonth();
/** @type {import('./db.js').WorkoutRecord[]} */
let _calWorkouts = [];

export const CalState = {
  /** @returns {number} */
  get year() {
    return _calYear;
  },
  /** @returns {number} */
  get month() {
    return _calMonth;
  },
  /** @returns {import('./db.js').WorkoutRecord[]} */
  get workouts() {
    return _calWorkouts;
  },
  /** @param {import('./db.js').WorkoutRecord[]} w */
  set workouts(w) {
    _calWorkouts = w;
  },
};

/* ══════════════════════════════════════════════
   NAVIGATION MUTATORS
   ══════════════════════════════════════════════ */

/**
 * Move calendar to previous month.
 * @returns {{ year: number, month: number }}
 */
export function calPrev() {
  _calMonth--;
  if (_calMonth < 0) {
    _calMonth = 11;
    _calYear--;
  }
  return { year: _calYear, month: _calMonth };
}

/**
 * Move calendar to next month.
 * @returns {{ year: number, month: number }}
 */
export function calNext() {
  _calMonth++;
  if (_calMonth > 11) {
    _calMonth = 0;
    _calYear++;
  }
  return { year: _calYear, month: _calMonth };
}

/**
 * Есть ли в сессии подходы — то, что нельзя стирать тапом по календарю (ANL-A1).
 * Пустая заглушка (`logged: true`, ноль упражнений) — единственное, что календарь вправе удалить.
 * @param {{ exercises?: Array<{ sets?: unknown[] }>, tonnage?: number }|null|undefined} w
 * @returns {boolean}
 */
export function workoutHasSets(w) {
  if (!w) return false;
  if ((w.tonnage || 0) > 0) return true;
  return Array.isArray(w.exercises) && w.exercises.some((e) => (e?.sets?.length || 0) > 0);
}

/**
 * Метка времени для заглушки дня календаря; `null` для будущего дня (ANL-A1:
 * тап по будущему не создаёт запись). Сегодня — не позже «сейчас»: полдень
 * утром был бы уже в будущем.
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {Date} [ref=new Date()]
 * @returns {number|null}
 */
export function calendarStubTimestamp(year, month, day, ref = new Date()) {
  const startOfTomorrow = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 1).getTime();
  const noon = new Date(year, month, day, 12, 0, 0).getTime();
  if (new Date(year, month, day).getTime() >= startOfTomorrow) return null;
  return Math.min(noon, ref.getTime());
}

/**
 * Newest workout per calendar day. Two sessions on the same date used to
 * overwrite each other in forEach order (oldest won because getAll is
 * newest-first); the cell then pointed at the wrong id for retag/remove.
 * @param {Array<{ id?: *, type?: string, timestamp?: number, _deleted?: boolean, exercises?: Array<{ sets?: unknown[] }>, tonnage?: number }>} workouts
 * @param {number} year
 * @param {number} month
 * @returns {Record<number, { type: string, id: *, timestamp: number, hasSets: boolean }>}
 */
export function calendarDayMarkers(workouts, year, month) {
  /** @type {Record<number, { type: string, id: *, timestamp: number, hasSets: boolean }>} */
  const days = {};
  for (const w of Array.isArray(workouts) ? workouts : []) {
    if (!w || w._deleted) continue;
    const d = new Date(w.timestamp);
    if (Number.isNaN(d.getTime())) continue;
    if (d.getFullYear() !== year || d.getMonth() !== month) continue;
    const day = d.getDate();
    const prev = days[day];
    const ts = w.timestamp || 0;
    if (!prev || ts >= prev.timestamp) {
      days[day] = { type: w.type, id: w.id, timestamp: ts, hasSets: workoutHasSets(w) };
    }
  }
  return days;
}

/**
 * Calendar type-button tap. A completed session must never be deleted and
 * replaced with an empty `logged: true` stub — that was wiping sets/PRs
 * when the user retagged a day or tapped the already-active type.
 * @param {{ type?: string, _deleted?: boolean }|null|undefined} existing
 * @param {string} nextType
 * @returns {'noop'|'retag'|'create'}
 */
export function resolveCalendarTypeTap(existing, nextType) {
  if (!existing || existing._deleted) return 'create';
  if (existing.type === nextType) return 'noop';
  return 'retag';
}

/**
 * Apply a calendar type tap. Retags in place when a row already exists.
 * @param {{ existingId?: string|number|null, type: string, timestamp: number }} p
 * @returns {Promise<{ action: 'noop'|'retag'|'create', id?: * }>}
 */
export async function applyCalendarTypeTap({ existingId, type, timestamp }) {
  const existing =
    existingId != null && existingId !== '' ? await DB.Workouts.get(existingId) : null;
  const action = resolveCalendarTypeTap(existing, type);
  if (action === 'noop') return { action };
  if (action === 'retag' && existingId != null && existingId !== '') {
    await DB.Workouts.update(existingId, { type });
    return { action, id: existingId };
  }
  // ANL-A1: стор тоже не пишет заглушку в будущее — вид может ошибиться.
  const t = new Date();
  if (timestamp >= new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1).getTime()) {
    return { action: 'noop' };
  }
  const id = await DB.Workouts.save({
    type,
    timestamp,
    duration: 0,
    tonnage: 0,
    exercises: [],
    logged: true,
  });
  return { action: 'create', id };
}

/**
 * Remove a logged workout from the calendar day picker. Сессия с подходами не
 * удаляется никогда (ANL-A1) — вернуть `null`. Иначе — снимок удалённой записи
 * для `restoreCalendarEntry` («Вернуть» в тосте).
 * @param {string|number|null|undefined} existingId
 * @returns {Promise<Record<string, any>|null>}
 */
export async function removeCalendarEntry(existingId) {
  if (existingId == null || existingId === '') return null;
  const record = await DB.Workouts.get(existingId);
  if (!record || workoutHasSets(record)) return null;
  await DB.Workouts.deleteById(existingId);
  return record;
}

/**
 * Вернуть удалённую заглушку: новая запись с тем же содержимым. Тот же id
 * нельзя — надгробие уже ушло в синк; новый id выдаёт `withMeta`.
 * @param {Record<string, any>|null|undefined} snapshot
 * @returns {Promise<*>}
 */
export async function restoreCalendarEntry(snapshot) {
  if (!snapshot) return null;
  const copy = { ...snapshot };
  for (const k of ['id', '_deleted', 'updatedAt', 'deviceId']) delete copy[k];
  return DB.Workouts.save(/** @type {any} */ (copy));
}

/* ══════════════════════════════════════════════
   PERIOD SELECTOR (AN-1)
   Rolling windows, not calendar-aligned — a calendar week/month would
   go near-empty right after it starts (e.g. "this week" on a Monday),
   which is a confusing default for a stats screen the user opens mid-week.
   ══════════════════════════════════════════════ */

/** @typedef {'week'|'month'|'3month'|'custom'} PeriodKey */
/** @typedef {{ from: number, to: number }} CustomRange */

export const PERIOD_DAYS = { week: 7, month: 30, '3month': 90 };
const PERIOD_STORAGE_KEY = 'ap-analytics-period';

/**
 * Resolve a period into an inclusive [since, until] epoch-ms window.
 * `until` is clamped to "now" so a stray future custom end-date can't pull
 * in workouts that shouldn't exist yet.
 * @param {PeriodKey} period
 * @param {CustomRange|null} [customRange]
 * @param {Date} [ref=new Date()]
 * @returns {{ since: number, until: number }}
 */
export function periodRange(period, customRange = null, ref = new Date()) {
  const now = ref.getTime();
  if (period === 'custom' && customRange) {
    return { since: customRange.from, until: Math.min(customRange.to, now) };
  }
  const days = PERIOD_DAYS[period] ?? PERIOD_DAYS.month;
  return { since: now - days * 86400000, until: now };
}

/**
 * Load the user's saved period choice. Falls back to 'month' (matches the
 * pre-AN-1 default) on first run or a corrupt/unknown stored value.
 * @returns {{ period: PeriodKey, customRange: CustomRange|null }}
 */
export function loadPeriodPref() {
  try {
    const raw = localStorage.getItem(PERIOD_STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.period === 'custom' && Number.isFinite(saved.from) && Number.isFinite(saved.to)) {
        return { period: 'custom', customRange: { from: saved.from, to: saved.to } };
      }
      if (Object.prototype.hasOwnProperty.call(PERIOD_DAYS, saved.period)) {
        return { period: saved.period, customRange: null };
      }
    }
  } catch {
    /* ignore — corrupt storage falls back to default */
  }
  return { period: 'month', customRange: null };
}

/**
 * @param {PeriodKey} period
 * @param {CustomRange|null} [customRange]
 */
export function savePeriodPref(period, customRange = null) {
  try {
    const payload =
      period === 'custom' && customRange
        ? { period, from: customRange.from, to: customRange.to }
        : { period };
    localStorage.setItem(PERIOD_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore — persistence is best-effort */
  }
}

/* ══════════════════════════════════════════════
   DATA FETCHING
   ══════════════════════════════════════════════ */

/**
 * Fetch all analytics data in one call.
 * @returns {Promise<{ workouts: import('./db.js').WorkoutRecord[], orms: import('./db.js').OneRMRecord[], metrics: import('./db.js').MetricsRecord[] }>}
 */
export async function fetchAllData() {
  const [workouts, orms, metrics] = await Promise.all([
    DB.Workouts.getAll(),
    DB.OneRM.getAll(),
    DB.Metrics.getAll(),
  ]);
  _calWorkouts = workouts;
  return { workouts, orms, metrics };
}

/**
 * ANL-A2: только тренировки — для перерисовки календаря и чипов после тапа по дню
 * (без OneRM и Metrics, которые экран не меняет).
 * @returns {Promise<import('./db.js').WorkoutRecord[]>}
 */
export async function fetchWorkoutsOnly() {
  const workouts = await DB.Workouts.getAll();
  _calWorkouts = workouts;
  return workouts;
}

/**
 * ANL-A2: клетка календаря — сегодня только при совпадении дня, месяца и года.
 * @param {number} year @param {number} month @param {number} day
 * @param {Date} [now]
 */
export function isCalendarToday(year, month, day, now = new Date()) {
  return now.getFullYear() === year && now.getMonth() === month && now.getDate() === day;
}

/**
 * ANL-A2: среднее время тренировки, мс. Заглушки календаря и импорт пишут
 * `duration: 0` — это «неизвестно», а не нулевая тренировка: в среднее не входят.
 * @param {Array<{ duration?: number }>} workouts
 * @returns {number} 0, если ни у одной тренировки нет длительности
 */
export function averageDurationMs(workouts) {
  const timed = (Array.isArray(workouts) ? workouts : []).filter(
    (w) => Number.isFinite(w?.duration) && w.duration > 0
  );
  return timed.length ? timed.reduce((s, w) => s + w.duration, 0) / timed.length : 0;
}

/**
 * Fetch weekly volume trend data.
 * @param {number} weeks
 * @returns {Promise<Array<{label: string, start: number, end: number, tonnage: number}>>}
 */
export async function fetchWeeklyTrend(weeks) {
  return DB.Workouts.weeklyTrend(weeks);
}

/**
 * Fetch PPL tonnage distribution.
 * @returns {Promise<{push: number, pull: number, legs: number}>}
 */
export async function fetchPPLTonnage() {
  return DB.Workouts.pplTonnage();
}

/* ══════════════════════════════════════════════
   PURE FORMATTERS
   ══════════════════════════════════════════════ */

// Volume formatting now lives in the shared format layer (2-3); re-exported
// here so existing `import { fmtVol } from './analytics.store.js'` keeps working.
export { fmtVol } from './shared/format.js';

/**
 * Format week label from a trend bucket's midpoint date.
 * @param {{ start: number, end: number, tonnage: number, label: string }} bucket
 * @returns {string}
 */
export function weekLabel(bucket) {
  const d = new Date(bucket.start + 3 * 86400000);
  return d.toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

/* ══════════════════════════════════════════════
   ANL-A3: календарные недели для графика объёма (флаг 'weekly-calendar')
   ══════════════════════════════════════════════ */

/** Сколько последних полных недель дают «норму» в бейдже графика. */
export const NORM_WEEKS = 4;

/**
 * Календарные недели пн–вс (локальное время) с тоннажем всех типов, включая custom.
 * В отличие от легаси `weeklyTrend` (скользящие 7 дней от «сейчас»), граница недели —
 * понедельник 00:00, поэтому тренировка в вс 23:59 и в пн 00:00 попадают в разные столбцы.
 * Последняя неделя — текущая, она всегда `partial` (ещё идёт).
 * @param {Array<{timestamp?: number, tonnage?: number}>} workouts
 * @param {number} [weeks=10]
 * @param {Date|number} [now=new Date()]
 * @returns {Array<{start: number, end: number, tonnage: number, partial: boolean}>} старые → новые
 */
export function calendarWeeks(workouts, weeks = 10, now = new Date()) {
  const ref = now instanceof Date ? now : new Date(now);
  const cur = new Date(startOfWeek(ref));
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    // setDate, не 7*86400000: переход на летнее время сдвинул бы границу на час
    const s = new Date(cur);
    s.setDate(s.getDate() - 7 * i);
    const e = new Date(s);
    e.setDate(e.getDate() + 7);
    out.push({ start: s.getTime(), end: e.getTime(), tonnage: 0, partial: i === 0 });
  }
  return fillTonnage(out, workouts);
}

/**
 * Разложить тоннаж тренировок по готовым корзинам [start, end).
 * @template {{start: number, end: number, tonnage: number}} B
 * @param {B[]} out
 * @param {Array<{timestamp?: number, tonnage?: number}>} workouts
 * @returns {B[]}
 */
function fillTonnage(out, workouts) {
  if (!out.length) return out;
  const from = out[0].start;
  const to = out[out.length - 1].end;
  for (const w of Array.isArray(workouts) ? workouts : []) {
    const ts = Number(w?.timestamp);
    if (!Number.isFinite(ts) || ts < from || ts >= to) continue;
    const b = out.find((x) => ts >= x.start && ts < x.end);
    if (b) b.tonnage += Number(w.tonnage) || 0;
  }
  return out;
}

/**
 * Лучшая полная неделя и норма. Неполная (текущая) неделя не участвует ни там, ни там.
 * Норма — среднее непустых среди последних NORM_WEEKS полных недель: пропущенная неделя
 * (отпуск, болезнь) — это не «обычный объём», ноль занижал бы планку.
 * @param {Array<{tonnage: number, partial: boolean}>} buckets
 * @returns {{ bestIndex: number, best: number, norm: number|null }} bestIndex −1, если полных непустых нет
 */
export function weekSummary(buckets) {
  const list = Array.isArray(buckets) ? buckets : [];
  let bestIndex = -1;
  let best = 0;
  list.forEach((b, i) => {
    if (!b.partial && b.tonnage > best) {
      best = b.tonnage;
      bestIndex = i;
    }
  });
  const recent = list
    .filter((b) => !b.partial)
    .slice(-NORM_WEEKS)
    .filter((b) => b.tonnage > 0);
  const norm = recent.length ? recent.reduce((s, b) => s + b.tonnage, 0) / recent.length : null;
  return { bestIndex, best, norm };
}

/**
 * Какие столбцы подписать: через один, считая справа — текущая неделя (последняя) подписана всегда.
 * @param {number} n
 * @returns {boolean[]}
 */
export function axisLabelMask(n) {
  return Array.from({ length: Math.max(0, n) }, (_, i) => (n - 1 - i) % 2 === 0);
}

/**
 * Подпись недели — дата понедельника «д.мм» (12.01): короче месяца словом и одинакова в ru/en/el.
 * @param {{ start: number }} bucket
 * @returns {string}
 */
export function calendarWeekLabel(bucket) {
  const d = new Date(bucket.start);
  return `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/* ══════════════════════════════════════════════
   UX-2h: окно графиков Stats 1/3/6/12 мес (флаг 'stats-range', решение Gio 15.12: 1A 2A 3A)
   ══════════════════════════════════════════════ */

/** Допустимые окна, месяцы. Битое хранилище → 3. */
export const RANGE_MONTHS = [1, 3, 6, 12];

/**
 * @param {unknown} raw
 * @returns {1|3|6|12}
 */
export function parseRangeMonths(raw) {
  const n = Number(raw);
  return RANGE_MONTHS.includes(n) ? /** @type {1|3|6|12} */ (n) : 3;
}

const RANGE_PREF_KEY = 'stats-range-months';

/** @returns {1|3|6|12} */
export function loadRangePref() {
  try {
    return parseRangeMonths(localStorage.getItem(RANGE_PREF_KEY));
  } catch {
    return 3;
  }
}

/** @param {number} months */
export function saveRangePref(months) {
  try {
    localStorage.setItem(RANGE_PREF_KEY, String(parseRangeMonths(months)));
  } catch {
    /* приватный режим — окно живёт до перезагрузки */
  }
}

/**
 * Шаг графика: календарные недели для 1/3 мес, календарные месяцы для 6/12.
 * @param {number} months
 * @returns {'week'|'month'}
 */
export function rangeStep(months) {
  return months <= 3 ? 'week' : 'month';
}

/**
 * Календарные месяцы (локальное время) с тоннажем; последний — текущий, `partial`.
 * @param {Array<{timestamp?: number, tonnage?: number}>} workouts
 * @param {number} [months=6]
 * @param {Date|number} [now=new Date()]
 * @returns {Array<{start: number, end: number, tonnage: number, partial: boolean}>} старые → новые
 */
export function calendarMonths(workouts, months = 6, now = new Date()) {
  const ref = now instanceof Date ? now : new Date(now);
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const s = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
    const e = new Date(ref.getFullYear(), ref.getMonth() - i + 1, 1);
    out.push({ start: s.getTime(), end: e.getTime(), tonnage: 0, partial: i === 0 });
  }
  return fillTonnage(out, workouts);
}

/**
 * Корзины графика объёма под окно: 1 мес → 5 недель, 3 мес → 13 недель, 6/12 → месяцы.
 * @param {Array<{timestamp?: number, tonnage?: number}>} workouts
 * @param {number} months
 * @param {Date|number} [now=new Date()]
 */
export function rangeBuckets(workouts, months, now = new Date()) {
  if (rangeStep(months) === 'month') return calendarMonths(workouts, months, now);
  return calendarWeeks(workouts, months <= 1 ? 5 : 13, now);
}

/**
 * Начало окна — та же граница, что у первой корзины графика объёма.
 * @param {number} months
 * @param {Date|number} [now=new Date()]
 * @returns {number}
 */
export function rangeSince(months, now = new Date()) {
  return rangeBuckets([], months, now)[0].start;
}

/**
 * Подпись месяца коротким словом на языке UI.
 * @param {{ start: number }} bucket
 * @param {string} lang
 * @returns {string}
 */
export function calendarMonthLabel(bucket, lang) {
  return new Date(bucket.start).toLocaleDateString(lang, { month: 'short' }).replace('.', '');
}

/* UX-2i: время в зале (флаг 'gym-time', решение Gio 15.12: 1A 2A 3A) */

/** Тренировка длиннее 4 ч — забытый таймер (потолка у `duration` нет): не входит никуда. */
export const GYM_TIME_MAX_MS = 4 * 3600000;

/**
 * Часы по корзинам окна (шаг и границы — `rangeBuckets`) и два числа карточки.
 * `duration` 0/не число (импорт, заглушки) и > 4 ч в среднее и сумму не входят — считаются отдельно.
 * «В неделю» — сумма окна на число недель от начала окна (или от первой тренировки с временем, если она позже) до `now`.
 * @param {Array<{timestamp?: number, duration?: number}>} workouts
 * @param {number} months 1/3/6/12
 * @param {Date|number} [now=new Date()]
 */
export function gymTimeSummary(workouts, months, now = new Date()) {
  const ref = now instanceof Date ? now : new Date(now);
  const buckets = rangeBuckets([], months, ref).map((b) => ({ ...b, tonnage: 0, count: 0 }));
  const from = buckets[0].start;
  const to = buckets[buckets.length - 1].end;
  let firstTimed = Infinity;
  let untimed = 0;
  let overLong = 0;
  let total = 0;
  let count = 0;
  for (const w of Array.isArray(workouts) ? workouts : []) {
    const ts = Number(w?.timestamp);
    if (!Number.isFinite(ts)) continue;
    const d = Number(w?.duration);
    const timed = Number.isFinite(d) && d > 0 && d <= GYM_TIME_MAX_MS;
    if (timed && ts < firstTimed) firstTimed = ts;
    if (ts < from || ts >= to) continue;
    if (!(Number.isFinite(d) && d > 0)) untimed++;
    else if (!timed) overLong++;
    else {
      const b = buckets.find((x) => ts >= x.start && ts < x.end);
      if (!b) continue;
      b.tonnage += d;
      b.count++;
      total += d;
      count++;
    }
  }
  const { bestIndex, norm } = weekSummary(buckets);
  const start = Math.max(from, firstTimed === Infinity ? from : firstTimed);
  const weeks = Math.max(1, (ref.getTime() - start) / (7 * 86400000));
  return {
    /** Корзины старые → новые; `tonnage` — мс в зале (поле общее с weekSummary). */
    buckets,
    bestIndex,
    normMs: norm,
    avgMs: count ? total / count : 0,
    weekMs: count ? total / weeks : 0,
    firstTimed: firstTimed === Infinity ? null : firstTimed,
    untimed,
    overLong,
  };
}

/** Compound lifts to highlight in personal metrics (names match exercise / 1RM ids). */
const MAIN_LIFT_IDS = ['Bench Press', 'Squat', 'Deadlift', 'Overhead Press'];

/**
 * Simple training snapshot for personal metrics (scripts, console, or future UI).
 * IndexedDB stores one row per lift for 1RM — use Analytics / workouts for history charts.
 * @returns {Promise<{
 *   weekWorkouts: number,
 *   monthWorkouts: number,
 *   mainLifts: Array<{ id: string, oneRM: number | null, updatedAt: number | null }>
 * }>}
 */
export async function getTrainingSnapshot() {
  const workouts = await DB.Workouts.getAll();
  const orms = await DB.OneRM.getAll();
  const now = Date.now();
  const weekMs = 7 * 86400000;
  const monthMs = 30 * 86400000;
  const weekWorkouts = workouts.filter((w) => w.timestamp >= now - weekMs).length;
  const monthWorkouts = workouts.filter((w) => w.timestamp >= now - monthMs).length;
  const byId = Object.fromEntries(orms.map((o) => [o.id, o]));
  const mainLifts = MAIN_LIFT_IDS.map((id) => {
    const r = byId[id];
    return { id, oneRM: r ? r.value : null, updatedAt: r ? r.timestamp : null };
  });
  return { weekWorkouts, monthWorkouts, mainLifts };
}

/**
 * Extract full chronological history and progression metrics for a single exercise.
 * @param {Array<import('./db.js').WorkoutRecord>} workouts
 * @param {string} exerciseName
 * @returns {{
 *   name: string,
 *   type: 'push'|'pull'|'legs',
 *   sessionsCount: number,
 *   totalSets: number,
 *   totalVolume: number,
 *   bestWeight: number,
 *   firstWeight: number,
 *   currentWeight: number,
 *   delta: number,
 *   best1RM: number,
 *   current1RM: number,
 *   sessions: Array<{
 *     id: string|number,
 *     timestamp: number,
 *     type: string,
 *     topWeight: number,
 *     est1RM: number,
 *     volume: number,
 *     sets: Array<{ weight: number, reps: number, done?: boolean }>
 *   }>,
 *   pts: Array<{ t: number, v: number, est1RM: number, volume: number }>
 * }}
 */
export function fetchExerciseHistory(workouts, exerciseName) {
  const normTarget = (exerciseName || '').trim().toLowerCase();
  if (!normTarget || !Array.isArray(workouts)) {
    return {
      name: exerciseName || '',
      type: 'push',
      sessionsCount: 0,
      totalSets: 0,
      totalVolume: 0,
      bestWeight: 0,
      firstWeight: 0,
      currentWeight: 0,
      delta: 0,
      best1RM: 0,
      current1RM: 0,
      sessions: [],
      pts: [],
    };
  }

  const targetKey = canonicalKey(exerciseName);
  const typeCounts = { push: 0, pull: 0, legs: 0 };
  const rawSessions = [];

  for (const w of workouts) {
    if (!w || !Array.isArray(w.exercises)) continue;
    for (const ex of w.exercises) {
      if (!ex || !ex.name) continue;
      // NAME-1: «Cable Row» и «Seated Cable Row» — одно движение; сравниваем по
      // каноническому ключу, а не по строке, иначе история 2023 не видна.
      const aliases = Array.isArray(ex.alias) ? ex.alias.map(canonicalKey) : [];
      if (canonicalKey(ex.name) !== targetKey && !aliases.includes(targetKey)) continue;

      if (w.type && Object.prototype.hasOwnProperty.call(typeCounts, w.type)) {
        typeCounts[w.type]++;
      }

      let topWeight = 0;
      let top1RM = 0;
      let sessionVolume = 0;
      let validSetsCount = 0;

      const sets = Array.isArray(ex.sets) ? ex.sets : [];
      // WSET-1: подводящие не идут в объём и счёт подходов. Топ-вес и e1RM
      // они не меняют — подводящий по определению легче рабочего.
      const warm = flag('working-sets') ? warmupFlags(sets) : null;
      for (const [i, s] of sets.entries()) {
        if (!s || s.done === false) continue;
        const weight = Number(s.weight) || 0;
        const reps = Number(s.reps) || 0;
        // A 0-rep set wasn't lifted — same rule as buildSeries on the Stats curve.
        if (reps > 0 && weight > topWeight) topWeight = weight;
        const e1rm = estimate1RM(weight, reps);
        if (e1rm > top1RM) top1RM = e1rm;
        if (warm?.[i]) continue;
        if (weight > 0 && reps > 0) {
          sessionVolume += weight * reps;
          validSetsCount++;
        } else if (reps > 0) {
          validSetsCount++;
        }
      }

      rawSessions.push({
        id: w.id,
        timestamp: w.timestamp || Date.now(),
        type: w.type || 'push',
        topWeight,
        est1RM: top1RM,
        volume: sessionVolume,
        validSetsCount,
        sets,
      });
      break;
    }
  }

  rawSessions.sort((a, b) => a.timestamp - b.timestamp);

  const dominantType = /** @type {'push'|'pull'|'legs'} */ (
    Object.entries(typeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'push'
  );

  let totalVolume = 0;
  let totalSets = 0;
  let bestWeight = 0;
  let best1RM = 0;

  for (const s of rawSessions) {
    totalVolume += s.volume;
    totalSets += s.validSetsCount;
    if (s.topWeight > bestWeight) bestWeight = s.topWeight;
    if (s.est1RM > best1RM) best1RM = s.est1RM;
  }

  const firstWeight = rawSessions.find((s) => s.topWeight > 0)?.topWeight || 0;
  const currentWeight = [...rawSessions].reverse().find((s) => s.topWeight > 0)?.topWeight || 0;
  const current1RM = [...rawSessions].reverse().find((s) => s.est1RM > 0)?.est1RM || 0;
  const delta = firstWeight > 0 && currentWeight > 0 ? currentWeight - firstWeight : 0;

  const pts = rawSessions
    .filter((s) => s.topWeight > 0)
    .map((s) => ({
      t: s.timestamp,
      v: s.topWeight,
      est1RM: s.est1RM,
      volume: s.volume,
    }));

  return {
    name: canonicalName(exerciseName),
    type: dominantType,
    sessionsCount: rawSessions.length,
    totalSets,
    totalVolume,
    bestWeight,
    firstWeight,
    currentWeight,
    delta,
    best1RM,
    current1RM,
    sessions: rawSessions,
    pts,
  };
}

const _inFlightProgressionCurves = new Map();

/**
 * Get cached progression curves or compute them freshly from workouts history,
 * storing the result in IndexedDB cache for offline-first performance.
 *
 * @param {Array<import('./db.js').WorkoutRecord>} workouts
 * @param {{ minMonths?: number, limit?: number, forceRefresh?: boolean }} [options]
 * @returns {Promise<import('./analytics.progression-curves.js').ExerciseProgressionCurve[]>}
 */
export async function getCachedOrComputeProgressionCurves(workouts, options = {}) {
  const safeWorkouts = Array.isArray(workouts) ? workouts : [];
  const key = computeProgressionCacheKey(safeWorkouts, options);
  const cacheKey = `curves:${key}`;

  if (!options?.forceRefresh) {
    if (_inFlightProgressionCurves.has(cacheKey)) {
      return _inFlightProgressionCurves.get(cacheKey);
    }

    try {
      const cached = await getProgressionCurvesCache(cacheKey);
      if (cached && cached.version === PROGRESSION_CACHE_VERSION && Array.isArray(cached.curves)) {
        return cached.curves;
      }
    } catch (e) {
      console.warn('[analytics.store] Failed to read progression cache, computing freshly', e);
    }
  }

  const computePromise = (async () => {
    // Compute fresh curves
    const curves = calculateProgressionCurves(safeWorkouts, options);

    // Asynchronously populate cache in IndexedDB
    try {
      await setProgressionCurvesCache({
        id: cacheKey,
        version: PROGRESSION_CACHE_VERSION,
        timestamp: Date.now(),
        workoutCount: safeWorkouts.length,
        curves,
      });
    } catch (e) {
      console.warn('[analytics.store] Failed to persist progression cache', e);
    }

    return curves;
  })();

  _inFlightProgressionCurves.set(cacheKey, computePromise);
  try {
    return await computePromise;
  } finally {
    _inFlightProgressionCurves.delete(cacheKey);
  }
}
