// @ts-check
/** REST-FULL: арифметика экрана отдыха, FLIP-морфа, свайпа и дыхания 4-2-6 — без DOM, под node --test. */
export const TICKS = 60;
export const BREATH_CYCLE_SEC = 12;
export const SWIPE_FLING_PX_MS = 0.5;
export const SWIPE_FLING_MIN_PX = 24;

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

/**
 * Фаза дыхательного ритма 4–2–6 (вдох 4с · пауза 2с · выдох 6с).
 * @param {number} elapsedSec
 * @returns {{ phase: 'inhale' | 'hold' | 'exhale', rem: number }}
 */
export function breathPhase(elapsedSec) {
  const t = ((elapsedSec % BREATH_CYCLE_SEC) + BREATH_CYCLE_SEC) % BREATH_CYCLE_SEC;
  if (t < 4) return { phase: 'inhale', rem: Math.ceil(4 - t) };
  if (t < 6) return { phase: 'hold', rem: Math.ceil(6 - t) };
  return { phase: 'exhale', rem: Math.ceil(BREATH_CYCLE_SEC - t) };
}

/**
 * Параметры FLIP-морфа экрана отдыха из прямоугольника Динамического Острова.
 * @param {{ left: number, top: number, width: number, height: number } | null | undefined} islandRect
 * @param {{ left: number, top: number, width: number, height: number } | null | undefined} hostRect
 * @returns {{ dx: number, dy: number, sx: number, sy: number } | null}
 */
export function islandMorphFromRects(islandRect, hostRect) {
  if (!islandRect || !hostRect) return null;
  if (islandRect.width < 4 || islandRect.height < 4 || hostRect.width < 40 || hostRect.height < 40) {
    return null;
  }
  const dx = islandRect.left + islandRect.width / 2 - (hostRect.left + hostRect.width / 2);
  const dy = islandRect.top + islandRect.height / 2 - (hostRect.top + hostRect.height / 2);
  const clampScale = (v) => Math.max(0.18, Math.min(0.85, v));
  return {
    dx: Math.round(dx),
    dy: Math.round(dy),
    sx: Number(clampScale(islandRect.width / hostRect.width).toFixed(3)),
    sy: Number(clampScale(islandRect.height / hostRect.height).toFixed(3)),
  };
}

/**
 * Закрыть экран отдыха по дистанции свайпа или скорости броска (как sheet.js).
 * @param {number} dy
 * @param {number} velocityPxMs
 * @param {number} [distThreshold=80]
 */
export function shouldDismissSwipe(dy, velocityPxMs, distThreshold = 80) {
  return dy >= distThreshold || (dy >= SWIPE_FLING_MIN_PX && velocityPxMs >= SWIPE_FLING_PX_MS);
}

/**
 * Прогрессивный сдвиг и масштаб при свайпе вниз (визуально стягивает к Острову).
 * @param {number} dy
 * @param {number} hostHeight
 * @returns {{ ty: number, scale: number }}
 */
export function swipeDragTransform(dy, hostHeight) {
  const safeDy = Math.max(0, dy);
  const progress = Math.min(1, safeDy / Math.max(240, hostHeight || 600));
  return {
    ty: Number((safeDy * 0.85).toFixed(1)),
    scale: Number((1 - progress * 0.14).toFixed(3)),
  };
}
