// @ts-check
/* ════════════════════════════════════════════════════════
   analytics.hero-header.js — Stats Premium Header + Scrub (ANL-HERO)
   ────────────────────────────────────────────────────────
   Mockup 1 v2 implementation behind flag 'stats-premium-header':
   - Flat-AIR period stepper + calendar jump (Tier 1, no backdrop-filter)
   - Sculptural Hero KPI (--fs-6) with honest period-over-period delta %
   - Sliding 4-way PPL segmented control on CSS linear() spring (--ease-spring-2)
   - Fritsch–Carlson monotoneCubicPath session chart with pointer/touch scrub
   - Top-3 working lifts card wired to analytics:openExercise
   ════════════════════════════════════════════════════════ */

import {
  computeHeroHeaderStats,
  HERO_TYPES,
  pickAxisIndices,
  stepHeroPeriod,
} from './analytics.hero.store.js';
import { monotoneCubicPath } from './shared/sparkline.js';
import { pplColor, pplColorAlpha } from './shared/ppl-color.js';
import { fmtDate, fmtWeight } from './shared/format.js';
import { html, raw, haptic } from './shared/utils.js';
import { getLang, t, tri } from './locale.store.js';
import { on } from './events.js';
import { flag } from './flags.js';

const SVG_W = 342;
const PLOT_L = 34;
const PLOT_R = 326;
const PLOT_T = 18;
const PLOT_B = 170;

const PERIOD_LABEL_KEY = {
  week: 'analytics.period_week',
  month: 'analytics.period_month',
  '3month': 'analytics.period_3month',
  custom: 'analytics.period_custom',
};

/** @type {'all'|'push'|'pull'|'legs'} */
let _type = 'all';
/** @type {Array<any>} */
let _workouts = [];
/** @type {import('./analytics.store.js').PeriodKey} */
let _period = 'month';
/** @type {import('./analytics.store.js').CustomRange|null} */
let _customRange = null;
/** @type {((nextPeriod: 'week'|'month'|'3month') => void)|null} */
let _onStepPeriod = null;

let _lastHeroTotal = 0;
let _countRaf = 0;
/** @type {Array<{ x: number, y: number, tonnage: number, timestamp: number }>} */
let _coords = [];
/** @type {MutationObserver|null} */
let _themeObs = null;

const _reducedMotion = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** @param {number} n */
function _fmtInt(n) {
  return Math.round(Number(n) || 0).toLocaleString(getLang());
}

function _allStrokeColor() {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return pplColor('push');
  }
  const v = getComputedStyle(document.documentElement).getPropertyValue('--c-chrome-h').trim();
  return (
    v ||
    getComputedStyle(document.documentElement).getPropertyValue('--c-text-1').trim() ||
    pplColor('push')
  );
}

/**
 * Resolve theme-safe palette for active filter ('all' | 'push' | 'pull' | 'legs').
 * @param {'all'|'push'|'pull'|'legs'} type
 */
function _paletteFor(type) {
  if (type === 'all') {
    const stroke = _allStrokeColor();
    return {
      idx: 0,
      stroke,
      text: 'var(--c-text-1)',
      pillBg: 'var(--c-surface-h)',
      pillBorder: 'var(--c-border-h)',
      ambient: 'var(--c-surface)',
    };
  }
  const idx = HERO_TYPES.indexOf(type);
  const hex = pplColor(type);
  return {
    idx: idx >= 0 ? idx : 1,
    stroke: hex,
    text: hex,
    pillBg: pplColorAlpha(type, 0.14),
    pillBorder: pplColorAlpha(type, 0.28),
    ambient: pplColorAlpha(type, 0.12),
  };
}

/** @param {'all'|'push'|'pull'|'legs'} type */
function _contextLabel(type) {
  const prefix =
    type === 'all'
      ? tri('Все PPL', 'All PPL', 'Όλα PPL')
      : type === 'push'
        ? 'Push'
        : type === 'pull'
          ? 'Pull'
          : 'Legs';
  return `${prefix} · ${tri('Тоннаж периода', 'Period tonnage', 'Όγκος περιόδου')}`;
}

/**
 * Animate hero number on user switch (≤260ms, skipped under prefers-reduced-motion).
 * @param {HTMLElement} el
 * @param {number} from
 * @param {number} to
 * @param {boolean} animate
 */
function _setHeroNumber(el, from, to, animate) {
  if (_countRaf) cancelAnimationFrame(_countRaf);
  if (!animate || _reducedMotion() || from === to || typeof requestAnimationFrame !== 'function') {
    el.textContent = _fmtInt(to);
    return;
  }
  const start = performance.now();
  const dur = 260;
  const step = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const eased = p === 1 ? 1 : 1 - Math.pow(2, -8 * p);
    el.textContent = _fmtInt(from + (to - from) * eased);
    if (p < 1) _countRaf = requestAnimationFrame(step);
  };
  _countRaf = requestAnimationFrame(step);
}

function _ensureSkeleton(mount) {
  if (mount.dataset.heroMounted === '1') return;
  mount.replaceChildren();
  mount.insertAdjacentHTML(
    'afterbegin',
    html`
      <section class="an-hero" aria-labelledby="an-hero-heading">
        <div class="an-hero-ambient" id="an-hero-ambient" aria-hidden="true"></div>

        <div class="an-hero-top">
          <div>
            <div class="an-hero-eyebrow">${t('analytics.title')}</div>
            <h2 class="an-hero-title" id="an-hero-heading">
              ${tri('Прогрессия', 'Progression', 'Πρόοδος')}
            </h2>
          </div>

          <div class="an-hero-actions">
            <div class="an-hero-stepper" role="group" aria-label="${t('analytics.period_title')}">
              <button
                type="button"
                class="an-hero-step-btn"
                data-action="analytics:heroPrev"
                aria-label="${tri('Предыдущий период', 'Previous period', 'Προηγούμενη περίοδος')}"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="12"
                  height="12"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.4"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                class="an-hero-period-lbl"
                id="an-hero-period-lbl"
                data-action="analytics:periodMenu"
              ></button>
              <button
                type="button"
                class="an-hero-step-btn"
                data-action="analytics:heroNext"
                aria-label="${tri('Следующий период', 'Next period', 'Επόμενη περίοδος')}"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="12"
                  height="12"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.4"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </button>
            </div>

            <button
              type="button"
              class="an-hero-cal-btn"
              data-action="${flag('cal-sheet') ? 'analytics:openCal' : 'analytics:heroCal'}"
              aria-label="${tri('К календарю', 'Jump to calendar', 'Μετάβαση στο ημερολόγιο')}"
            >
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="18" rx="4" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
            </button>
          </div>
        </div>

        <div class="an-hero-kpi">
          <div class="an-hero-kpi-head">
            <div class="an-hero-ctx-wrap">
              <span class="an-hero-live-dot" id="an-hero-live-dot" aria-hidden="true"></span>
              <span class="an-hero-ctx" id="an-hero-ctx"></span>
            </div>
            <span class="an-hero-delta" id="an-hero-delta" hidden></span>
          </div>

          <div class="an-hero-num-row">
            <span class="an-hero-val" id="an-hero-val">0</span>
            <span class="an-hero-unit">${tri('кг', 'kg', 'kg')}</span>
          </div>

          <div class="an-hero-meta">
            <span class="an-hero-meta-strong" id="an-hero-m1"></span>
            <span aria-hidden="true">·</span>
            <span id="an-hero-m2"></span>
            <span aria-hidden="true">·</span>
            <span class="an-hero-meta-strong" id="an-hero-m3"></span>
          </div>
        </div>

        <div class="an-hero-seg-track" id="an-hero-seg-track" role="tablist" aria-label="PPL">
          <div class="an-hero-seg-thumb" id="an-hero-seg-thumb" aria-hidden="true"></div>
          <button
            type="button"
            role="tab"
            class="an-hero-seg-item"
            data-action="analytics:heroSeg"
            data-hero-type="all"
          >
            ${tri('Все', 'All', 'Όλα')}
          </button>
          <button
            type="button"
            role="tab"
            class="an-hero-seg-item"
            data-action="analytics:heroSeg"
            data-hero-type="push"
          >
            Push
          </button>
          <button
            type="button"
            role="tab"
            class="an-hero-seg-item"
            data-action="analytics:heroSeg"
            data-hero-type="pull"
          >
            Pull
          </button>
          <button
            type="button"
            role="tab"
            class="an-hero-seg-item"
            data-action="analytics:heroSeg"
            data-hero-type="legs"
          >
            Legs
          </button>
        </div>

        <div class="an-hero-chart-wrap">
          <svg id="an-hero-svg" class="an-hero-svg" viewBox="0 0 342 196" role="img">
            <defs>
              <linearGradient id="an-hero-grad" x1="0" y1="0" x2="0" y2="1">
                <stop id="an-hero-g0" offset="0%" stop-opacity="0.28" />
                <stop id="an-hero-g1" offset="72%" stop-opacity="0.04" />
                <stop id="an-hero-g2" offset="100%" stop-opacity="0" />
              </linearGradient>
            </defs>

            <g class="an-hero-grid" aria-hidden="true">
              <line x1="34" y1="18" x2="334" y2="18" />
              <line x1="34" y1="68" x2="334" y2="68" />
              <line x1="34" y1="119" x2="334" y2="119" />
              <line x1="34" y1="170" x2="334" y2="170" />
            </g>

            <g id="an-hero-ylabels" class="an-hero-axis-y" aria-hidden="true"></g>

            <line
              id="an-hero-avg-line"
              class="an-hero-avg-line"
              x1="34"
              y1="110"
              x2="334"
              y2="110"
              aria-hidden="true"
            />
            <text
              id="an-hero-avg-lbl"
              class="an-hero-avg-lbl"
              x="334"
              y="104"
              text-anchor="end"
              aria-hidden="true"
            ></text>

            <path id="an-hero-area" d="" fill="url(#an-hero-grad)" />
            <path id="an-hero-line" class="an-hero-line" d="" fill="none" />

            <g id="an-hero-dots" aria-hidden="true"></g>
            <g id="an-hero-xlabels" class="an-hero-axis-x" aria-hidden="true"></g>
            <text
              id="an-hero-empty"
              class="an-hero-empty"
              x="184"
              y="98"
              text-anchor="middle"
            ></text>

            <line
              id="an-hero-scrub-beam"
              class="an-hero-scrub-beam"
              x1="0"
              y1="14"
              x2="0"
              y2="170"
              opacity="0"
              aria-hidden="true"
            />
            <g id="an-hero-scrub-dot" opacity="0" aria-hidden="true">
              <circle id="an-hero-scrub-halo" cx="0" cy="0" r="10" fill-opacity="0.2" />
              <circle id="an-hero-scrub-core" class="an-hero-scrub-core" cx="0" cy="0" r="4.2" />
            </g>

            <rect id="an-hero-hit" x="24" y="8" width="314" height="176" fill="transparent" />
          </svg>
        </div>

        <div class="an-hero-lifts chart-card" id="an-hero-lifts-card">
          <div class="an-hero-lifts-head">
            <span class="an-hero-lifts-title"
              >${tri('Ключевые движения', 'Key lifts', 'Βασικές κινήσεις')}</span
            >
            <span class="an-hero-lifts-sub"
              >${tri('Лучший рабочий сет', 'Best working set', 'Καλύτερο σετ')}</span
            >
          </div>
          <div class="an-hero-lifts-list" id="an-hero-lifts-list"></div>
        </div>
      </section>
    `
  );
  mount.dataset.heroMounted = '1';
  _wireScrub(mount);
  _watchTheme();
}

function _watchTheme() {
  if (_themeObs || typeof MutationObserver !== 'function' || typeof document === 'undefined')
    return;
  _themeObs = new MutationObserver(() => {
    const mount = document.getElementById('an-premium-hero');
    if (mount && !mount.hidden && mount.dataset.heroMounted === '1') {
      _paint(false);
    }
  });
  _themeObs.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
}

/** @param {HTMLElement} mount */
function _wireScrub(mount) {
  const hit = mount.querySelector('#an-hero-hit');
  if (!(hit instanceof SVGElement)) return;

  const onMove = (/** @type {PointerEvent} */ e) => {
    if (!_coords.length) return;
    const rect = hit.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * SVG_W;
    let nearest = _coords[0];
    let best = Math.abs(nearest.x - svgX);
    for (let i = 1; i < _coords.length; i++) {
      const d = Math.abs(_coords[i].x - svgX);
      if (d < best) {
        best = d;
        nearest = _coords[i];
      }
    }
    const beam = mount.querySelector('#an-hero-scrub-beam');
    const marker = mount.querySelector('#an-hero-scrub-dot');
    const ctxEl = mount.querySelector('#an-hero-ctx');
    const valEl = mount.querySelector('#an-hero-val');
    beam?.setAttribute('transform', `translate(${nearest.x.toFixed(1)}, 0)`);
    beam?.setAttribute('opacity', '1');
    marker?.setAttribute(
      'transform',
      `translate(${nearest.x.toFixed(1)}, ${nearest.y.toFixed(1)})`
    );
    marker?.setAttribute('opacity', '1');
    if (ctxEl) {
      const d = fmtDate(nearest.timestamp, { day: 'numeric', month: 'short' });
      ctxEl.textContent = `${tri('Сессия', 'Session', 'Συνεδρία')} · ${d}`;
    }
    if (valEl) {
      if (_countRaf) cancelAnimationFrame(_countRaf);
      valEl.textContent = _fmtInt(nearest.tonnage);
    }
  };

  const onLeave = () => {
    mount.querySelector('#an-hero-scrub-beam')?.setAttribute('opacity', '0');
    mount.querySelector('#an-hero-scrub-dot')?.setAttribute('opacity', '0');
    const ctxEl = mount.querySelector('#an-hero-ctx');
    const valEl = mount.querySelector('#an-hero-val');
    if (ctxEl) ctxEl.textContent = _contextLabel(_type);
    if (valEl) valEl.textContent = _fmtInt(_lastHeroTotal);
  };

  hit.addEventListener('pointerdown', onMove);
  hit.addEventListener('pointermove', onMove);
  hit.addEventListener('pointerup', onLeave);
  hit.addEventListener('pointerleave', onLeave);
  hit.addEventListener('pointercancel', onLeave);
}

/** @param {boolean} animate */
function _paint(animate) {
  const mount = document.getElementById('an-premium-hero');
  if (!mount || mount.dataset.heroMounted !== '1') return;

  const model = computeHeroHeaderStats(_workouts, {
    period: _period,
    customRange: _customRange,
    type: _type,
  });
  const pal = _paletteFor(_type);

  const periodLbl = mount.querySelector('#an-hero-period-lbl');
  if (periodLbl) periodLbl.textContent = t(PERIOD_LABEL_KEY[_period] || 'analytics.period_month');

  const ambient = /** @type {HTMLElement|null} */ (mount.querySelector('#an-hero-ambient'));
  if (ambient) {
    ambient.style.background = `radial-gradient(ellipse 85% 65% at 50% 0%, ${pal.ambient} 0%, transparent 72%)`;
  }

  const dot = /** @type {HTMLElement|null} */ (mount.querySelector('#an-hero-live-dot'));
  if (dot) dot.style.backgroundColor = pal.stroke;

  const ctxEl = mount.querySelector('#an-hero-ctx');
  if (ctxEl) ctxEl.textContent = _contextLabel(_type);

  const deltaEl = /** @type {HTMLElement|null} */ (mount.querySelector('#an-hero-delta'));
  if (deltaEl) {
    if (model.deltaPct === null) {
      deltaEl.hidden = true;
    } else {
      deltaEl.hidden = false;
      const up = model.deltaPct >= 0;
      const sign = up ? '+' : '';
      deltaEl.textContent = `${sign}${model.deltaPct.toFixed(1)}%`;
      deltaEl.classList.toggle('is-down', !up);
      if (up) {
        deltaEl.style.backgroundColor = pal.pillBg;
        deltaEl.style.borderColor = pal.pillBorder;
        deltaEl.style.color = pal.text;
      } else {
        deltaEl.style.backgroundColor = '';
        deltaEl.style.borderColor = '';
        deltaEl.style.color = '';
      }
    }
  }

  const valEl = /** @type {HTMLElement|null} */ (mount.querySelector('#an-hero-val'));
  if (valEl) _setHeroNumber(valEl, _lastHeroTotal, model.total, animate);
  _lastHeroTotal = model.total;

  const m1 = mount.querySelector('#an-hero-m1');
  const m2 = mount.querySelector('#an-hero-m2');
  const m3 = mount.querySelector('#an-hero-m3');
  const kgWord = tri('кг', 'kg', 'kg');
  if (m1) {
    m1.textContent = `${model.sessionsCount} ${tri('сессий', 'sessions', 'συνεδρίες')}`;
  }
  if (m2) {
    m2.textContent = `${tri('ср.', 'avg', 'μ.ό.')} ${_fmtInt(model.avg)} ${kgWord}`;
  }
  if (m3) {
    m3.textContent = `${model.prCount} PR`;
  }

  const thumb = /** @type {HTMLElement|null} */ (mount.querySelector('#an-hero-seg-thumb'));
  if (thumb) {
    thumb.style.transform = `translateX(${pal.idx * 100}%)`;
    thumb.style.backgroundColor = pal.pillBg;
    thumb.style.borderColor = pal.pillBorder;
  }

  mount.querySelectorAll('.an-hero-seg-item').forEach((btn) => {
    const el = /** @type {HTMLElement} */ (btn);
    const active = el.dataset.heroType === _type;
    el.setAttribute('aria-selected', active ? 'true' : 'false');
    el.classList.toggle('is-active', active);
    el.style.color = active ? pal.text : '';
  });

  // Chart update
  ['an-hero-g0', 'an-hero-g1', 'an-hero-g2'].forEach((id) => {
    mount.querySelector(`#${id}`)?.setAttribute('stop-color', pal.stroke);
  });

  const lineEl = /** @type {SVGPathElement|null} */ (mount.querySelector('#an-hero-line'));
  const areaEl = mount.querySelector('#an-hero-area');
  const avgLine = mount.querySelector('#an-hero-avg-line');
  const avgLbl = mount.querySelector('#an-hero-avg-lbl');
  const yG = mount.querySelector('#an-hero-ylabels');
  const xG = mount.querySelector('#an-hero-xlabels');
  const dotsG = mount.querySelector('#an-hero-dots');
  const emptyEl = mount.querySelector('#an-hero-empty');
  const svgEl = mount.querySelector('#an-hero-svg');

  svgEl?.setAttribute(
    'aria-label',
    `${_contextLabel(_type)}: ${_fmtInt(model.total)} ${kgWord} (${model.sessionsCount})`
  );
  mount.querySelector('#an-hero-scrub-halo')?.setAttribute('fill', pal.stroke);
  mount.querySelector('#an-hero-scrub-core')?.setAttribute('stroke', pal.stroke);
  mount.querySelector('#an-hero-scrub-beam')?.setAttribute('opacity', '0');
  mount.querySelector('#an-hero-scrub-dot')?.setAttribute('opacity', '0');

  // Y labels (top, mid-high, mid-low)
  if (yG) {
    const yTicks = [
      { y: 15, v: model.maxY },
      { y: 65, v: Math.round(model.maxY * 0.66) },
      { y: 116, v: Math.round(model.maxY * 0.33) },
    ];
    yG.replaceChildren();
    yG.insertAdjacentHTML(
      'afterbegin',
      yTicks.map((tk) => html`<text x="0" y="${tk.y}">${_fmtInt(tk.v)}</text>`).join('')
    );
  }

  const pts = model.points;
  const plotH = PLOT_B - PLOT_T;
  const plotW = PLOT_R - PLOT_L;
  const toY = (v) => PLOT_B - Math.min(1, Math.max(0, v / model.maxY)) * plotH;

  if (!pts.length) {
    _coords = [];
    lineEl?.setAttribute('d', '');
    areaEl?.setAttribute('d', '');
    avgLine?.setAttribute('opacity', '0');
    if (avgLbl) avgLbl.textContent = '';
    dotsG?.replaceChildren();
    xG?.replaceChildren();
    if (emptyEl) {
      emptyEl.textContent = tri(
        'Нет тренировок за выбранный фильтр',
        'No workouts for selected filter',
        'Δεν υπάρχουν προπονήσεις'
      );
    }
  } else {
    if (emptyEl) emptyEl.textContent = '';
    const avgY = toY(model.avg);
    avgLine?.setAttribute('y1', avgY.toFixed(1));
    avgLine?.setAttribute('y2', avgY.toFixed(1));
    avgLine?.setAttribute('stroke', pal.stroke);
    avgLine?.setAttribute('opacity', '0.35');
    if (avgLbl) {
      avgLbl.setAttribute('y', (avgY - 5).toFixed(1));
      avgLbl.setAttribute('fill', pal.stroke);
      avgLbl.textContent = `${tri('ср.', 'avg', 'μ.ό.')} ${_fmtInt(model.avg)}`;
    }

    _coords = pts.map((p, i) => ({
      x: pts.length === 1 ? (PLOT_L + PLOT_R) / 2 : PLOT_L + (i * plotW) / (pts.length - 1),
      y: toY(p.tonnage),
      tonnage: p.tonnage,
      timestamp: p.timestamp,
    }));

    if (_coords.length >= 2 && lineEl && areaEl) {
      const pathD = monotoneCubicPath(_coords);
      const firstX = _coords[0].x.toFixed(1);
      const lastX = _coords[_coords.length - 1].x.toFixed(1);
      lineEl.setAttribute('d', pathD);
      lineEl.setAttribute('stroke', pal.stroke);
      areaEl.setAttribute('d', `${pathD} L ${lastX},${PLOT_B} L ${firstX},${PLOT_B} Z`);

      if (animate && !_reducedMotion() && typeof lineEl.getTotalLength === 'function') {
        const len = lineEl.getTotalLength();
        if (len > 0 && typeof lineEl.animate === 'function') {
          lineEl.style.strokeDasharray = `${len}`;
          const anim = lineEl.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], {
            duration: 280,
            easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
          });
          anim.onfinish = () => {
            lineEl.style.strokeDasharray = '';
          };
        }
      }
    } else {
      lineEl?.setAttribute('d', '');
      areaEl?.setAttribute('d', '');
    }

    if (dotsG) {
      dotsG.replaceChildren();
      dotsG.insertAdjacentHTML(
        'afterbegin',
        _coords
          .map((c, i) => {
            const last = i === _coords.length - 1;
            return html`<circle
              cx="${c.x.toFixed(1)}"
              cy="${c.y.toFixed(1)}"
              r="${last ? '4' : '2.2'}"
              class="${last ? 'an-hero-dot-last' : ''}"
              fill="${last ? 'var(--c-bg)' : pal.stroke}"
              stroke="${pal.stroke}"
              stroke-width="${last ? '2.2' : '0'}"
              opacity="${last ? '1' : '0.7'}"
            />`;
          })
          .join('')
      );
    }

    if (xG) {
      const ticks = pickAxisIndices(_coords.length, 6);
      xG.replaceChildren();
      xG.insertAdjacentHTML(
        'afterbegin',
        _coords
          .map((c, i) => {
            if (!ticks.has(i)) return '';
            const anchor =
              _coords.length > 1 && i === _coords.length - 1
                ? 'end'
                : _coords.length > 1 && i === 0
                  ? 'start'
                  : 'middle';
            return html`<text x="${c.x.toFixed(1)}" y="190" text-anchor="${anchor}"
              >${fmtDate(c.timestamp, { day: 'numeric', month: 'short' })}</text
            >`;
          })
          .join('')
      );
    }
  }

  // Top-3 Key Lifts card
  const liftsList = mount.querySelector('#an-hero-lifts-list');
  if (liftsList) {
    liftsList.replaceChildren();
    if (!model.topLifts.length) {
      liftsList.insertAdjacentHTML(
        'afterbegin',
        html`<div class="an-hero-lifts-empty">
          ${tri('Нет рабочих подходов за период', 'No working sets in period', 'Δεν υπάρχουν σετ στην περίοδο')}
        </div>`
      );
    } else {
      liftsList.insertAdjacentHTML(
        'afterbegin',
        model.topLifts
          .map((lift) => {
            let badge = '—';
            if (lift.isPr) badge = 'PR';
            else if (lift.hasBaseline && lift.weightDelta !== null) {
              if (lift.weightDelta === 0) badge = '=';
              else {
                const sign = lift.weightDelta > 0 ? '+' : '';
                badge = `${sign}${fmtWeight(lift.weightDelta)} ${kgWord}`;
              }
            } else {
              badge = tri('база', 'base', 'βάση');
            }
            return html`
              <button
                type="button"
                class="an-hero-lift-row"
                data-action="analytics:openExercise"
                data-exercise="${lift.name}"
              >
                <span class="an-hero-lift-name">${lift.name}</span>
                <span class="an-hero-lift-right">
                  <span class="an-hero-lift-set"
                    >${fmtWeight(lift.weight)} ${kgWord} × ${lift.reps}</span
                  >
                  <span
                    class="an-hero-lift-badge"
                    style="${raw(`background:${pal.pillBg};color:${pal.text};border-color:${pal.pillBorder}`)}"
                    >${badge}</span
                  >
                </span>
              </button>
            `;
          })
          .join('')
      );
    }
  }
}

on('analytics:heroSeg', (el) => {
  const next = /** @type {'all'|'push'|'pull'|'legs'} */ (el?.dataset?.heroType || 'all');
  if (!HERO_TYPES.includes(next) || next === _type) return;
  _type = next;
  haptic(6);
  _paint(true);
});

on('analytics:heroPrev', () => {
  if (!_onStepPeriod) return;
  _onStepPeriod(stepHeroPeriod(_period, -1));
});

on('analytics:heroNext', () => {
  if (!_onStepPeriod) return;
  _onStepPeriod(stepHeroPeriod(_period, 1));
});

on('analytics:heroCal', () => {
  const cal = document.getElementById('cal-card');
  if (!cal) return;
  haptic(6);
  cal.scrollIntoView({ block: 'center', behavior: _reducedMotion() ? 'auto' : 'smooth' });
});

/**
 * Initial mount / full sync of the Stats Premium Header.
 * @param {HTMLElement|null} mount
 * @param {{
 *   workouts: Array<any>,
 *   period: import('./analytics.store.js').PeriodKey,
 *   customRange: import('./analytics.store.js').CustomRange|null,
 *   onStepPeriod: (nextPeriod: 'week'|'month'|'3month') => void
 * }} opts
 */
export function renderAnalyticsHero(mount, { workouts, period, customRange, onStepPeriod }) {
  if (!mount) return;
  _workouts = Array.isArray(workouts) ? workouts : [];
  _period = period;
  _customRange = customRange;
  _onStepPeriod = onStepPeriod;
  mount.hidden = false;
  _ensureSkeleton(mount);
  _paint(true);
}

/**
 * Lightweight sync when period or calendar changes on an already mounted screen.
 * @param {Array<any>} workouts
 * @param {import('./analytics.store.js').PeriodKey} period
 * @param {import('./analytics.store.js').CustomRange|null} customRange
 */
export function syncAnalyticsHero(workouts, period, customRange) {
  const mount = document.getElementById('an-premium-hero');
  if (!mount || mount.hidden || mount.dataset.heroMounted !== '1') return;
  _workouts = Array.isArray(workouts) ? workouts : [];
  _period = period;
  _customRange = customRange;
  _paint(true);
}
