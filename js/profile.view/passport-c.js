// @ts-check
/* ════════════════════════════════════════════════════════
   passport-c.js — Passport C+ Core view (flag: passport-c-plus)
   ────────────────────────────────────────────────────────
   Flighty quiet cover + Whoop/Bevel weekly tonnage curve +
   in-place period tabs (All / up to 3 years) + Jade Bamboo
   streak card + crown movement + 5-metal artifact preview.

   Zero DB.* calls, zero innerHTML, zero emojis, zero <hr>.
   Every interpolated datum is escaped via esc().
   Period changes patch live DOM nodes in place (Motion #6).
   ════════════════════════════════════════════════════════ */

import { tri } from '../locale.store.js';
import { fmtNum } from '../shared/format.js';
import { athleteProScore, exrxTier, tierFromScore } from '../strength-engine.js';
import { esc, haptic } from '../shared/utils.js';
import { on } from '../events.js';
import { flag } from '../flags.js';
import {
  availableYears,
  computeArtifactShowcase,
  computePassportMetrics,
  computeStreakSummary,
  computeWeeklyTonnageCurve,
  formatKpiNumber,
} from './passport-c.calc.js';

const TIER_RU = {
  Untrained: 'Новичок',
  Novice: 'Начинающий',
  Intermediate: 'Средний',
  Advanced: 'Продвинутый',
  Elite: 'Элита',
};

const TIER_EL = {
  Untrained: 'Νέος',
  Novice: 'Αρχάριος',
  Intermediate: 'Μέτριος',
  Advanced: 'Προχωρημένος',
  Elite: 'Ελίτ',
};

const GOAL_EN = { strength: 'Strength', hypertrophy: 'Hypertrophy', cut: 'Cut', maintain: 'Maintain' };
const GOAL_RU = { strength: 'Сила', hypertrophy: 'Масса', cut: 'Сушка', maintain: 'Баланс' };
const GOAL_EL = { strength: 'Δύναμη', hypertrophy: 'Υπερτροφία', cut: 'Λιπόλυση', maintain: 'Διατήρηση' };

const METAL_LABEL = {
  graphite: () => tri('Графит', 'Graphite', 'Γραφίτης'),
  silver: () => tri('Серебро', 'Silver', 'Ασήμι'),
  steel: () => tri('Сталь', 'Steel', 'Ατσάλι'),
  platinum: () => tri('Платина', 'Platinum', 'Πλατίνα'),
  gold: () => tri('Золото', 'Gold', 'Χρυσός'),
};

const DAY_LABELS = () => [
  tri('П', 'M', 'Δ'),
  tri('В', 'T', 'Τ'),
  tri('С', 'W', 'Τ'),
  tri('Ч', 'T', 'Π'),
  tri('П', 'F', 'Π'),
  tri('С', 'S', 'Σ'),
  tri('В', 'S', 'Κ'),
];

/** @type {{ root: HTMLElement, ctx: PassportCContext, scopes: Array<'all'|number>, scope: 'all'|number } | null} */
let _mounted = null;

/**
 * @typedef {{
 *   profile: import('../profile.store.js').ProfileData,
 *   metrics: { weight: number, height: number, bmi: number } | null,
 *   oneRMs: { bench?: number, squat?: number, deadlift?: number, ohp?: number },
 *   workouts: any[],
 *   age: number | null,
 *   lang: string,
 *   now?: number
 * }} PassportCContext
 */

on('pc:setScope', (btn) => {
  if (!_mounted || !_mounted.root.isConnected) return;
  const raw = btn.dataset.scope;
  const next = raw === 'all' || !raw ? 'all' : Number(raw);
  if (next === _mounted.scope) return;
  if (!_mounted.scopes.includes(next)) return;
  _mounted.scope = next;
  haptic(6);
  _patchScope(_mounted.root, _mounted.ctx, _mounted.scopes, next);
});

/** @param {number} segs */
function _bambooIcon(segs) {
  const s = (n) => (segs >= n ? ' is-lit' : '');
  return `<svg class="pc-bamboo-svg" viewBox="0 0 28 40" width="28" height="40" aria-hidden="true">
    <rect class="pc-bam-seg${s(3)}" x="9" y="3" width="10" height="9" rx="3.5"/>
    <rect class="pc-bam-node" x="7" y="13" width="14" height="2.4" rx="1.2"/>
    <rect class="pc-bam-seg${s(2)}" x="9" y="16" width="10" height="9" rx="3.5"/>
    <rect class="pc-bam-node" x="7" y="26" width="14" height="2.4" rx="1.2"/>
    <rect class="pc-bam-seg${s(1)}" x="9" y="29" width="10" height="8" rx="3.5"/>
  </svg>`;
}

/** @param {'bamboo'|'plate'|'tonnage'} id */
function _artifactSvg(id) {
  if (id === 'bamboo') {
    return `<svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true">
      <rect class="pc-art-fill" x="14" y="4" width="8" height="7.5" rx="2.5"/>
      <rect class="pc-art-rim" x="12" y="12.5" width="12" height="2" rx="1"/>
      <rect class="pc-art-jade" x="14" y="15.5" width="8" height="7.5" rx="2.5"/>
      <rect class="pc-art-rim" x="12" y="24" width="12" height="2" rx="1"/>
      <rect class="pc-art-jade" x="14" y="27" width="8" height="6" rx="2.5"/>
    </svg>`;
  }
  if (id === 'plate') {
    // Calibration donut plate 25 with jade glaze arc and masked panda bite notch
    return `<svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true">
      <defs>
        <mask id="pc-plate-bite">
          <rect width="36" height="36" fill="#fff"/>
          <circle cx="27.5" cy="9.5" r="3.6" fill="#000"/>
          <circle cx="18" cy="18" r="4.6" fill="#000"/>
        </mask>
      </defs>
      <g mask="url(#pc-plate-bite)">
        <circle class="pc-art-fill" cx="18" cy="18" r="14"/>
        <path class="pc-art-jade" d="M 18 5 A 13 13 0 1 1 6.8 24.4 L 11.4 21.8 A 7.6 7.6 0 1 0 18 10.4 Z"/>
        <circle class="pc-art-rim-c" cx="18" cy="18" r="14" fill="none" stroke-width="1.5"/>
      </g>
    </svg>`;
  }
  return `<svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true">
    <path class="pc-art-fill" d="M 11 12 L 25 12 L 29 29 C 29.3 30.2 28.4 31 27 31 L 9 31 C 7.6 31 6.7 30.2 7 29 Z"/>
    <path class="pc-art-rim-c" d="M 14 12 C 14 8.2 22 8.2 22 12" fill="none" stroke-width="2.4" stroke-linecap="round"/>
    <rect class="pc-art-jade" x="14" y="19" width="8" height="3.2" rx="1.6"/>
  </svg>`;
}

/** @param {ReturnType<typeof computePassportMetrics>} m */
function _paceText(m) {
  if (m.pacePerWeek === null) return tri('за всё время', 'all time', 'συνολικά');
  return tri(`${m.pacePerWeek} / нед`, `${m.pacePerWeek} / wk`, `${m.pacePerWeek} / εβδ`);
}

/** @param {ReturnType<typeof computeWeeklyTonnageCurve>} curve */
function _normText(curve) {
  if (!curve.hasData) return tri('нет данных', 'no data', 'χωρίς δεδομένα');
  const lo = formatKpiNumber(curve.normLow, 100);
  const hi = formatKpiNumber(curve.normHigh, 100);
  return tri(`Норма ${lo}–${hi} т`, `Norm ${lo}–${hi} t`, `Νόρμα ${lo}–${hi} τ`);
}

/** @param {ReturnType<typeof computePassportMetrics>['crownExercise']} crown */
function _crownMarkup(crown) {
  if (!crown) {
    return {
      name: tri('Запиши первый подход', 'Log your first set', 'Κατέγραψε το πρώτο σετ'),
      val: '—',
      unit: '',
      meta: tri('Здесь появится коронное движение', 'Your signature lift will appear here', 'Εδώ θα εμφανιστεί η κορυφαία άσκηση'),
    };
  }
  const bwPart = crown.bwRatio ? ` · ${crown.bwRatio}× ${tri('веса', 'BW', 'βάρους')}` : '';
  return {
    name: crown.name,
    val: `${crown.weight}×${crown.reps}`,
    unit: tri('кг', 'kg', 'kg'),
    meta: `${tri('1ПМ', '1RM', '1RM')} ${crown.e1rm} ${tri('кг', 'kg', 'kg')}${bwPart}`,
  };
}

/**
 * Updates live DOM nodes when the period tab changes without rebuilding DOM.
 * @param {HTMLElement} root
 * @param {PassportCContext} ctx
 * @param {Array<'all'|number>} scopes
 * @param {'all'|number} scope
 */
function _patchScope(root, ctx, scopes, scope) {
  const now = ctx.now ?? Date.now();
  const bw = ctx.metrics?.weight || 0;
  const m = computePassportMetrics(ctx.workouts, scope, now, bw);
  const curve = computeWeeklyTonnageCurve(ctx.workouts, scope, now, 8);
  const crown = _crownMarkup(m.crownExercise);

  // Move tab indicator & active aria state (transform-only)
  const idx = Math.max(0, scopes.indexOf(scope));
  const tabsWrap = root.querySelector('.pc-scopes');
  if (tabsWrap instanceof HTMLElement) tabsWrap.style.setProperty('--pc-idx', String(idx));
  root.querySelectorAll('.pc-scope-btn').forEach((el) => {
    const raw = /** @type {HTMLElement} */ (el).dataset.scope;
    const isAct = (raw === 'all' ? 'all' : Number(raw)) === scope;
    el.classList.toggle('is-active', isAct);
    el.setAttribute('aria-selected', isAct ? 'true' : 'false');
  });

  const setText = (sel, text) => {
    const el = root.querySelector(sel);
    if (el) el.textContent = text;
  };
  setText('[data-pc-kpi="workouts"]', m.workoutsText);
  setText('[data-pc-sub="workouts"]', _paceText(m));
  setText('[data-pc-kpi="tonnage"]', m.tonnageText);
  setText('[data-pc-kpi="hours"]', m.hoursText);
  setText('[data-pc-kpi="prs"]', m.prsText);
  setText('[data-pc-curve-latest]', curve.hasData ? formatKpiNumber(curve.latestTonnes, 100) : '—');
  setText('[data-pc-curve-norm]', _normText(curve));
  setText('[data-pc-curve-med]', curve.hasData ? `${tri('Мед.', 'Med', 'Διάμ.')} ${formatKpiNumber(curve.median, 100)}` : '');
  setText('[data-pc-crown-name]', crown.name);
  setText('[data-pc-crown-val]', crown.val);
  setText('[data-pc-crown-unit]', crown.unit);
  setText('[data-pc-crown-meta]', crown.meta);

  const prDot = root.querySelector('[data-pc-pr-dot]');
  if (prDot instanceof HTMLElement) prDot.hidden = m.prCount <= 0;

  // Patch SVG curve geometry in place
  const svg = root.querySelector('.pc-curve-svg');
  const empty = root.querySelector('.pc-curve-empty');
  if (svg instanceof SVGElement && empty instanceof HTMLElement) {
    svg.toggleAttribute('hidden', !curve.hasData);
    empty.hidden = curve.hasData;
    if (curve.hasData) {
      const band = svg.querySelector('.pc-curve-band');
      const med = svg.querySelector('.pc-curve-med');
      const area = svg.querySelector('.pc-curve-area');
      const line = svg.querySelector('.pc-curve-line');
      const dot = svg.querySelector('.pc-curve-dot');
      const halo = svg.querySelector('.pc-curve-dot-halo');
      if (band) {
        band.setAttribute('y', String(curve.bandTopY));
        band.setAttribute('height', String(curve.bandHeight));
      }
      if (med) {
        med.setAttribute('y1', String(curve.medianY));
        med.setAttribute('y2', String(curve.medianY));
      }
      if (area) area.setAttribute('d', curve.areaPath);
      if (line) line.setAttribute('points', curve.polyline);
      const last = curve.points[curve.points.length - 1];
      if (last && dot && halo) {
        dot.setAttribute('cx', String(last.x));
        dot.setAttribute('cy', String(last.y));
        halo.setAttribute('cx', String(last.x));
        halo.setAttribute('cy', String(last.y));
      }
    }
  }
}

/**
 * Generates escaped HTML markup for Passport C+ Core.
 * @param {PassportCContext} ctx
 * @returns {string}
 */
export function buildPassportCMarkup(ctx) {
  const { profile, metrics, oneRMs, workouts, age, lang } = ctx;
  const now = ctx.now ?? Date.now();
  const bw = metrics?.weight || 80;
  const total = (oneRMs.squat || 0) + (oneRMs.bench || 0) + (oneRMs.deadlift || 0);
  const score = total
    ? athleteProScore({
        total,
        bodyweight: bw,
        sex: profile.sex,
        age,
        experience: profile.experienceYears,
        height: metrics?.height,
      })
    : 0;
  const tier = tierFromScore(score);
  const tierLabel = lang === 'ru' ? TIER_RU[tier] : lang === 'el' ? TIER_EL[tier] : tier;
  const goalMap = lang === 'ru' ? GOAL_RU : lang === 'el' ? GOAL_EL : GOAL_EN;

  let bestPct = 0;
  for (const lift of ['bench', 'squat', 'deadlift', 'ohp']) {
    const rm = oneRMs[lift];
    if (rm) {
      const res = exrxTier({ lift, sex: profile.sex, bodyweight: bw, oneRM: rm, age: age || 30 });
      if (res && res.percentile > bestPct) bestPct = res.percentile;
    }
  }

  const initials =
    (profile.name || '')
      .split(' ')
      .map((w) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'A';

  const metaParts = [
    age ? tri(`${age} лет`, `${age} yo`, `${age} ετών`) : '',
    profile.experienceYears
      ? tri(`${profile.experienceYears} г. стажа`, `${profile.experienceYears}y exp`, `${profile.experienceYears} έτη`)
      : '',
    goalMap[profile.goal] || profile.goal || '',
  ].filter(Boolean);

  const scopes = availableYears(workouts);
  const scope = /** @type {'all'|number} */ ('all');
  const m = computePassportMetrics(workouts, scope, now, metrics?.weight || 0);
  const curve = computeWeeklyTonnageCurve(workouts, scope, now, 8);
  const streak = computeStreakSummary(workouts, now, 2);
  const showcase = computeArtifactShowcase(workouts, oneRMs, profile, metrics, age || 30, now);
  const crown = _crownMarkup(m.crownExercise);
  const lastPt = curve.points[curve.points.length - 1] || { x: 270, y: 38 };
  const days = DAY_LABELS();
  const ring = flag('avatar-ring');

  const artNames = {
    bamboo: tri('Бамбук', 'Bamboo', 'Μπαμπού'),
    plate: tri('Блин PR', 'PR Plate', 'Δίσκος PR'),
    tonnage: tri('Тоннаж', 'Volume', 'Όγκος'),
  };

  const editBtn = ring
    ? `<button type="button" class="pp-avatar-edit pc-avatar-edit" data-action="pp:editAvatar"
         aria-label="${esc(tri('Изменить аватар', 'Edit avatar', 'Επεξεργασία avatar'))}">
         <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="12" height="12" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4z"/></svg>
       </button>`
    : '';

  const streakSub = streak.weeks > 0
    ? streak.paused
      ? tri(`${streak.thisWeekCount}/2 на неделе · нужна ещё`, `${streak.thisWeekCount}/2 this week · keep going`, `${streak.thisWeekCount}/2 αυτή την εβδ.`)
      : tri(`${streak.thisWeekCount} тр. на неделе · ${streak.days} дн.`, `${streak.thisWeekCount} this wk · ${streak.days}d streak`, `${streak.thisWeekCount} αυτή την εβδ. · ${streak.days} ημ.`)
    : tri('2 тренировки в неделю запустят серию', '2 workouts a week starts your streak', '2 προπονήσεις/εβδ ξεκινούν το σερί');

  const bmiVal = metrics?.bmi ? fmtNum(metrics.bmi) : '—';
  const bmiTone = (metrics?.bmi || 0) >= 25 ? ' is-warn' : metrics?.bmi ? ' is-ok' : '';

  return `<div class="pc-root" data-pc-passport>
  <section class="pc-card pc-cover" aria-label="${esc(tri('Паспорт атлета', 'Athlete passport', 'Διαβατήριο αθλητή'))}">
    <div class="pc-hero-row${ring ? ' ava-on' : ''}">
      <div class="pc-avatar-wrap">
        <div class="pp-avatar-v2 pc-avatar${ring ? ' ava-ring' : ''}" id="pp-avatar-main" data-action="pp:openRoom"${ring ? ' data-ring="brand"' : ''}>
          <span class="pp-avatar-initials">${esc(initials)}</span>
        </div>
        <div class="pp-avatar-ring pc-avatar-ring-legacy" id="pp-avatar-ring-main"></div>
        ${editBtn}
      </div>

      <div class="pc-identity">
        <div class="pc-name">${esc(profile.name || tri('Атлет', 'Athlete', 'Αθλητής'))}</div>
        <div class="pc-meta">${esc(metaParts.join(' · ') || tri('Настрой профиль', 'Set up your profile', 'Ρύθμισε το προφίλ σου'))}</div>
      </div>

      <button type="button" class="pc-score-pill" data-action="pp:openScore"
              aria-label="${esc(tri('Индекс силы', 'Strength score', 'Δείκτης δύναμης'))}">
        <span class="pc-score-num">${score ? esc(String(score)) : '—'}</span>
        <span class="pc-score-lbl">${esc(tierLabel)}</span>
        ${bestPct > 0 ? `<span class="pc-score-top">${esc(tri(`Топ ${100 - bestPct}%`, `Top ${100 - bestPct}%`, `Top ${100 - bestPct}%`))}</span>` : ''}
      </button>
    </div>

    <button type="button" class="pc-body-strip" data-action="pp:openMetrics">
      <span class="pc-bm">
        <span class="pc-bm-val">${esc(metrics?.weight ? String(metrics.weight) : '—')}<span class="pc-bm-u">${esc(tri('кг', 'kg', 'kg'))}</span></span>
        <span class="pc-bm-lbl">${esc(tri('Вес', 'Weight', 'Βάρος'))}</span>
      </span>
      <span class="pc-bm">
        <span class="pc-bm-val">${esc(metrics?.height ? String(metrics.height) : '—')}<span class="pc-bm-u">${esc(tri('см', 'cm', 'cm'))}</span></span>
        <span class="pc-bm-lbl">${esc(tri('Рост', 'Height', 'Ύψος'))}</span>
      </span>
      <span class="pc-bm">
        <span class="pc-bm-val${bmiTone}">${esc(bmiVal)}</span>
        <span class="pc-bm-lbl">BMI</span>
      </span>
    </button>

    <div class="pc-scopes" role="tablist" aria-label="${esc(tri('Период паспорта', 'Passport period', 'Περίοδος διαβατηρίου'))}"
         style="--pc-n:${scopes.length};--pc-idx:0">
      ${scopes.length > 1 ? '<span class="pc-scope-ind" aria-hidden="true"></span>' : ''}
      ${scopes
        .map((sc, i) => {
          const lbl = sc === 'all' ? tri('Всё', 'All', 'Όλα') : String(sc);
          return `<button type="button" role="tab" class="pc-scope-btn${i === 0 ? ' is-active' : ''}"
                    data-action="pc:setScope" data-scope="${esc(String(sc))}"
                    aria-selected="${i === 0 ? 'true' : 'false'}">${esc(lbl)}</button>`;
        })
        .join('')}
    </div>

    <div class="pc-kpi-grid">
      <div class="pc-kpi">
        <div class="pc-kpi-val"><span data-pc-kpi="workouts">${esc(m.workoutsText)}</span></div>
        <div class="pc-kpi-lbl">${esc(tri('Тренировок', 'Workouts', 'Προπονήσεις'))}</div>
        <div class="pc-kpi-sub" data-pc-sub="workouts">${esc(_paceText(m))}</div>
      </div>
      <div class="pc-kpi">
        <div class="pc-kpi-val"><span data-pc-kpi="tonnage">${esc(m.tonnageText)}</span><span class="pc-kpi-u">${esc(tri('т', 't', 'τ'))}</span></div>
        <div class="pc-kpi-lbl">${esc(tri('Тоннаж', 'Volume', 'Όγκος'))}</div>
        <div class="pc-kpi-sub">${esc(tri('суммарный вес', 'total lifted', 'συνολικό βάρος'))}</div>
      </div>
      <div class="pc-kpi">
        <div class="pc-kpi-val"><span data-pc-kpi="hours">${esc(m.hoursText)}</span><span class="pc-kpi-u">${esc(tri('ч', 'h', 'ώ'))}</span></div>
        <div class="pc-kpi-lbl">${esc(tri('В зале', 'Time', 'Χρόνος'))}</div>
        <div class="pc-kpi-sub">${esc(tri('чистое время', 'active time', 'ενεργός χρόνος'))}</div>
      </div>
      <div class="pc-kpi">
        <div class="pc-kpi-val"><span data-pc-kpi="prs">${esc(m.prsText)}</span><span class="pc-pr-dot" data-pc-pr-dot${m.prCount <= 0 ? ' hidden' : ''} aria-hidden="true"></span></div>
        <div class="pc-kpi-lbl">${esc(tri('Рекордов', 'PRs', 'Ρεκόρ'))}</div>
        <div class="pc-kpi-sub">${esc(tri('обновлений пика', 'personal bests', 'νέα όρια'))}</div>
      </div>
    </div>
  </section>

  <section class="pc-card pc-curve-card" aria-label="${esc(tri('Кривая недельного тоннажа', 'Weekly tonnage curve', 'Καμπύλη εβδομαδιαίου όγκου'))}">
    <div class="pc-curve-head">
      <div>
        <div class="pc-eyebrow">${esc(tri('Недельный тоннаж', 'Weekly volume', 'Εβδομαδιαίος όγκος'))}</div>
        <div class="pc-curve-hero">
          <span data-pc-curve-latest>${esc(curve.hasData ? formatKpiNumber(curve.latestTonnes, 100) : '—')}</span><span class="pc-kpi-u">${esc(tri('т', 't', 'τ'))}</span>
        </div>
      </div>
      <div class="pc-curve-badges">
        <span class="pc-norm-pill" data-pc-curve-norm>${esc(_normText(curve))}</span>
        <span class="pc-med-lbl" data-pc-curve-med>${esc(curve.hasData ? `${tri('Мед.', 'Med', 'Διάμ.')} ${formatKpiNumber(curve.median, 100)}` : '')}</span>
      </div>
    </div>

    <svg class="pc-curve-svg" viewBox="0 0 280 76" role="img" aria-label="${esc(tri('Коридор нормы и недельная линия', 'Norm corridor and weekly line', 'Εύρος νόρμας και εβδομαδιαία γραμμή'))}"${curve.hasData ? '' : ' hidden'}>
      <defs>
        <linearGradient id="pc-area-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" class="pc-grad-top"/>
          <stop offset="100%" class="pc-grad-bot"/>
        </linearGradient>
      </defs>
      <rect class="pc-curve-band" x="10" y="${curve.bandTopY}" width="260" height="${curve.bandHeight}" rx="4"/>
      <line class="pc-curve-med" x1="10" y1="${curve.medianY}" x2="270" y2="${curve.medianY}"/>
      <path class="pc-curve-area" d="${curve.areaPath}" fill="url(#pc-area-grad)"/>
      <polyline class="pc-curve-line" points="${curve.polyline}"/>
      <circle class="pc-curve-dot-halo" cx="${lastPt.x}" cy="${lastPt.y}" r="6.5"/>
      <circle class="pc-curve-dot" cx="${lastPt.x}" cy="${lastPt.y}" r="3.2"/>
    </svg>
    <div class="pc-curve-empty"${curve.hasData ? ' hidden' : ''}>${esc(tri('Кривая появится после первой тренировки с тоннажем', 'The curve appears after your first logged session', 'Η καμπύλη θα εμφανιστεί μετά την πρώτη προπόνηση'))}</div>
  </section>

  <section class="pc-card pc-streak-card" aria-label="${esc(tri('Серия недель', 'Weekly streak', 'Εβδομαδιαίο σερί'))}">
    <div class="pc-streak-left">
      ${_bambooIcon(streak.filledSegments)}
      <div>
        <div class="pc-streak-val">${esc(String(streak.weeks))}<span class="pc-kpi-u">${esc(tri('нед', 'wk', 'εβδ'))}</span></div>
        <div class="pc-streak-sub">${esc(streakSub)}</div>
      </div>
    </div>
    <div class="pc-week-dots" aria-label="${esc(tri('Ритм текущей недели', 'Current week rhythm', 'Ρυθμός εβδομάδας'))}">
      ${streak.weekDays
        .map((done, i) => {
          const cls = `pc-day-dot${done ? ' is-done' : ''}${i === streak.todayIndex ? ' is-today' : ''}`;
          return `<span class="${cls}">${esc(days[i])}</span>`;
        })
        .join('')}
    </div>
  </section>

  <section class="pc-card pc-crown-card">
    <button type="button" class="pc-crown-top" data-action="pp:openScore">
      <div class="pc-crown-copy">
        <div class="pc-eyebrow">${esc(tri('Коронное движение', 'Signature lift', 'Κορυφαία άσκηση'))}</div>
        <div class="pc-crown-name" data-pc-crown-name>${esc(crown.name)}</div>
        <div class="pc-crown-meta" data-pc-crown-meta>${esc(crown.meta)}</div>
      </div>
      <div class="pc-crown-num">
        <span data-pc-crown-val>${esc(crown.val)}</span><span class="pc-kpi-u" data-pc-crown-unit>${esc(crown.unit)}</span>
      </div>
    </button>

    <button type="button" class="pc-artifacts-entry" data-action="pp:openRoom">
      <div class="pc-art-head">
        <span class="pc-eyebrow">${esc(tri('Серия и кубки', 'Streak & trophies', 'Σερί και τρόπαια'))}</span>
        <span class="pc-art-cta">${esc(tri('Витрина', 'Showcase', 'Βιτρίνα'))} →</span>
      </div>
      <div class="pc-art-row">
        ${showcase
          .map(
            (item) => `<div class="pc-art-tile${item.locked ? ' is-locked' : ''}" data-metal="${esc(item.metal)}">
              ${_artifactSvg(item.id)}
              <span class="pc-art-title">${esc(artNames[item.id])}</span>
              <span class="pc-art-metal">${esc(METAL_LABEL[item.metal]())}</span>
            </div>`
          )
          .join('')}
      </div>
    </button>
  </section>
</div>`;
}

/**
 * Bind mounted Passport C+ DOM root to in-place period switching.
 * @param {HTMLElement} container
 * @param {PassportCContext} ctx
 */
export function bindPassportC(container, ctx) {
  const root = container.querySelector('[data-pc-passport]');
  if (!(root instanceof HTMLElement)) {
    _mounted = null;
    return;
  }
  _mounted = {
    root,
    ctx,
    scopes: availableYears(ctx.workouts),
    scope: 'all',
  };
}
