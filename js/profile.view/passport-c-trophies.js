// @ts-check
/* ════════════════════════════════════════════════════════
   passport-c-trophies.js — «Серия и кубки» (Passport C+ PR 2)
   ────────────────────────────────────────────────────────
   Off-tab-bar screen (#s-passport-trophies) with mandatory
   `data-action="nav:back"` (nav-law.test.js):
   · 7-day rhythm & weekly streak card (Jade Bamboo + 7 circles)
   · Weekly tonnage curve card (Whoop/Bevel p25–p75 + median)
   · 6 trophy ladders from badge-ladders.js projected into
     5 artifact metals (metals strictly scoped to SVG medallions,
     zero PPL colors, AIR Tier-1 surfaces, native Manrope).

   Zero DB.* calls (A15), zero emojis, zero <hr>, every datum escaped.
   ════════════════════════════════════════════════════════ */

import { computeAge, loadPassportSources } from '../profile.store.js';
import { mapOneRMs } from '../shared/lift-map.js';
import { flag } from '../flags.js';
import { mergeOneRMs, oneRMsFromHistory } from '../shared/exercise-records.js';
import { getLang, tri } from '../locale.store.js';
import { esc, haptic } from '../shared/utils.js';
import { on } from '../events.js';
import {
  computeStreakSummary,
  computeTrophyLadders,
  computeWeeklyTonnageCurve,
  formatKpiNumber,
} from './passport-c.calc.js';
import { renderArtifactSvg } from './passport-c.js';

/** @type {{ profile: any, metrics: any, oneRMs: any, workouts: any[], age: number | null } | null} */
let _lastTrophiesCtx = null;

/** @param {'graphite'|'silver'|'steel'|'platinum'|'gold'} metal */
function _metalLabel(metal) {
  switch (metal) {
    case 'silver': return tri('Серебро', 'Silver', 'Ασήμι');
    case 'steel': return tri('Сталь', 'Steel', 'Ατσάλι');
    case 'platinum': return tri('Платина', 'Platinum', 'Πλατίνα');
    case 'gold': return tri('Золото', 'Gold', 'Χρυσός');
    default: return tri('Графит', 'Graphite', 'Γραφίτης');
  }
}

/** @param {import('./passport-c.calc.js').TrophyLadderId} id */
function _ladderTitle(id) {
  switch (id) {
    case 'weekStreak': return tri('Недельная серия', 'Weekly streak', 'Εβδομαδιαίο σερί');
    case 'bench': return tri('Жим лёжа 1ПМ', 'Bench 1RM', 'Πιέσεις πάγκου 1RM');
    case 'dayStreak': return tri('Дни подряд', 'Daily streak', 'Συνεχόμενες μέρες');
    case 'sessionTonnes': return tri('Рекорд сессии', 'Session volume', 'Όγκος συνεδρίας');
    case 'totalTonnes': return tri('Суммарный тоннаж', 'Total volume', 'Συνολικός όγκος');
    case 'workouts': return tri('Тренировок всего', 'Total workouts', 'Σύνολο προπονήσεων');
    case 'prs': return tri('Личные рекорды', 'Personal bests', 'Προσωπικά ρεκόρ');
  }
}

/** @param {import('./passport-c.calc.js').TrophyLadderId} id */
function _ladderUnit(id) {
  switch (id) {
    case 'weekStreak': return tri('нед', 'wk', 'εβδ');
    case 'bench': return tri('кг', 'kg', 'kg');
    case 'dayStreak': return tri('дн', 'd', 'ημ');
    case 'sessionTonnes':
    case 'totalTonnes': return tri('т', 't', 'τ');
    case 'workouts': return tri('тр', 'wkts', 'πρ');
    case 'prs': return 'PR';
  }
}

/**
 * Format current ladder metric value consistently with rung units.
 * @param {import('./passport-c.calc.js').TrophyLadderId} id
 * @param {number} value
 */
function _formatLadderVal(id, value) {
  if (id === 'sessionTonnes' || id === 'totalTonnes') return formatKpiNumber(value, 100);
  return String(Math.round(value));
}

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

/** @param {import('./passport-c.calc.js').TrophyLadderItem} item */
function _renderLadderCard(item) {
  const title = _ladderTitle(item.id);
  const unit = _ladderUnit(item.id);
  const curText = _formatLadderVal(item.id, item.value);
  const targetText = item.next !== null
    ? `${curText} / ${item.next} ${unit}`
    : `${curText} ${unit} · MAX`;
  const rankBadge = item.maxed
    ? `${_metalLabel(item.metal)} · MAX`
    : `${_metalLabel(item.metal)} · ${item.reached}/${item.totalRungs}`;

  return `<button type="button" class="pc-ladder-card${item.locked ? ' is-locked' : ''}${item.maxed ? ' is-maxed' : ''}"
      data-action="pc:openRelic"
      data-ladder="${esc(item.id)}"
      data-artifact="${esc(item.artifactKind)}"
      data-metal="${esc(item.metal)}">
    <div class="pc-ladder-top">
      <div class="pc-ladder-medallion" data-metal="${esc(item.metal)}">
        ${renderArtifactSvg(item.artifactKind, `tr-${item.id}`, 34)}
      </div>
      <span class="pc-ladder-rank">${esc(rankBadge)}</span>
    </div>
    <div class="pc-ladder-title">${esc(title)}</div>
    <div class="pc-ladder-progress-lbl">${esc(targetText)}</div>
    <div class="pc-ladder-track" aria-hidden="true">
      <span class="pc-ladder-fill" style="--pc-fill:${item.fill}"></span>
    </div>
  </button>`;
}

/**
 * Pure escaped markup builder for «Серия и кубки» screen.
 * @param {{
 *   profile: import('../profile.store.js').ProfileData,
 *   metrics: { weight: number, height: number, bmi: number } | null,
 *   oneRMs: { bench?: number, squat?: number, deadlift?: number, ohp?: number },
 *   workouts: any[],
 *   age: number | null,
 *   now?: number
 * }} ctx
 * @returns {string}
 */
export function buildPassportTrophiesMarkup(ctx) {
  const now = ctx.now ?? Date.now();
  const streak = computeStreakSummary(ctx.workouts, now, 2);
  const curve = computeWeeklyTonnageCurve(ctx.workouts, 'all', now, 8);
  const ladders = computeTrophyLadders(ctx.workouts, ctx.oneRMs, ctx.profile, ctx.metrics, ctx.age || 30, now);
  const unlockedCount = ladders.filter((l) => !l.locked).length;
  const lastPt = curve.points[curve.points.length - 1] || { x: 270, y: 38 };
  const days = [
    tri('П', 'M', 'Δ'),
    tri('В', 'T', 'Τ'),
    tri('С', 'W', 'Τ'),
    tri('Ч', 'T', 'Π'),
    tri('П', 'F', 'Π'),
    tri('С', 'S', 'Σ'),
    tri('В', 'S', 'Κ'),
  ];

  const streakSub = streak.weeks > 0
    ? streak.paused
      ? tri(`${streak.thisWeekCount}/2 на неделе · нужна ещё`, `${streak.thisWeekCount}/2 this week · keep going`, `${streak.thisWeekCount}/2 αυτή την εβδ.`)
      : tri(`${streak.thisWeekCount} тр. на неделе · ${streak.days} дн.`, `${streak.thisWeekCount} this wk · ${streak.days}d streak`, `${streak.thisWeekCount} αυτή την εβδ. · ${streak.days} ημ.`)
    : tri('2 тренировки в неделю запустят серию', '2 workouts a week starts your streak', '2 προπονήσεις/εβδ ξεκινούν το σερί');

  const normText = curve.hasData
    ? tri(
        `Норма ${formatKpiNumber(curve.normLow, 100)}–${formatKpiNumber(curve.normHigh, 100)} т`,
        `Norm ${formatKpiNumber(curve.normLow, 100)}–${formatKpiNumber(curve.normHigh, 100)} t`,
        `Νόρμα ${formatKpiNumber(curve.normLow, 100)}–${formatKpiNumber(curve.normHigh, 100)} τ`
      )
    : tri('нет данных', 'no data', 'χωρίς δεδομένα');

  return `<div class="pc-trophies-root" data-pc-trophies>
  <div class="screen-header pc-trophies-header">
    <button type="button" class="btn-icon-sm pc-back-btn" data-action="nav:back" aria-label="${esc(tri('Назад', 'Back', 'Πίσω'))}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" width="20" height="20" aria-hidden="true">
        <polyline points="15 18 9 12 15 6"></polyline>
      </svg>
    </button>
    <div class="pc-trophies-heading">
      <div class="screen-title">${esc(tri('Серия и кубки', 'Streak & trophies', 'Σερί και τρόπαια'))}</div>
      <div class="screen-sub">${esc(tri('Ритм недели и 6 лестниц достижений', 'Weekly rhythm & 6 trophy ladders', 'Εβδομαδιαίος ρυθμός & 6 κλίμακες'))}</div>
    </div>
  </div>

  <section class="pc-card pc-streak-card" aria-label="${esc(tri('Серия недель и ритм', 'Weekly streak & rhythm', 'Εβδομαδιαίο σερί και ρυθμός'))}">
    <div class="pc-streak-left">
      ${_bambooIcon(streak.filledSegments)}
      <div>
        <div class="pc-streak-val">${esc(String(streak.weeks))}<span class="pc-kpi-u">${esc(tri('нед', 'wk', 'εβδ'))}</span></div>
        <div class="pc-streak-sub">${esc(streakSub)}</div>
      </div>
    </div>
    <div class="pc-week-dots" aria-label="${esc(tri('7 дней текущей недели', '7 days of current week', '7 ημέρες της εβδομάδας'))}">
      ${streak.weekDays
        .map((done, i) => {
          const cls = `pc-day-dot${done ? ' is-done' : ''}${i === streak.todayIndex ? ' is-today' : ''}`;
          return `<span class="${cls}">${esc(days[i])}</span>`;
        })
        .join('')}
    </div>
  </section>

  <section class="pc-card pc-curve-card" aria-label="${esc(tri('График недельного тоннажа', 'Weekly tonnage chart', 'Γράφημα εβδομαδιαίου όγκου'))}">
    <div class="pc-curve-head">
      <div>
        <div class="pc-eyebrow">${esc(tri('Недельный тоннаж', 'Weekly volume', 'Εβδομαδιαίος όγκος'))}</div>
        <div class="pc-curve-hero">
          <span>${esc(curve.hasData ? formatKpiNumber(curve.latestTonnes, 100) : '—')}</span><span class="pc-kpi-u">${esc(tri('т', 't', 'τ'))}</span>
        </div>
      </div>
      <div class="pc-curve-badges">
        <span class="pc-norm-pill">${esc(normText)}</span>
        <span class="pc-med-lbl">${esc(curve.hasData ? `${tri('Мед.', 'Med', 'Διάμ.')} ${formatKpiNumber(curve.median, 100)}` : '')}</span>
      </div>
    </div>

    <svg class="pc-curve-svg" viewBox="0 0 280 76" role="img" aria-label="${esc(tri('Коридор нормы и недельная линия', 'Norm corridor and weekly line', 'Εύρος νόρμας και εβδομαδιαία γραμμή'))}"${curve.hasData ? '' : ' hidden'}>
      <defs>
        <linearGradient id="pc-tr-area-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" class="pc-grad-top"/>
          <stop offset="100%" class="pc-grad-bot"/>
        </linearGradient>
      </defs>
      <rect class="pc-curve-band" x="10" y="${curve.bandTopY}" width="260" height="${curve.bandHeight}" rx="4"/>
      <line class="pc-curve-med" x1="10" y1="${curve.medianY}" x2="270" y2="${curve.medianY}"/>
      <path class="pc-curve-area" d="${curve.areaPath}" fill="url(#pc-tr-area-grad)"/>
      <polyline class="pc-curve-line" points="${curve.polyline}"/>
      <circle class="pc-curve-dot-halo" cx="${lastPt.x}" cy="${lastPt.y}" r="6.5"/>
      <circle class="pc-curve-dot" cx="${lastPt.x}" cy="${lastPt.y}" r="3.2"/>
    </svg>
    <div class="pc-curve-empty"${curve.hasData ? ' hidden' : ''}>${esc(tri('График появится после первой тренировки с тоннажем', 'The chart appears after your first logged session', 'Το γράφημα θα εμφανιστεί μετά την πρώτη προπόνηση'))}</div>
  </section>

  <section class="pc-trophies-section" aria-label="${esc(tri('Шесть лестниц кубков', 'Six trophy ladders', 'Έξι κλίμακες τροπαίων'))}">
    <div class="pc-trophies-sec-head">
      <span class="pc-eyebrow">${esc(tri('6 лестниц достижений', '6 trophy ladders', '6 κλίμακες επιτευγμάτων'))}</span>
      <span class="pc-trophies-count">${esc(`${unlockedCount}/${ladders.length}`)}</span>
    </div>
    <div class="pc-ladder-grid">
      ${ladders.map(_renderLadderCard).join('')}
    </div>
  </section>
</div>`;
}

// Lazily open interactive PR Relic Inspector (Rive .riv + Web Audio + 2.5D fallback).
on('pc:openRelic', async (btn) => {
  haptic(6);
  const ladderId = btn.dataset.ladder || 'weekStreak';
  try {
    let ctx = _lastTrophiesCtx;
    if (!ctx) {
      const { profile, workouts, latestMetrics, oneRMsRaw } = await loadPassportSources();
      const metrics = latestMetrics || null;
      const age = computeAge(profile.dob);
      let oneRMs = mapOneRMs(oneRMsRaw);
      if (flag('history-records')) {
        oneRMs = mergeOneRMs(oneRMs, oneRMsFromHistory(workouts));
      }
      ctx = { profile, metrics, oneRMs, workouts, age };
      _lastTrophiesCtx = ctx;
    }
    const { openRelicInspector } = await import('./relic-inspector.js');
    await openRelicInspector(ladderId, ctx, { lang: getLang() || 'ru' });
  } catch (err) {
    console.error('[passport-c-trophies] openRelic failed', err);
  }
});

/**
 * Replace screen children from escaped HTML markup without raw innerHTML (AUD-1).
 * @param {HTMLElement} screen
 * @param {string} markup
 */
function _mountTrustedMarkup(screen, markup) {
  const frag = document.createRange().createContextualFragment(markup);
  screen.replaceChildren(frag);
}

/**
 * Load and render «Серия и кубки» into #s-passport-trophies.
 * @returns {Promise<void>}
 */
export async function loadPassportTrophies() {
  const screen = document.getElementById('s-passport-trophies');
  if (!screen) return;
  try {
    const { profile, workouts, latestMetrics, oneRMsRaw } = await loadPassportSources();
    const metrics = latestMetrics || null;
    const age = computeAge(profile.dob);
    let oneRMs = mapOneRMs(oneRMsRaw);
    if (flag('history-records')) {
      oneRMs = mergeOneRMs(oneRMs, oneRMsFromHistory(workouts));
    }
    const ctx = { profile, metrics, oneRMs, workouts, age };
    _lastTrophiesCtx = ctx;
    _mountTrustedMarkup(screen, buildPassportTrophiesMarkup(ctx));
  } catch (err) {
    console.error('[passport-c-trophies] load failed', err);
    _mountTrustedMarkup(
      screen,
      `<div class="pc-trophies-root"><button type="button" class="btn-icon-sm pc-back-btn" data-action="nav:back" aria-label="${esc(tri('Назад', 'Back', 'Πίσω'))}">←</button></div>`
    );
  }
}
