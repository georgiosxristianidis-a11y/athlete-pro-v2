// @ts-check
/* ppl-capsule.js — PPL-CAPSULE (флаг 'ppl-capsule'), грузится import() из ppl-gauge.js. */
import { fmtVol } from './format.js';
import { tri } from '../locale.store.js';

/* ── PPL-CAPSULE (вариант A, решение Gio 17.12) ──
   Толстые сегменты-капсулы со скруглёнными концами, иконка внутри сегмента.
   Лидер в цвете и со свечением, остальные приглушены; разрыв лидера со
   вторым < BALANCED_PP п.п. — «Баланс ровный», приглушения нет. */
const C2 = { cx: 100, cy: 128, r: 80, sw: 26 };
export const BALANCED_PP = 5;
const ICONS = {
  push: 'M0 5V-5M-4 -1L0 -5L4 -1',
  pull: 'M0 -5V5M-4 1L0 5L4 1',
  legs: 'M-5 5H-2V1H1V-3H5',
};

function polar2(deg) {
  const a = (deg * Math.PI) / 180;
  return [C2.cx + C2.r * Math.cos(a), C2.cy - C2.r * Math.sin(a)];
}
function arc2(s, e) {
  const [x0, y0] = polar2(s), [x1, y1] = polar2(e);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${C2.r} ${C2.r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * Чистая раскладка: доли, лидер, ровный ли баланс. Экспорт ради теста.
 * @param {{push:number, pull:number, legs:number}} ppl
 */
export function pplCapsuleModel(ppl) {
  const order = ['push', 'pull', 'legs'].map(key => ({ key, val: Math.max(0, Number(ppl[key]) || 0) }));
  const total = order.reduce((s, o) => s + o.val, 0);
  const pct = order.map(o => (total ? (o.val / total) * 100 : 0));
  const sorted = [...pct].sort((a, b) => b - a);
  const leadIdx = total ? pct.indexOf(sorted[0]) : -1;
  const balanced = !total || sorted[0] - sorted[1] < BALANCED_PP;
  return { order, total, pct, lead: leadIdx < 0 ? null : order[leadIdx].key, balanced };
}

/**
 * Длины сегментов (град) строго по долям; доля короче minSpan дотягивается до
 * капсулы за счёт остальных пропорционально — иначе 42% и 25% выглядят равными.
 * @param {number[]} shares @param {number} drawable @param {number} minSpan
 */
export function capsuleSpans(shares, drawable, minSpan) {
  const raw = shares.map(f => f * drawable);
  const deficit = raw.reduce((d, s) => d + Math.max(0, minSpan - s), 0);
  const big = raw.filter(s => s > minSpan).reduce((a, s) => a + s, 0);
  return raw.map(s => (s <= minSpan ? minSpan : s - (big ? (deficit * s) / big : 0)));
}

/** @param {HTMLElement} mount @param {{push:number, pull:number, legs:number}} ppl @param {Record<string,string>} LABELS */
export function renderPplCapsule(mount, ppl, LABELS) {
  const m = pplCapsuleModel(ppl);
  const color = { push: 'var(--c-push)', pull: 'var(--c-pull)', legs: 'var(--c-legs)' };
  const present = m.order.filter(o => o.val > 0);
  const cap = ((C2.sw / 2) / C2.r) * (180 / Math.PI); // скругление в градусах
  const gap = present.length > 1 ? 2 * cap + 5 : 0;
  const minSpan = 2 * cap + 2;                         // крошечная доля — всё равно капсула
  const drawable = 180 - gap * (present.length - 1);
  const spans = capsuleSpans(present.map(o => o.val / m.total), drawable, minSpan);
  const fid = `pplc-glow-${mount.id || 'g'}`;

  let cur = 180, glow = '', segs = '';
  for (const [i, o] of present.entries()) {
    const span = spans[i];
    const d = arc2(cur - cap, cur - span + cap);
    const lit = m.balanced || o.key === m.lead;
    if (!m.balanced && lit) glow = `<path d="${d}" stroke="${color[o.key]}" class="pplc-glow" filter="url(#${fid})"/>`;
    const [ix, iy] = polar2(cur - span / 2);
    segs += `<g class="pplc-seg${lit ? '' : ' is-dim'}"><path d="${d}" stroke="${color[o.key]}"/>`
      + `<path d="${ICONS[o.key]}" class="pplc-ico" transform="translate(${ix.toFixed(2)} ${iy.toFixed(2)})"/></g>`;
    cur -= span + gap;
  }

  const head = !m.total
    ? tri('Нет тоннажа', 'No volume yet', 'Χωρίς όγκο')
    : m.balanced
      ? tri('Баланс ровный', 'Even balance', 'Ισορροπία')
      : `${LABELS[m.lead]} ${tri('лидирует', 'leads', 'προηγείται')}`;
  const tone = m.total && !m.balanced ? color[m.lead] : 'var(--c-text-2)';

  const legend = m.order.map((o, i) => `<div class="ppl-g-leg" style="--lc:${color[o.key]}">
      <div class="ppl-g-leg-top"><span class="ppl-g-dot"></span><span class="ppl-g-pct">${Math.round(m.pct[i])}%</span></div>
      <div class="ppl-g-leg-lbl">${LABELS[o.key]}</div>
      <div class="ppl-g-leg-vol">${fmtVol(o.val)} kg</div>
    </div>`).join('');

  mount.innerHTML = `
    <div class="ppl-gauge pplc" style="--lc:${tone}">
      <div class="pplc-head">
        <div class="pplc-title">${head}</div>
        <div class="pplc-total">${fmtVol(m.total)}<span class="pplc-unit">kg</span></div>
      </div>
      <svg class="pplc-svg" viewBox="0 0 200 142" role="img"
           aria-label="${tri('Баланс Push/Pull/Legs', 'Push/Pull/Legs balance', 'Ισορροπία Push/Pull/Legs')}, ${fmtVol(m.total)} kg">
        <defs><filter id="${fid}" filterUnits="userSpaceOnUse" x="-20" y="-20" width="240" height="182"><feGaussianBlur stdDeviation="7"/></filter></defs>
        <path d="${arc2(180, 0)}" class="pplc-track"/>
        ${glow}${segs}
      </svg>
      <div class="ppl-g-legend">${legend}</div>
    </div>`;
}
