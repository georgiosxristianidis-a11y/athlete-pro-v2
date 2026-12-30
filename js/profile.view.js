// @ts-check
/* ════════════════════════════════════════════════════════
   profile.view.js — Barrel + render entry for Profile Passport UI
   ════════════════════════════════════════════════════════ */

import { computeAge, loadPassportSources, getAvatarAppearance, getStoredLang } from './profile.store.js';
import { mapOneRMs } from './shared/lift-map.js';
import { flag } from './flags.js';
import { mergeOneRMs, oneRMsFromHistory, effectiveExperienceYears } from './shared/exercise-records.js';
import { renderPassportHero } from './profile.view/passport-hero.js';
import { renderBento }        from './profile.view/bento.js';
import { renderHexagonRadar } from './profile.view/hexagon-radar.js';
import { renderLiftBars }     from './profile.view/lift-bars.js';

export { renderPassportHero, renderBento, renderHexagonRadar, renderLiftBars };

/**
 * Render the full Passport UI into a container element.
 * @param {HTMLElement} container
 * @param {string} [lang]
 */
export async function renderProfile(container, lang) {
  const resolvedLang = lang || (await getStoredLang());

  const sources = await loadPassportSources();
  const { workouts, latestMetrics, oneRMsRaw } = sources;
  let profile = sources.profile;

  const metrics = latestMetrics || null;
  const bw = metrics?.weight || 80;
  const age = computeAge(profile.dob);
  let oneRMs = mapOneRMs(oneRMsRaw);
  // DATA-2: 1RM и стаж из истории (флаг history-records); OFF — стор ORM и онбординг.
  if (flag('history-records')) {
    oneRMs = mergeOneRMs(oneRMs, oneRMsFromHistory(workouts));
    profile = { ...profile, experienceYears: effectiveExperienceYears(profile.experienceYears, workouts) };
  }

  // PP-3: ячейка «DOTS» из бенто убрана — DOTS и скор висели рядом как два
  // независимых показателя, хотя второй производен от первого. Полный разбор
  // теперь на вкладке «Сила» в Athlete Room, вход — пилюля скора в hero.
  //
  // DATA-1: туда же ушли и полосы по подъёмам (renderLiftBars). Один и тот же
  // блок «Силовые показатели» рендерился дважды — здесь и на вкладке «Сила»
  // (athlete-room.js), — причём во второй раз рядом с разбором, который эти
  // цифры объясняет. Здесь остаётся радар: обзор, а не таблица. Тупика нет —
  // вход в детали держит пилюля скора (pp:openScore сразу открывает нужную
  // вкладку, см. profile.view/passport-hero.js).
  //
  // PASSPORT-C+ (flag OFF по умолчанию): ленивый import() держит OFF-путь
  // побитно нетронутым; единственное присваивание разметки соблюдает AUD-1.
  const hero = renderPassportHero(profile, metrics, oneRMs, resolvedLang);
  const radar = renderHexagonRadar(oneRMs, bw, profile.sex, age, workouts, resolvedLang);
  let markup;
  let afterRender = null;
  if (flag('passport-c-plus')) {
    const { buildPassportCMarkup, bindPassportC } = await import('./profile.view/passport-c.js');
    const ctx = { profile, metrics, oneRMs, workouts, age, lang: resolvedLang };
    markup = hero + buildPassportCMarkup(ctx) + radar;
    afterRender = () => bindPassportC(container, ctx);
  } else {
    markup = hero + renderBento(workouts, resolvedLang) + radar;
  }

  container.innerHTML = markup;
  if (afterRender) afterRender();

  // Post-render: Apply AthleteRoom photo and colors
  _syncAvatar(container);
}

/** @param {HTMLElement} container */
async function _syncAvatar(container) {
  const { photo, colorIdx, ringId } = await getAvatarAppearance();

  const avatar = container.querySelector('#pp-avatar-main');
  const ring = container.querySelector('#pp-avatar-ring-main');
  if (!avatar) return;

  // AVA-1: кольцо красит CSS по id токена; фото — слой --ava-face, не инлайн-фон
  // (инлайн background перебил бы три слоя кольца).
  if (avatar.classList.contains('ava-ring')) {
    avatar.dataset.ring = ringId;
    if (photo) {
      avatar.style.setProperty('--ava-face', `url("${photo}")`);
      const initials = avatar.querySelector('.pp-avatar-initials');
      if (initials) initials.style.display = 'none';
    }
    return;
  }

  if (photo) {
    avatar.style.backgroundImage = `url(${photo})`;
    avatar.style.backgroundSize = 'cover';
    const initials = avatar.querySelector('.pp-avatar-initials');
    if (initials) initials.style.display = 'none';
  }

  // Ring color matching AthleteRoom palette
  const palettes = [
    ['#4f46e5', '#06b6d4'], ['#10b981', '#059669'], ['#f59e0b', '#d97706'],
    ['#ec4899', '#be185d'], ['#8b5cf6', '#6d28d9']
  ];
  const [c1] = palettes[colorIdx % palettes.length];
  if (ring) {
    ring.style.borderColor = c1;
    ring.style.opacity = '0.4';
  }
}
