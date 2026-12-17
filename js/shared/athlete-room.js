// @ts-check
import { DB } from '../db.js';
import { scoreBreakdown, tierFromScore, SCORE_TIERS, exrxTier } from '../strength-engine.js';
import { mapOneRMs, powerTotal } from './lift-map.js';
import { mergeOneRMs, oneRMsFromHistory, effectiveExperienceYears } from './exercise-records.js';
import { renderLiftBars } from '../profile.view/lift-bars.js';
import { loadProfile, updateProfile, updateWeightAndHeight, computeAge } from '../profile.store.js';
import { esc, haptic, dobSelectsHtml, readDobFromSelects, safeImageDataUrl } from './utils.js';
import { shakeField } from './field-shake.js';
import { initSegPill, syncSegPill } from '../ui/seg-pill.js';
import { getLang, tri } from '../locale.store.js';
import { on, onChange } from '../events.js';
import { ensureCss } from './lazy-css.js';
import { flag } from '../flags.js';
import { journalRowHtml } from './room-journal.js';
import { loadRingId, ringRoomAvatarHtml, ringPickerHtml, initHeaderRing } from './avatar-ring.js';
import { buildLadders, splitHeroes, currentFill } from './badge-ladders.js';
import { weekKey, weekKeyAgo } from './week.js';

const _nextFrame =
  typeof requestAnimationFrame === 'function'
    ? (fn) => requestAnimationFrame(fn)
    : (fn) => setTimeout(fn, 0);

const AR = () => window.AthleteRoom;
on('ar:open', () => AR().open());
on('ar:close', () => AR().close());
on('ar:switchTab', (el) => AR().switchTab(el.dataset.tab));
on('ar:photoUpload', () => AR().triggerPhotoUpload());
on('ar:removePhoto', (el, e) => AR().removePhoto(e));
on('ar:editName', () => AR().editName());
on('ar:editStat', (el) => AR().editStat(el.dataset.stat, +el.dataset.val));
on('ar:saveStat', () => AR().saveStat());
on('ar:cancelStatEdit', () => AR().cancelStatEdit());
on('ar:selectColor', (el) => AR().selectColor(+el.dataset.i));
on('ar:selectFrame', (el) => AR().selectFrame(+el.dataset.i));
on('ar:saveName', () => AR().saveName());
on('ar:cancelEdit', () => AR().cancelEdit());
on('ar:toggleLadders', (el) => {
  const rows = el.nextElementSibling;
  if (!rows) return;
  const open = rows.hidden;
  rows.hidden = !open;
  el.setAttribute('aria-expanded', open ? 'true' : 'false');
});
onChange('ar:photoSelected', (el, e) => AR().handlePhotoSelected(e));

/* ════════════════════════════════════════════════════════
   athlete-room.js — Athlete Room: личный кабинет атлета
   ════════════════════════════════════════════════════════ */

const AVATAR_COLORS = [
  ['#4f46e5', '#06b6d4'], // Indigo -> Cyan
  ['#10b981', '#059669'], // Emerald -> Green
  ['#f59e0b', '#d97706'], // Amber -> Yellow
  ['#ec4899', '#be185d'], // Pink -> Rose
  ['#8b5cf6', '#6d28d9'], // Violet -> Purple
];

// Neon frame (ring) colors. Index 0 = original green→blue neon (default look).
// Applied to the thin ring only (--c1/--c2), never as a fill over the photo.
const FRAME_COLORS = [
  ['var(--c-accent)', 'var(--c-blue)'], // 0 Green→Blue (default neon)
  ['#00e676', '#00c853'], // 1 Green
  ['#00b8d4', '#0091ea'], // 2 Cyan
  ['#8b5cf6', '#6d28d9'], // 3 Purple
  ['#ffb300', '#ff8f00'], // 4 Amber
  ['#ff4d88', '#c2185b'], // 5 Pink
];

const TIER_COLOR = {
  Untrained: '#78909c',
  Novice: '#26a69a',
  Intermediate: '#f59e0b',
  Advanced: '#7c3aed',
  Elite: '#ff6d00',
};

const TIER_RU = {
  Untrained: 'Новичок',
  Novice: 'Начинающий',
  Intermediate: 'Средний',
  Advanced: 'Продвинутый',
  Elite: 'Элита',
};

const TIER_EL = {
  Untrained: 'Αγύμναστος',
  Novice: 'Αρχάριος',
  Intermediate: 'Μέτριος',
  Advanced: 'Προχωρημένος',
  Elite: 'Ελίτ',
};

const ACHIEVEMENTS = [
  {
    id: 'first_workout',
    icon: '1st',
    ru: 'Первая тренировка',
    en: 'First Workout',
    el: 'Πρώτη προπόνηση',
    check: (w) => w.length >= 1,
  },
  {
    id: 'five_workouts',
    icon: '5x',
    ru: '5 тренировок',
    en: '5 Workouts',
    el: '5 προπονήσεις',
    check: (w) => w.length >= 5,
  },
  {
    id: 'ten_workouts',
    icon: '10x',
    ru: '10 тренировок',
    en: '10 Workouts',
    el: '10 προπονήσεις',
    check: (w) => w.length >= 10,
  },
  {
    id: 'fifty_workouts',
    icon: '50x',
    ru: '50 тренировок',
    en: '50 Workouts',
    el: '50 προπονήσεις',
    check: (w) => w.length >= 50,
  },
  {
    id: 'streak_7',
    icon: '7D',
    ru: '7 дней подряд',
    en: '7-Day Streak',
    el: '7 ημέρες στη σειρά',
    check: (w) => _calcStreak(w) >= 7,
  },
  {
    id: 'tonne_club',
    icon: '1T',
    ru: '1 тонна за сессию',
    en: '1 Tonne Session',
    el: '1 τόνος σε μία προπόνηση',
    check: (w) => w.some((s) => s.tonnage >= 1000),
  },
  {
    id: 'push_master',
    icon: 'PM',
    ru: 'Мастер жима',
    en: 'Push Master',
    el: 'Master του Push',
    check: (w) => w.filter((s) => s.type === 'push').length >= 10,
  },
  {
    id: 'consistency',
    icon: '3W',
    ru: '3 недели без пропусков',
    en: '3 Weeks Consistent',
    el: '3 εβδομάδες χωρίς κενά',
    check: (w) => _calcConsistency(w),
  },
];

function _calcStreak(workouts) {
  if (!workouts.length) return 0;
  const dates = new Set(
    workouts.map((w) => {
      const d = new Date(w.timestamp);
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    })
  );
  let streak = 0;
  const now = new Date();
  for (let i = 0; i < 365; i++) {
    const d = new Date(now.getTime() - i * 86400000);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (dates.has(key)) streak++;
    else if (i === 0) continue;
    else break;
  }
  return streak;
}

/* Неделя — с понедельника, ключ из shared/week.js. Экспорт — для теста
   (test/athlete-room-consistency.test.js), снаружи не зовётся. */
export function _calcConsistency(workouts, now = Date.now()) {
  if (workouts.length < 9) return false;
  const weeks = new Set(workouts.map((w) => weekKey(w.timestamp)));
  let activeWeeks = 0;
  for (let i = 0; i < 5; i++) {
    if (weeks.has(weekKeyAgo(now, i))) activeWeeks++;
  }
  return activeWeeks >= 3;
}

/* WSET-2: значки-лестницы (флаг badge-ladders). Расчёт — badge-ladders.js,
   здесь только подписи и разметка. Короткий заголовок обязателен: длинный
   переносится и рвёт выравнивание полос у соседних плиток. */
const LADDER_LABEL = {
  sessionTonnes: ['Тоннаж за сессию', 'Session tonnage', 'Τόνοι/προπόνηση'],
  totalTonnes: ['Тоннаж всего', 'Total tonnage', 'Συνολικοί τόνοι'],
  workouts: ['Тренировки', 'Workouts', 'Προπονήσεις'],
  weekStreak: ['Недельная серия', 'Weekly streak', 'Εβδομαδιαία σειρά'],
  prs: ['Рекорды (PR)', 'Records (PR)', 'Ρεκόρ (PR)'],
  bench: ['Мастер жима', 'Push Master', 'Master του Push'],
  dayStreak: ['7 дней подряд', '7-Day Streak', '7 ημέρες στη σειρά'],
};
const LADDER_UNIT = {
  sessionTonnes: ['т', 't', 'τν'],
  totalTonnes: ['т', 't', 'τν'],
  weekStreak: ['нед', 'wk', 'εβδ'],
  bench: ['кг', 'kg', 'kg'],
  dayStreak: ['дн', 'd', 'ημ'],
};
const BENCH_TIERS = ['Novice', 'Intermediate', 'Advanced', 'Elite'];

function _fmtNum(n) {
  const lang = getLang();
  const loc = lang === 'en' ? 'en-US' : lang === 'el' ? 'el-GR' : 'ru-RU';
  return Number(n).toLocaleString(loc, { maximumFractionDigits: 1 });
}

/** Вариант E (Gio 14.10): подписи одной лестницы, общие для карточки и строки. */
function _ladderParts(l) {
  const u = LADDER_UNIT[l.id] ? ' ' + tri(...LADDER_UNIT[l.id]) : '';
  let big = '—';
  if (l.reached) {
    const tier = BENCH_TIERS[l.reached - 1];
    big = l.id === 'bench' ? tri(TIER_RU[tier], tier, TIER_EL[tier]) : _fmtNum(l.rungs[l.reached - 1]) + u;
  }
  let to = '';
  if (l.next !== null) {
    const nt = BENCH_TIERS[l.reached];
    to = tri('до', 'to', 'έως') + ' ' + (l.id === 'bench' ? tri(TIER_RU[nt], nt, TIER_EL[nt]) : _fmtNum(l.next) + u);
  }
  const left = l.next === null ? '' : `${tri('осталось', 'left', 'απομένουν')} ${_fmtNum(l.next - l.value)}${u}`;
  const have = l.next === null ? _fmtNum(l.value) + u : `${_fmtNum(l.value)} ${tri('из', 'of', 'από')} ${_fmtNum(l.next)}${u}`;
  const bar = `<div class="ar-lad-bar"><i style="--p:${currentFill(l).toFixed(3)}"></i></div>`;
  return { big, to, left, have, bar, label: tri(...LADDER_LABEL[l.id]), none: l.reached ? '' : ' none' };
}

/** @param {import('./badge-ladders.js').Ladder[]} ladders */
function _laddersHtml(ladders) {
  const { heroes, rest } = splitHeroes(ladders);
  const cards = heroes
    .map((l) => {
      const p = _ladderParts(l);
      return `
        <div class="ar-lad">
          <div class="ar-lad-lbl">${p.label}</div>
          <div class="ar-lad-head"><b class="ar-lad-val${p.none}${l.id === 'bench' ? ' tier' : ''}">${p.big}</b><span>${p.to}</span></div>
          ${p.bar}
          <div class="ar-lad-foot"><span>${p.have}</span><em>${p.left}</em></div>
        </div>`;
    })
    .join('');
  const rows = rest
    .map((l) => {
      const p = _ladderParts(l);
      return `
        <div class="ar-lad-row">
          <div class="ar-lad-rowhead"><span>${p.label}</span><b class="${p.none.trim()}">${p.big}</b></div>
          <div class="ar-lad-rowcap">${p.have}${p.left ? ' · ' + p.left : ''}</div>
          ${p.bar}
        </div>`;
    })
    .join('');
  const names = rest.map((l) => tri(...LADDER_LABEL[l.id])).join(', ');
  const more = rest.length
    ? `<button type="button" class="ar-lad-more" data-action="ar:toggleLadders" aria-expanded="false">
         <span><span class="ar-lad-morelbl">${tri('Все достижения', 'All achievements', 'Όλα τα επιτεύγματα')} · ${rest.length}</span><small>${names}</small></span>
         <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
       </button>
       <div class="ar-lad-rows" hidden>${rows}</div>`
    : '';
  return `<div class="ar-ladders">${cards}${more}</div>`;
}

// Пороги тиров живут в strength-engine.js (SCORE_TIERS) — здесь была копия,
// и разъезд порогов между hero и комнатой никто бы не заметил.
const _tierFromScore = tierFromScore;

/**
 * Собрать всё, что нужно любой вкладке. Раньше этот блок был скопирован в
 * `render()` и `switchTab()` — и копии успели разъехаться: возраст там считался
 * вычитанием годов (без учёта дня рождения), а в паспорте профиля — через
 * `computeAge`. Один и тот же атлет получал два разных скора на двух экранах.
 */
async function _buildContext() {
  const [workouts, orms, customName, colorIdx, frameIdx, profileStored, metrics, photo] =
    await Promise.all([
      DB.Workouts.getAll().catch(() => []),
      DB.OneRM.getAll().catch(() => []),
      DB.Settings.get('athlete-name', ''),
      DB.Settings.get('avatar-color', '0'),
      DB.Settings.get('avatar-frame', '0'),
      loadProfile().catch(() => null),
      DB.Metrics.latest().catch(() => null),
      DB.Settings.get('athlete-photo', null).then(safeImageDataUrl),
    ]);

  let profile = profileStored;
  const name = customName || profile?.name || (tri('Атлет', 'Athlete', 'Αθλητής'));
  const [c1, c2] = AVATAR_COLORS[(parseInt(colorIdx) || 0) % AVATAR_COLORS.length];
  const [f1, f2] = FRAME_COLORS[(parseInt(frameIdx) || 0) % FRAME_COLORS.length];
  const initials =
    name
      .split(' ')
      .map((s) => s[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'A';

  let oneRMs = mapOneRMs(orms);
  // DATA-2: 1RM и стаж из истории (флаг history-records); OFF — стор ORM и онбординг.
  if (flag('history-records')) {
    oneRMs = mergeOneRMs(oneRMs, oneRMsFromHistory(workouts));
    profile = { ...(profile || {}), experienceYears: effectiveExperienceYears(profile?.experienceYears, workouts) };
  }
  const total = powerTotal(oneRMs);
  const weight = metrics?.weight || 80;
  const height = metrics?.height || null;
  const sex = profile?.sex || 'm';
  const age = computeAge(profile?.dob);

  const breakdown = scoreBreakdown({
    total,
    bodyweight: weight,
    sex,
    age,
    experience: profile?.experienceYears,
    height,
  });
  const score = breakdown.score;
  const dots = breakdown.base;
  const tier = _tierFromScore(score);

  return {
    workouts,
    name,
    initials,
    c1,
    c2,
    f1,
    f2,
    colorIdx,
    frameIdx, ringId: flag('avatar-ring') ? await loadRingId() : 'brand', // AVA-1
    tierLabel: tri(TIER_RU[tier], tier, TIER_EL[tier]),
    tierColor: TIER_COLOR[tier],
    tier,
    streak: _calcStreak(workouts),
    total,
    score,
    dots,
    breakdown,
    oneRMs,
    age,
    sex,
    weight,
    height,
    unlockedAch: new Set(ACHIEVEMENTS.filter((a) => a.check(workouts)).map((a) => a.id)),
    ladders: flag('badge-ladders')
      ? buildLadders(workouts, { benchOneRM: oneRMs.bench, bodyweight: weight, sex, age })
      : null,
    metrics,
    photo,
    profile,
  };
}

export const AthleteRoom = (() => {
  let _overlay = null;
  /**
   * Контекст последнего render(). Переключение вкладки данных не меняет, а
   * пересчёт стоил полного чтения базы (все тренировки + 1RM + расшифровка
   * профиля + base64-фото) — отсюда и задержка в полсекунды на каждый тап.
   * Любая мутация (вес, имя, фото, цвет) идёт через render(), который кэш
   * перезаписывает, так что устареть ему негде.
   * @type {Object|null}
   */
  let _ctx = null;

  async function open() {
    haptic(15);
    _overlay = document.getElementById('athlete-room');
    if (!_overlay) return;

    _overlay.innerHTML = `<div class="ar-loader"></div>`;
    _overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    // F-10: комната не экран, в history её не было — Back листал то, что под ней.
    window.Nav?.registerOverlay({ id: 'athlete-room', el: _overlay, close });

    // Athlete Room — оверлей поверх ЛЮБОГО экрана, а не экран: в SCREEN_CSS
    // (lazy-css.js) его нет, и ensureScreenCss за него не отработает никогда.
    // При этом рендерит он чужой контент: вкладка «Метрики» — renderBodyStats
    // (.bs-*), вкладка «Сила» — renderLiftBars (.lift-*, .pp-*), таб-бар —
    // .bs-tab-bar. До LOAD-1 обе таблицы стояли в <head> и грузились всем, так
    // что зависимость была невидимой; после — открытие с Home/Train/Stats
    // рендерило голый HTML. Лоадер выше висит ровно на это ожидание.
    await ensureCss('css/body-stats.css', 'css/profile.css');

    await render();
  }

  function close() {
    haptic(10);
    if (!_overlay) return;
    _overlay.classList.remove('open');
    document.body.style.overflow = '';
    window.Nav?.unregisterOverlay('athlete-room');
    setTimeout(() => {
      _overlay.innerHTML = '';
    }, 350);
  }

  async function render() {
    const ctx = await _buildContext();
    _ctx = ctx;
    const activeTab = window._arActiveTab || 'profile';

    _overlay.innerHTML = `
      <div class="ar-sheet">
        <div class="ar-header" style="flex-direction: column; align-items: flex-start; padding-bottom: 0;">
          <div style="display: flex; align-items: center; width: 100%; justify-content: space-between; margin-bottom: var(--sp-2);">
            <button class="ar-back-btn" data-action="ar:close">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            </button>
            <div style="font-weight: var(--fw-bold); font-size: var(--fs-3);">${tri('Мой профиль', 'Athlete Room', 'Το προφίλ μου')}</div>
            <div style="width: 44px;"></div> <!-- spacer -->
          </div>
          <div class="bs-tab-bar" style="margin-bottom: 0; width: 100%; border-bottom-left-radius: 0; border-bottom-right-radius: 0;">
            <button class="bs-tab ${activeTab === 'profile' ? 'active' : ''}" data-action="ar:switchTab" data-tab="profile">${tri('Профиль', 'Profile', 'Προφίλ')}</button>
            <button class="bs-tab ${activeTab === 'strength' ? 'active' : ''}" data-action="ar:switchTab" data-tab="strength">${tri('Сила', 'Strength', 'Δύναμη')}</button>
            <button class="bs-tab ${activeTab === 'metrics' ? 'active' : ''}" data-action="ar:switchTab" data-tab="metrics">${tri('Замеры', 'Body Metrics', 'Μετρήσεις')}</button>
          </div>
        </div>

        <div class="ar-content" id="ar-tab-content" style="padding: var(--sp-2); overflow-y: auto; flex: 1;">
        </div>
      </div>
    `;

    _initSheetDrag();
    await switchTab(activeTab, ctx);
    _nextFrame(() => {
      const bar = _overlay?.querySelector('.bs-tab-bar');
      if (bar) initSegPill(bar);
    });
  }

  async function switchTab(tabId, dataContext = null) {
    haptic(10);
    window._arActiveTab = tabId === 'settings' ? 'profile' : tabId; // Fallback if settings was active

    // Update active state in UI if overlay is open
    if (_overlay) {
      _overlay.querySelectorAll('.bs-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tab === window._arActiveTab);
      });
      _nextFrame(() => {
        const bar = _overlay.querySelector('.bs-tab-bar');
        if (bar?._segPill) syncSegPill(bar);
      });
    }

    const container = document.getElementById('ar-tab-content');
    if (!container) return;

    // Контекст либо передан из render(), либо взят из кэша последнего render()
    // — переключение вкладки данных не меняет, а полное чтение базы стоило
    // задержки на каждый тап. Чтение остаётся только на аварийный случай
    // «switchTab до первого render()».
    const ctx = dataContext || _ctx || (_ctx = await _buildContext());

    if (window._arActiveTab === 'profile') {
      _renderProfileTab(container, ctx);
    } else if (window._arActiveTab === 'strength') {
      _renderStrengthTab(container, ctx);
    } else if (window._arActiveTab === 'metrics') {
      _renderMetricsTab(container, ctx);
    }
  }

  function _renderProfileTab(container, ctx) {
    const {
      name,
      initials,
      c1,
      c2,
      f1,
      f2,
      tierLabel,
      tierColor,
      streak,
      total,
      score,
      dots,
      unlockedAch,
      ladders,
      photo,
      metrics,
    } = ctx;

    const avatarHtml = flag('avatar-ring') ? ringRoomAvatarHtml(photo, c1, c2, initials, ctx.ringId) : photo
      ? `<div class="ar-avatar has-photo" style="background-image: url('${photo}')" data-action="ar:photoUpload">
           <div class="ar-avatar-ring" style="--c1:${f1}; --c2:${f2}"></div><div style="position:absolute; bottom:-4px; right:-4px; background:var(--c-surface); border-radius:50%; width:24px; height:24px; display:flex; align-items:center; justify-content:center; box-shadow:0 2px 8px rgba(0,0,0,0.5); pointer-events:none;"><svg viewBox="0 0 24 24" fill="none" stroke="var(--c-text-2)" stroke-width="2" width="12" height="12"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg></div>
         </div>`
      : `<div class="ar-avatar" id="ar-avatar-circle" style="background: linear-gradient(135deg, ${c1}, ${c2})" data-action="ar:photoUpload">
           <div class="ar-avatar-ring" style="--c1:${f1}; --c2:${f2}"></div><div style="position:absolute; bottom:-4px; right:-4px; background:var(--c-surface); border-radius:50%; width:24px; height:24px; display:flex; align-items:center; justify-content:center; box-shadow:0 2px 8px rgba(0,0,0,0.5); pointer-events:none;"><svg viewBox="0 0 24 24" fill="none" stroke="var(--c-text-2)" stroke-width="2" width="12" height="12"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg></div>
           <div class="ar-avatar-initials">${initials}</div><div style="position:absolute; bottom:-4px; right:-4px; background:var(--c-surface); border-radius:50%; width:24px; height:24px; display:flex; align-items:center; justify-content:center; box-shadow:0 2px 8px rgba(0,0,0,0.5); pointer-events:none;"><svg viewBox="0 0 24 24" fill="none" stroke="var(--c-text-2)" stroke-width="2" width="12" height="12"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg></div>
         </div>`;

    container.innerHTML = `
          <div class="ar-passport">
            <div style="position:relative">
              ${avatarHtml}
              ${photo ? `<button class="ar-remove-photo" data-action="ar:removePhoto" title="Remove photo">&times;</button>` : ''}
              <input type="file" id="ar-photo-input" accept="image/jpeg, image/png, image/webp" style="display:none" data-change="ar:photoSelected">
            </div>
            
            <div class="ar-name" data-action="ar:editName">
              <span>${esc(name)}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" style="opacity:0.5"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </div>
            
            <div class="ar-tier" style="color: ${tierColor}">
              <div class="ar-tier-dot" style="background: ${tierColor}; box-shadow: 0 0 8px ${tierColor};"></div>
              ${tierLabel}
            </div>
          </div>

          <div class="ar-stats" style="margin-bottom:var(--sp-1-5)">
            <div class="ar-stat" data-action="ar:editStat" data-stat="weight" data-val="${metrics?.weight || 80}" style="cursor:pointer">
              <div class="ar-stat-val">${metrics?.weight || '—'} <span style="font-size:var(--fs-1);opacity:0.6">kg</span></div>
              <div class="ar-stat-lbl">${tri('Вес', 'Weight', 'Βάρος')} <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="10" height="10" style="margin-left:var(--sp-0-5); opacity:0.5"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></div>
            </div>
            <div class="ar-stat" data-action="ar:editStat" data-stat="height" data-val="${metrics?.height || 180}" style="cursor:pointer">
              <div class="ar-stat-val">${metrics?.height || '—'} <span style="font-size:var(--fs-1);opacity:0.6">cm</span></div>
              <div class="ar-stat-lbl">${tri('Рост', 'Height', 'Ύψος')} <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="10" height="10" style="margin-left:var(--sp-0-5); opacity:0.5"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></div>
            </div>
            <div class="ar-stat" style="box-shadow: 0 4px 16px ${tierColor}20; border-color: ${tierColor}40">
              <div class="ar-stat-val" style="color: ${tierColor}; text-shadow: 0 0 12px ${tierColor}80">${Math.round(score)}</div>
              <div class="ar-stat-lbl">${tri('Очки', 'Score', 'Σκορ')}</div>
            </div>
          </div>
          <div class="ar-stats">
            <div class="ar-stat">
              <div class="ar-stat-val">${streak} <span style="font-size:var(--fs-1);opacity:0.6">d</span></div>
              <div class="ar-stat-lbl">${tri('Стрик', 'Streak', 'Σερί')}</div>
            </div>
            <div class="ar-stat">
              <div class="ar-stat-val">${total} <span style="font-size:var(--fs-1);opacity:0.6">kg</span></div>
              <div class="ar-stat-lbl">${tri('Сумма 1RM', '1RM Total', 'Σύνολο 1RM')}</div>
            </div>
            <div class="ar-stat" style="box-shadow: 0 4px 16px ${tierColor}20; border-color: ${tierColor}40">
              <div class="ar-stat-val" style="color: ${tierColor}; text-shadow: 0 0 12px ${tierColor}80">${Math.round(dots)}</div>
              <div class="ar-stat-lbl">DOTS</div>
            </div>
          </div>

          ${flag('room-journal') ? journalRowHtml(ctx.workouts) : ''}
          <div class="ar-section-label">${tri('Достижения', 'Achievements', 'Επιτεύγματα')}</div>
          ${ladders ? _laddersHtml(ladders) : `<div class="ar-achievements">
            ${ACHIEVEMENTS.map((a) => {
              const unlocked = unlockedAch.has(a.id);
              return `
                <div class="ar-ach-card ${unlocked ? 'unlocked' : 'locked'}">
                  <div class="ar-ach-icon">${a.icon}</div>
                  <div class="ar-ach-title">${tri(a.ru, a.en, a.el)}</div>
                  <div class="ar-ach-status">${unlocked ? '<svg viewBox="0 0 24 24" fill="none" stroke="#00e676" stroke-width="2.5" width="14" height="14"><polyline points="20 6 9 17 4 12"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>'}</div>
                </div>`;
            }).join('')}
          </div>`}

          <div class="ar-name-editor" id="ar-stat-editor" style="display:none; position:absolute; inset:0; background:var(--c-bg-1); z-index:10; padding:var(--sp-2);">
            <div class="ar-editor-card">
              <div class="ar-editor-label" id="ar-stat-label">Value</div>
              <input type="number" id="ar-stat-input" class="ar-name-input" value="0" step="0.1">
              <div class="ar-editor-actions" style="margin-top:var(--sp-3)">
                <button class="ar-btn-save" data-action="ar:saveStat">${tri('Сохранить', 'Save', 'Αποθήκευση')}</button>
                <button class="ar-btn-cancel" data-action="ar:cancelStatEdit">${tri('Отмена', 'Cancel', 'Ακύρωση')}</button>
              </div>
            </div>
          </div>
          <div class="ar-name-editor" id="ar-name-editor" style="display:none; position:absolute; inset:0; background:var(--c-bg-1); z-index:10; padding:var(--sp-2);">
            <div class="ar-editor-card">
              <div class="ar-editor-label">${tri('Имя', 'Name', 'Όνομα')}</div>
              <input type="text" id="ar-name-input" class="ar-name-input" value="${esc(name)}" maxlength="25">
              
              <div class="ar-editor-label" style="margin-top:var(--sp-2)">${tri('Дата рождения', 'Date of Birth', 'Ημερομηνία γέννησης')}</div>
              <div style="margin-top:var(--sp-1)">${dobSelectsHtml(ctx.profile?.dob || '', 'ar-dob')}</div>

              <div class="ar-editor-label" style="margin-top:var(--sp-2)">${tri('Пол', 'Sex', 'Φύλο')}</div>
              <select id="ar-sex-input" class="ar-name-input" style="background:var(--c-bg-2); border:1px solid var(--c-border); color:var(--c-text-1); border-radius:12px; height:48px; padding:0 var(--sp-2); width:100%; font-size:var(--fs-3); margin-top:var(--sp-1);">
                <option value="m" ${ctx.profile?.sex !== 'f' ? 'selected' : ''}>${tri('Мужской', 'Male', 'Άνδρας')}</option>
                <option value="f" ${ctx.profile?.sex === 'f' ? 'selected' : ''}>${tri('Женский', 'Female', 'Γυναίκα')}</option>
              </select>
              
              <div class="ar-editor-colors-label" style="margin-top:var(--sp-2)">${tri('Цвет аватара', 'Avatar Color', 'Χρώμα avatar')}</div>
              <div class="ar-color-row">
                ${AVATAR_COLORS.map(
                  ([e, t], i) => `
                  <div class="ar-color-swatch ${i === (parseInt(ctx.colorIdx) || 0) ? 'active' : ''}"
                       style="background:linear-gradient(135deg, ${e}, ${t})"
                       data-action="ar:selectColor" data-i="${i}"></div>`
                ).join('')}
              </div>

              ${flag('avatar-ring') ? ringPickerHtml(ctx.ringId) : `<div class="ar-editor-colors-label" style="margin-top:var(--sp-2)">${tri('Цвет рамки', 'Frame Color', 'Χρώμα πλαισίου')}</div>
              <div class="ar-color-row">
                ${FRAME_COLORS.map(
                  ([e, t], i) => `
                  <div class="ar-color-swatch ar-frame-swatch ${i === (parseInt(ctx.frameIdx) || 0) ? 'active' : ''}"
                       style="background:conic-gradient(from 0deg, ${e}, ${t}, ${e})"
                       data-action="ar:selectFrame" data-i="${i}"></div>`
                ).join('')}
              </div>`}

              <div class="ar-editor-actions" style="margin-top:var(--sp-3)">
                <button class="ar-btn-save" data-action="ar:saveName">${tri('Применить', 'Apply', 'Εφαρμογή')}</button>
                <button class="ar-btn-cancel" data-action="ar:cancelEdit">${tri('Отмена', 'Cancel', 'Ακύρωση')}</button>
              </div>
            </div>
          </div>
    `;
    setTimeout(initAvatar, 50);
  }

  /**
   * Вкладка «Сила» — PP-3 + PCT-1.
   *
   * Отвечает ровно на два вопроса, которые раньше висели без ответа:
   * «что это за цифра рядом с тиром» и «откуда взялся Топ X%».
   */
  function _renderStrengthTab(container, ctx) {
    const { breakdown: b, total, oneRMs, weight, sex, age, profile } = ctx;
    const SCALE_MAX = SCORE_TIERS[SCORE_TIERS.length - 1].min + 30; // немного воздуха за «Элитой»
    const pos = Math.max(0, Math.min(100, (b.score / SCALE_MAX) * 100));
    const tierLabel = (id) => tri(TIER_RU[id], id, TIER_EL[id]);

    // Ступени тира на шкале — те же пороги, что решают, каким словом назвать атлета.
    const ticks = SCORE_TIERS.slice(1)
      .map(
        (t) => `
      <div class="ar-sc-tick" style="left:${(t.min / SCALE_MAX) * 100}%">
        <div class="ar-sc-tick-line"></div>
        <div class="ar-sc-tick-lbl">${t.min}</div>
      </div>`
      )
      .join('');

    /** Строка разложения: множитель + причина, почему он такой. */
    const modRow = (label, value, why) => {
      const idle = Math.abs(value - 1) < 0.0005;
      return `
      <div class="ar-sc-row${idle ? ' ar-sc-row-idle' : ''}">
        <div class="ar-sc-row-lbl">${esc(label)}</div>
        <div class="ar-sc-row-why">${esc(why)}</div>
        <div class="ar-sc-row-val">${idle ? '×1.00' : `×${value.toFixed(2)}`}</div>
      </div>`;
    };

    const ageWhy = !age
      ? tri('возраст не указан', 'age not set', 'δεν έχει οριστεί ηλικία')
      : age >= 40
        ? tri(`${age} лет — надбавка мастеру`, `${age} yo — masters bonus`, `${age} ετών — bonus masters`)
        : age <= 23
          ? tri(`${age} лет — надбавка юниору`, `${age} yo — junior bonus`, `${age} ετών — bonus junior`)
          : tri(`${age} лет — пиковый возраст`, `${age} yo — prime years`, `${age} ετών — ηλικία κορύφωσης`);

    const levWhy =
      b.bmi == null
        ? tri('нужен рост в замерах', 'height not set', 'χρειάζεται ύψος στις μετρήσεις')
        : b.bmi < 25
          ? tri(`BMI ${b.bmi.toFixed(1)} — длинная амплитуда`, `BMI ${b.bmi.toFixed(1)} — longer range of motion`, `BMI ${b.bmi.toFixed(1)} — μεγαλύτερο εύρος κίνησης`)
          : tri(`BMI ${b.bmi.toFixed(1)} — рычаги без надбавки`, `BMI ${b.bmi.toFixed(1)} — no leverage bonus`, `BMI ${b.bmi.toFixed(1)} — χωρίς bonus μοχλών`);

    const exp = profile?.experienceYears;
    const expWhy =
      typeof exp !== 'number'
        ? tri('опыт не указан', 'experience not set', 'δεν έχει οριστεί εμπειρία')
        : exp < 1
          ? tri('меньше года в зале', 'under a year of training', 'λιγότερο από έναν χρόνο στο γυμναστήριο')
          : exp < 3
            ? tri(`${exp} г. опыта — ещё новичок`, `${exp}y — still a novice`, `${exp} έτη — ακόμη αρχάριος`)
            : tri(`${exp} г. опыта — надбавки нет`, `${exp}y — no bonus`, `${exp} έτη — χωρίς bonus`);

    // Лучшее из четырёх движений — именно оно даёт «Топ X%» в паспорте.
    let best = null;
    ['bench', 'squat', 'deadlift', 'ohp'].forEach((lift) => {
      const rm = oneRMs[lift];
      if (!rm) return;
      const res = exrxTier({ lift, sex, bodyweight: weight, oneRM: rm, age: age || 30 });
      if (res && (!best || res.percentile > best.percentile)) best = { ...res, lift, rm };
    });
    const LIFT_RU = { bench: 'жим лёжа', squat: 'присед', deadlift: 'становая', ohp: 'жим стоя' };
    const LIFT_EN = { bench: 'bench', squat: 'squat', deadlift: 'deadlift', ohp: 'overhead press' };
    // Greek gyms use the English lift names (see exercise-label.js), so EL reads from LIFT_EN.

    const empty = !total;

    container.innerHTML = `
      <div class="ar-sc-head">
        <div class="ar-sc-score">${b.score || '—'}</div>
        <div class="ar-sc-tier">${esc(tierLabel(b.tier))}</div>
        <div class="ar-sc-cap">${tri('Скор атлета', 'Athlete score', 'Σκορ αθλητή')}</div>
      </div>

      <div class="ar-sc-scale">
        <div class="ar-sc-track"><div class="ar-sc-fill" style="width:${pos}%"></div></div>
        ${ticks}
        <div class="ar-sc-marker" style="left:${pos}%"></div>
      </div>

      <div class="ar-sc-next">
        ${
          empty
            ? tri('Запиши присед, жим и становую — скор появится сам', 'Log squat, bench and deadlift — the score follows', 'Κατέγραψε squat, bench και deadlift — το σκορ εμφανίζεται μόνο του')
            : b.next
              ? tri(`До тира «${esc(tierLabel(b.next.id))}» осталось <b>+${b.kgToNext} кг</b> в сумме трёх`, `<b>+${b.kgToNext} kg</b> on the big three to reach ${esc(tierLabel(b.next.id))}`, `Για την κατηγορία «${esc(tierLabel(b.next.id))}» λείπουν <b>+${b.kgToNext} kg</b> στο σύνολο των τριών`)
              : tri('Высший тир — выше некуда', 'Top tier — nothing above', 'Ανώτατη κατηγορία — δεν υπάρχει παραπάνω')
        }
      </div>

      ${
        empty
          ? ''
          : `
      <div class="ar-section-label">${tri('Из чего собран скор', 'How the score is built', 'Πώς σχηματίζεται το σκορ')}</div>
      <div class="ar-sc-card">
        <div class="ar-sc-row ar-sc-row-base">
          <div class="ar-sc-row-lbl">DOTS</div>
          <div class="ar-sc-row-why">${
            tri(`${total} кг суммы при весе ${weight} кг`, `${total} kg total at ${weight} kg bodyweight`, `${total} kg σύνολο με σωματικό βάρος ${weight} kg`)
          }</div>
          <div class="ar-sc-row-val">${b.base}</div>
        </div>
        ${modRow(tri('Возраст', 'Age', 'Ηλικία'), b.ageMod, ageWhy)}
        ${modRow(tri('Рычаги', 'Leverage', 'Μοχλοί'), b.leverageMod, levWhy)}
        ${modRow(tri('Опыт', 'Experience', 'Εμπειρία'), b.expMod, expWhy)}
        <div class="ar-sc-row ar-sc-row-total">
          <div class="ar-sc-row-lbl">${tri('Итог', 'Score', 'Σκορ')}</div>
          <div class="ar-sc-row-why">${tri('DOTS × три коэффициента', 'DOTS × three modifiers', 'DOTS × τρεις συντελεστές')}</div>
          <div class="ar-sc-row-val">${b.score}</div>
        </div>
      </div>

      <div class="ar-sc-note">
        ${
          tri('DOTS — коэффициент из пауэрлифтинга: он уже уравнивает атлетов разного веса, поэтому сумма в килограммах сама по себе ничего не говорит.', 'DOTS is a powerlifting coefficient: it already normalises across bodyweights, so raw kilograms alone say little.', 'Το DOTS είναι συντελεστής του powerlifting: εξισώνει ήδη αθλητές διαφορετικού βάρους, γι’ αυτό τα ακατέργαστα κιλά από μόνα τους λένε λίγα.')
        }
      </div>

      ${
        best
          ? `
      <div class="ar-section-label">${tri('Откуда «Топ»', 'Where “Top” comes from', 'Από πού προκύπτει το «Top»')}</div>
      <div class="ar-sc-card">
        <div class="ar-sc-pct">${tri('Топ', 'Top', 'Top')} ${100 - best.percentile}%</div>
        <div class="ar-sc-note" style="margin:0">
          ${
            tri(`Лучшее из четырёх движений — ${LIFT_RU[best.lift]} ${best.rm} кг. Сравнение идёт по таблицам ExRx для пола, веса тела и возраста, а не с другими пользователями приложения.`, `Best of the four lifts — ${LIFT_EN[best.lift]} ${best.rm} kg. Compared against ExRx tables for your sex, bodyweight and age, not against other app users.`, `Η καλύτερη από τις τέσσερις κινήσεις — ${LIFT_EN[best.lift]} ${best.rm} kg. Η σύγκριση γίνεται με πίνακες ExRx για φύλο, σωματικό βάρος και ηλικία, όχι με άλλους χρήστες της εφαρμογής.`)
          }
        </div>
      </div>`
          : ''
      }
      `
      }

      ${renderLiftBars(oneRMs, weight, sex, age, getLang())}
    `;
  }

  function _renderMetricsTab(container) {
    // Пара с инсетом .ar-content (--sp-2): отрицательный margin гасит верхний
    // отступ вкладки, поэтому переводится только вместе с ним.
    container.innerHTML = `<div id="ar-body-stats-root" style="margin-top: calc(-1 * var(--sp-2));"></div>`;
    import('../body-stats.js').then((mod) => {
      const root = document.getElementById('ar-body-stats-root');
      if (root) {
        mod.renderBodyStats(root);
      }
    });
  }

  function editName() {
    const ed = document.getElementById('ar-name-editor');
    if (ed) ed.style.display = 'block';
    document.getElementById('ar-name-input')?.focus();
  }

  function cancelEdit() {
    const ed = document.getElementById('ar-name-editor');
    if (ed) ed.style.display = 'none';
  }

  let _currentStat = null;
  function editStat(type, val) {
    _currentStat = type;
    const ed = document.getElementById('ar-stat-editor');
    const lbl = document.getElementById('ar-stat-label');
    const inp = /** @type {HTMLInputElement} */ (document.getElementById('ar-stat-input'));
    if (!ed || !lbl || !inp) return;
    lbl.textContent =
      type === 'weight'
        ? tri('Вес (кг)', 'Weight (kg)', 'Βάρος (kg)')
        : tri('Рост (см)', 'Height (cm)', 'Ύψος (cm)');
    inp.value = val;
    ed.style.display = 'block';
    inp.focus();
  }

  function cancelStatEdit() {
    const ed = document.getElementById('ar-stat-editor');
    if (ed) ed.style.display = 'none';
    _currentStat = null;
  }

  async function saveStat() {
    haptic(15);
    const inp = /** @type {HTMLInputElement|null} */ (document.getElementById('ar-stat-input'));
    const val = parseFloat(inp?.value ?? '');
    if (!val || val <= 0) {
      shakeField(inp);
      haptic([20, 50, 20]);
      return;
    }

    const latest = await DB.Metrics.latest();
    const w = _currentStat === 'weight' ? val : latest?.weight || 80;
    const h = _currentStat === 'height' ? val : latest?.height || 180;

    await updateWeightAndHeight(w, h);
    cancelStatEdit();
    render();

    // UI Refresh
    if (window.Dashboard?.load) window.Dashboard.load();
    const sProfile = document.getElementById('s-profile');
    if (sProfile && sProfile.classList.contains('active')) {
      const { renderProfile } = await import('../profile.view.js');
      renderProfile(sProfile);
    }
    const statLbl =
      _currentStat === 'weight' ? (tri('Вес', 'Weight', 'Βάρος')) : tri('Рост', 'Height', 'Ύψος');
    window.Toast?.show(tri(`${statLbl} обновлён`, `${statLbl} updated`, `Ενημερώθηκε: ${statLbl}`), 'success');
  }

  async function saveName() {
    const input = document.getElementById('ar-name-input');
    const sexInput = document.getElementById('ar-sex-input');
    if (!input || !sexInput) return;

    const newName = input.value.trim();
    const dob = readDobFromSelects('ar-dob');
    const sex = sexInput.value;

    // updateProfile уже импортирован статически (см. шапку файла).
    // Идёт ПЕРЕД записью 'athlete-name': если этот await упадёт, имя не
    // осядет частично без dob/sex — тот же класс рассинхрона, что чинил F-1.
    await updateProfile({ dob, sex, name: newName || undefined });

    if (newName) {
      await DB.Settings.set('athlete-name', newName);
    }

    cancelEdit();
    render();

    // Dispatch event so Passport updates
    window.dispatchEvent(new Event('ap-sync-status'));

    // UI Refresh
    const sProfile = document.getElementById('s-profile');
    if (sProfile && sProfile.classList.contains('active')) {
      const { renderProfile } = await import('../profile.view.js');
      renderProfile(sProfile);
    }
    window.Toast?.show(tri('Имя обновлено', 'Name updated', 'Το όνομα ενημερώθηκε'), 'success');
  }

  async function cycleColor() {
    haptic(5);
    const curr = parseInt(await DB.Settings.get('avatar-color', '0')) || 0;
    await selectColor((curr + 1) % AVATAR_COLORS.length);
  }

  async function selectColor(idx) {
    haptic(10);
    await DB.Settings.set('avatar-color', String(idx));
    render();
    initAvatar();
  }

  async function selectFrame(idx) {
    haptic(10);
    await DB.Settings.set('avatar-frame', String(idx));
    render();
    initAvatar();
  }

  async function initAvatar() {
    const btn = document.getElementById('athlete-avatar-btn');
    if (!btn || (flag('avatar-ring') && initHeaderRing(btn, AVATAR_COLORS))) return; // AVA-1
    const [colorIdx, photo, customName, profile] = await Promise.all([
      DB.Settings.get('avatar-color', '0'),
      DB.Settings.get('athlete-photo', null).then(safeImageDataUrl),
      DB.Settings.get('athlete-name', ''),
      loadProfile(),
    ]);
    const [c1, c2] = AVATAR_COLORS[(parseInt(colorIdx) || 0) % AVATAR_COLORS.length];
    const name = customName || profile?.name || 'Athlete';
    const initials =
      name
        .split(' ')
        .map((s) => s[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase() || 'A';

    // Кнопка — только хит-бокс 48x48 (a11y tap target); красится кружок внутри.
    const face = document.getElementById('athlete-avatar-face') || btn;

    if (photo) {
      btn.classList.add('has-photo');
      face.style.setProperty('--avatar-img', `url(${photo})`);
      face.style.background = '';
      const ini = document.getElementById('athlete-avatar-initials');
      if (ini) ini.style.display = 'none';
    } else {
      btn.classList.remove('has-photo');
      face.style.removeProperty('--avatar-img');
      face.style.background = `linear-gradient(135deg, ${c1}, ${c2})`;
      const ini = document.getElementById('athlete-avatar-initials');
      if (ini) {
        ini.style.display = 'block';
        ini.textContent = initials;
      }
    }
  }

  function triggerPhotoUpload() {
    document.getElementById('ar-photo-input')?.click();
  }

  function handlePhotoSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const base64 = ev.target?.result;
      if (base64) {
        _openCropModal(base64);
      }
    };
    reader.readAsDataURL(file);
    // Reset input so the same file can be selected again
    e.target.value = '';
  }

  function _openCropModal(base64) {

    const modal = document.createElement('div');
    modal.className = 'ar-crop-modal';
    modal.innerHTML = `
      <div class="ar-crop-card">
        <div class="ar-crop-header">
          <div class="ar-crop-title">${tri('Масштаб и положение', 'Scale and position', 'Κλίμακα και θέση')}</div>
        </div>
        <div class="ar-crop-view-container">
          <div class="ar-crop-mask"></div>
          <img id="ar-crop-img" class="ar-crop-img" src="${base64}" draggable="false">
        </div>
        <div class="ar-crop-controls">
          <div class="ar-crop-zoom-label">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <span>${tri('Масштаб', 'Zoom', 'Ζουμ')}</span>
          </div>
          <input type="range" id="ar-crop-zoom" min="1" max="4" step="0.05" value="1" class="ar-crop-slider">
        </div>
        <div class="ar-crop-actions">
          <button class="ar-btn-save" id="ar-crop-apply">${tri('Применить', 'Apply', 'Εφαρμογή')}</button>
          <button class="ar-btn-cancel" id="ar-crop-cancel">${tri('Отмена', 'Cancel', 'Ακύρωση')}</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const img = modal.querySelector('#ar-crop-img');
    const zoomSlider = modal.querySelector('#ar-crop-zoom');
    const btnApply = modal.querySelector('#ar-crop-apply');
    const btnCancel = modal.querySelector('#ar-crop-cancel');

    let scale = 1,
      tx = 0,
      ty = 0;
    let isDragging = false,
      startX = 0,
      startY = 0;
    const BOX_SIZE = 180; // Size of the mask box

    img.onload = () => {
      const ratio = img.naturalWidth / img.naturalHeight;
      if (ratio > 1) {
        img.height = BOX_SIZE;
        img.width = BOX_SIZE * ratio;
      } else {
        img.width = BOX_SIZE;
        img.height = BOX_SIZE / ratio;
      }
      img.style.width = img.width + 'px';
      img.style.height = img.height + 'px';
      _updateTransform();
    };

    function _updateTransform() {
      img.style.transform = `translate(-50%, -50%) translate(${tx}px, ${ty}px) scale(${scale})`;
    }

    const onPointerDown = (e) => {
      isDragging = true;
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      startX = clientX - tx;
      startY = clientY - ty;
    };

    const onPointerMove = (e) => {
      if (!isDragging) return;
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      tx = clientX - startX;
      ty = clientY - startY;
      _updateTransform();
    };

    const onPointerUp = () => {
      isDragging = false;
    };

    img.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
    img.addEventListener('touchstart', onPointerDown, { passive: true });
    window.addEventListener('touchmove', onPointerMove, { passive: true });
    window.addEventListener('touchend', onPointerUp);

    zoomSlider.addEventListener('input', (e) => {
      scale = parseFloat(e.target.value);
      _updateTransform();
    });

    const cleanup = () => {
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('mouseup', onPointerUp);
      window.removeEventListener('touchmove', onPointerMove);
      window.removeEventListener('touchend', onPointerUp);
      modal.remove();
    };

    btnCancel.onclick = cleanup;

    btnApply.onclick = async () => {
      const rectImg = img.getBoundingClientRect();
      const rectMask = img.parentElement.getBoundingClientRect();
      // Center of mask
      const cx = rectMask.left + rectMask.width / 2;
      const cy = rectMask.top + rectMask.height / 2;

      // Offset of mask top-left relative to image top-left
      const offX = cx - BOX_SIZE / 2 - rectImg.left;
      const offY = cy - BOX_SIZE / 2 - rectImg.top;

      // Calculate scale of natural image vs rendered image bounds
      const scaleX = img.naturalWidth / rectImg.width;
      const scaleY = img.naturalHeight / rectImg.height;

      const sx = offX * scaleX;
      const sy = offY * scaleY;
      const sWidth = BOX_SIZE * scaleX;
      const sHeight = BOX_SIZE * scaleY;

      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, 400, 400);
        const finalBase64 = canvas.toDataURL('image/jpeg', 0.9);
        await DB.Settings.set('athlete-photo', finalBase64);
        render();
        initAvatar();

        // Dynamic UI Refresh
        if (window.Dashboard?.load) window.Dashboard.load();
        const sProfile = document.getElementById('s-profile');
        if (sProfile && sProfile.classList.contains('active')) {
          const { renderProfile } = await import('../profile.view.js');
          renderProfile(sProfile);
        }
      }
      cleanup();
    };
  }

  async function removePhoto() {
    await DB.Settings.set('athlete-photo', null);
    render();
    initAvatar();
  }

  function _initSheetDrag() {
    const sheet = _overlay?.querySelector('.ar-sheet');
    if (!sheet) return;
    let startY = 0,
      currentY = 0;
    sheet.addEventListener(
      'touchstart',
      (e) => {
        if (sheet.scrollTop > 0) return;
        startY = e.touches[0].clientY;
        sheet.style.transition = 'none';
      },
      { passive: true }
    );
    sheet.addEventListener(
      'touchmove',
      (e) => {
        if (sheet.scrollTop > 0) return;
        currentY = e.touches[0].clientY - startY;
        if (currentY > 0) sheet.style.transform = `translateY(${currentY}px)`;
      },
      { passive: true }
    );
    sheet.addEventListener('touchend', () => {
      sheet.style.transition = '';
      if (currentY > 120) close();
      else sheet.style.transform = '';
      currentY = 0;
    });
  }

  return {
    open,
    close,
    switchTab,
    editName,
    cancelEdit,
    saveName,
    cycleColor,
    selectColor,
    selectFrame,
    initAvatar,
    triggerPhotoUpload,
    handlePhotoSelected,
    removePhoto,
    editStat,
    cancelStatEdit,
    saveStat,
  };
})();
