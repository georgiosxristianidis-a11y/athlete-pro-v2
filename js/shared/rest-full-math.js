// @ts-check
/** REST-FULL: арифметика экрана отдыха — без DOM, под node --test. */
export const TICKS = 60;

/** @param {number} secs */
export function fmtRest(secs) {
  const s = Math.max(0, secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** @param {number} secs @returns {'rest'|'last'|'over'} */
export function restPhase(secs) {
  if (secs <= 0) return 'over';
  return secs <= 10 ? 'last' : 'rest';
}

/** @param {number} secs @param {number} max */
export function litTicks(secs, max) {
  if (secs <= 0 || max <= 0) return 0;
  return Math.min(TICKS, Math.ceil((secs / max) * TICKS));
}

/**
 * Отдых кончился сам или его сняли? Последний тик не всегда 0: резервный
 * таймер обгоняет интервал. Секунда запаса — UNDO-2 стартует с дробной.
 * @param {number} secs @param {number} end epoch-ms @param {number} now epoch-ms
 */
export function ranOut(secs, end, now) {
  return secs <= 0 || now >= end - 1000;
}
