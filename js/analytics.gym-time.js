// @ts-check
/* ════════════════════════════════════════════════════════
   analytics.gym-time.js — UX-2i, флаг 'gym-time' (решение Gio 15.12: 1A 2A 3A)
   Карточка «Время в зале» под «Прогрессом объёма»: «за тренировку» и «в неделю»,
   столбцы часов в языке графика объёма (нейтраль --c-text-2, лучшая полная корзина
   ярче, текущая штриховкой, норма пунктиром). Окно общее со `stats-range`.
   Данные считает стор (gymTimeSummary), здесь только DOM и canvas.
   ════════════════════════════════════════════════════════ */

import {
  gymTimeSummary,
  rangeStep,
  axisLabelMask,
  calendarWeekLabel,
  calendarMonthLabel,
} from './analytics.store.js';
import { tri, getLang } from './locale.store.js';
import { fmtDate } from './shared/format.js';

const H = 140;
/** @type {{workouts: any[], months: number}} */
let _last = { workouts: [], months: 3 };
/** @type {HTMLCanvasElement|null} */
let _observed = null;
let _width = 0;

/** @param {CSSStyleDeclaration} cs @param {string} name */
const tok = (cs, name) => cs.getPropertyValue(name).trim();

/** Часы одной цифрой после точки: 0.5, 4.2, 12. @param {number} ms */
const hours = (ms) => {
  const h = ms / 3600000;
  return h >= 10 ? String(Math.round(h)) : String(Math.round(h * 10) / 10);
};
const hUnit = () => tri('ч', 'h', 'ώ');

/**
 * Разметка карточки; сегмент окна — тот же `rangeSegHtml()`, что над графиком объёма.
 * @param {string} segHtml
 */
export function gymTimeCardHtml(segHtml) {
  const stat = (/** @type {string} */ id, /** @type {string} */ label) =>
    `<div class="gt-stat"><div class="gt-val" id="${id}">—</div><div class="gt-lbl">${label}</div></div>`;
  return `<div class="section-header stagger-item" style="margin-top:var(--sp-4); animation-delay: 0.15s">
        <span class="section-label">${tri('Время в зале', 'Time in the gym', 'Χρόνος στο γυμναστήριο')}</span>
      </div>
      <div class="chart-card stagger-item" id="an-gym-time" style="animation-delay: 0.15s"><div class="an-range-row">${segHtml}</div>
        <div class="gt-stats">${stat('gt-avg', tri('за тренировку', 'per workout', 'ανά προπόνηση'))}${stat('gt-week', tri('в неделю', 'per week', 'την εβδομάδα'))}</div>
        <canvas id="cv-gym-time" height="${H}"></canvas>
        <div class="gt-note" id="gt-note"></div>
      </div>`;
}

/**
 * Заполнить карточку; без хоста (флаг OFF, другой экран) — ничего.
 * @param {any[]} workouts
 * @param {number} months
 */
export function renderGymTime(workouts, months) {
  _last = { workouts: Array.isArray(workouts) ? workouts : [], months };
  const host = document.getElementById('an-gym-time');
  if (!host) return;
  const s = gymTimeSummary(_last.workouts, months);
  const set = (/** @type {string} */ id, /** @type {string} */ text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  set('gt-avg', s.avgMs ? `${Math.round(s.avgMs / 60000)} ${tri('мин', 'min', 'λεπ')}` : '—');
  set('gt-week', s.weekMs ? `${hours(s.weekMs)} ${hUnit()}` : '—');
  const parts = [];
  if (s.firstTimed != null) parts.push(`${tri('Считаем с', 'Counting from', 'Μετράμε από')} ${fmtDate(s.firstTimed, { day: 'numeric', month: 'short', year: 'numeric' })}`);
  if (s.untimed) parts.push(`${s.untimed} ${tri('без времени не входят', 'without time not counted', 'χωρίς χρόνο δεν μετράνε')}`);
  if (s.overLong) parts.push(`${s.overLong} ${tri('длиннее 4 ч не входят', 'over 4 h not counted', 'πάνω από 4 ώ δεν μετράνε')}`);
  set('gt-note', parts.join(' · '));
  draw(s, months);
}

/** @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y @param {number} w @param {number} h */
function bar(ctx, x, y, w, h) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, Math.min(4, h / 2));
  else ctx.rect(x, y, w, h);
}

/** @param {HTMLCanvasElement} canvas */
function watch(canvas) {
  if (_observed === canvas) return;
  _observed = canvas;
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (canvas.isConnected && canvas.offsetWidth && canvas.offsetWidth !== _width) renderGymTime(_last.workouts, _last.months);
    }).observe(canvas);
  }
}

/** @param {ReturnType<typeof gymTimeSummary>} s @param {number} months */
function draw(s, months) {
  const canvas = /** @type {HTMLCanvasElement|null} */ (document.getElementById('cv-gym-time'));
  if (!canvas) return;
  watch(canvas);
  const { buckets, bestIndex, normMs } = s;
  const monthly = rangeStep(months) === 'month';
  const lang = getLang();
  const labels = buckets.map((b) => {
    if (monthly) return b.partial ? tri('этот', 'this', 'αυτός') : calendarMonthLabel(b, lang);
    return b.partial ? tri('эта', 'this', 'αυτή') : calendarWeekLabel(b);
  });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute(
    'aria-label',
    `${tri('Время в зале', 'Time in the gym', 'Χρόνος στο γυμναστήριο')}: ` +
      buckets.map((b, i) => `${labels[i]} ${hours(b.tonnage)} ${hUnit()}`).join(', ')
  );

  const cs = getComputedStyle(document.documentElement);
  const c1 = tok(cs, '--c-text-1');
  const c2 = tok(cs, '--c-text-2');
  const fs1 = tok(cs, '--fs-1');
  const fontLabel = `${tok(cs, '--fw-bold')} ${fs1} ${tok(cs, '--font-main')}`;
  const fontValue = `${tok(cs, '--fw-black')} ${fs1} ${tok(cs, '--font-heading')}`;

  const W = canvas.offsetWidth || 320;
  _width = W;
  const dpr = devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const max = Math.max(...buckets.map((b) => b.tonnage), normMs || 0, 1);
  const mask = buckets.length <= 6 ? buckets.map(() => true) : axisLabelMask(buckets.length);
  const dense = buckets.length > 10;
  const pad = { t: 22, b: 24, l: 8, r: 8 };
  const slot = (W - pad.l - pad.r) / buckets.length;
  const gap = slot * 0.3;
  const chartH = H - pad.t - pad.b;
  ctx.textAlign = 'center';

  buckets.forEach((b, i) => {
    const x = pad.l + i * slot + gap / 2;
    const bw = slot - gap;
    const bh = b.tonnage ? Math.max(4, (b.tonnage / max) * chartH) : 2;
    const y = pad.t + chartH - bh;
    const isBest = i === bestIndex;
    ctx.fillStyle = c2;
    if (b.partial) {
      ctx.save();
      bar(ctx, x, y, bw, bh);
      ctx.globalAlpha = 0.06;
      ctx.fill();
      ctx.clip();
      ctx.globalAlpha = 0.4;
      ctx.strokeStyle = c2;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = -bh; k < bw; k += 5) {
        ctx.moveTo(x + k, y + bh);
        ctx.lineTo(x + k + bh, y);
      }
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.globalAlpha = isBest ? 0.85 : b.tonnage ? 0.32 : 0.16;
      bar(ctx, x, y, bw, bh);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (b.tonnage > 0 && (!dense || isBest || b.partial)) {
      ctx.fillStyle = isBest ? c1 : c2;
      ctx.font = fontValue;
      ctx.fillText(hours(b.tonnage), x + bw / 2, y - 6);
    }
    if (mask[i]) {
      ctx.fillStyle = b.partial ? c1 : c2;
      ctx.font = fontLabel;
      ctx.fillText(labels[i], x + bw / 2, H - 8);
    }
  });

  if (normMs) {
    const ny = pad.t + chartH - (normMs / max) * chartH;
    ctx.save();
    ctx.strokeStyle = c2;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pad.l, ny);
    ctx.lineTo(W - pad.r, ny);
    ctx.stroke();
    ctx.restore();
  }
}
