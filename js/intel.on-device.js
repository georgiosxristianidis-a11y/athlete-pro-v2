// @ts-check
/**
 * CORE-06 — «На устройстве · 0 ₽»: спокойный режим Core без ИИ.
 *
 * Было: плашка с замком «Локальный режим… ИИ выключен» и «НЕТ КЛЮЧА» в шапке —
 * пугает и ничего не даёт. Стало: карточка того, что Панда уже делает на
 * телефоне (нагрузка по мышцам за 72 ч, биометрия без ИИ), и тихая дверь
 * «Подключить ключ» в настройки ИИ. Числа — из тех же локальных движков, что
 * и раньше (`Heatmap.compute()` → `fatiguePercent`), сети здесь нет вовсе.
 *
 * Флаг 'core-on-device' (дефолт OFF): OFF — шапка и плашка побитно прежние.
 * Тексты — через tri(): словарь locale.store.js стоит на потолке храповика.
 */
import { flag } from './flags.js';
import { isCoachLocal } from './intel.store.js';
import { Heatmap } from './claude.store.js';
import { fatiguePercent } from './shared/coach-snapshot.js';
import { html, raw, haptic } from './shared/utils.js';
import { tri, getLang } from './locale.store.js';
import { getPrivacyMode } from './privacy.store.js';
import { canAskAiConsent } from './ai-consent.view.js';
import {
  LUMEN_MUSCLES,
  LUMEN_BY_ID,
  HEATMAP_TO_LUMEN,
  heatmapToLumenWeights,
  heatmapMuscleLabel,
  lumenMuscleLabel,
} from './shared/anatomy-adapter.js';

/** Сколько мышц показывать: карточка — сводка, полный список живёт в БИОМЕТРИИ. */
export const ON_DEVICE_MUSCLES_MAX = 4;
/** Порог «устала» — тот же, что у локального разбора (`LOCAL_THRESHOLDS.musclePct`). */
const TIRED_PCT = 60;

/** @returns {boolean} Core рисует режим «На устройстве» вместо плашки с замком. */
export function onDeviceMode() {
  return isCoachLocal() && flag('core-on-device');
}

/** @param {string} id @param {'ru'|'en'|'el'} [lang] */
export function localizedMuscleName(id, lang = /** @type {'ru'|'en'|'el'} */ (getLang())) {
  return heatmapMuscleLabel(id, lang);
}

/** @param {string} id */
function muscleName(id) {
  return localizedMuscleName(id);
}

/**
 * Подпись и точка в шапке Core. Режим «На устройстве» — статичная точка
 * (`airgap`, без мигания) и спокойный текст вместо «НЕТ КЛЮЧА».
 * @param {{ keyOk: string, keyAirgap: string, keyMissing: string }} L
 * @param {boolean} hasKey
 * @param {string} source
 * @returns {{ dot: string, cls: string, text: string }}
 */
export function keyBadge(L, hasKey, source) {
  if (hasKey) return { dot: 'active', cls: 'is-ok', text: L.keyOk };
  if (onDeviceMode()) return { dot: 'airgap', cls: 'is-device', text: tri('На устройстве', 'On device', 'Στη συσκευή') };
  return { dot: 'missing', cls: 'is-missing', text: source === 'airgap' ? L.keyAirgap : L.keyMissing };
}

/**
 * Строки мышц: топ по нагрузке, потолок, порог «устала». Чистая — гоняет unit-тест.
 * @param {Record<string, number>} musclePct id мышцы → 0..100 (`fatiguePercent`)
 * @returns {Array<{ name: string, pct: number, high: boolean }>}
 */
export function onDeviceRows(musclePct) {
  return Object.entries(musclePct || {})
    .filter(([, v]) => Number.isFinite(v) && v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, ON_DEVICE_MUSCLES_MAX)
    .map(([id, raw]) => {
      const pct = Math.max(0, Math.min(100, Math.round(raw)));
      return { name: muscleName(id), pct, high: pct >= TIRED_PCT };
    });
}

/**
 * Статичная часть карточки — ложится в шаблон экрана вместо плашки с замком.
 * Мышцы приходят асинхронно в слот `#intel-device-muscles` (renderOnDevice).
 * «Включить ИИ» — только там, где шторка согласия открывается (не airgap):
 * та же дверь, что была у плашки, флаг её не отнимает.
 * @param {{ canEnableAi?: boolean }} [opts]
 * @returns {string}
 */
export function onDeviceCardHtml({ canEnableAi = canAskAiConsent() } = {}) {
  const enable = canEnableAi
    ? html`<button type="button" class="intel-device-link" data-action="intel:enableAi">${tri('Включить ИИ', 'Turn on AI', 'Ενεργοποίηση AI')}</button>`
    : '';
  return html`
      <section class="intel-device" aria-labelledby="intel-device-title">
        <div class="intel-device-head">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="11" y1="18" x2="13" y2="18"/></svg>
          <h2 class="intel-device-title" id="intel-device-title">${tri('На устройстве · 0 ₽', 'On device · free', 'Στη συσκευή · δωρεάν')}</h2>
        </div>
        <p class="intel-device-text">${tri('Нагрузку, ACWR и ЦНС считаю на телефоне. Данные никуда не уходят.', 'I compute load, ACWR and CNS on your phone. Your data stays here.', 'Υπολογίζω φορτίο, ACWR και ΚΝΣ στο τηλέφωνο. Τα δεδομένα μένουν εδώ.')}</p>
        <div class="intel-device-label">${tri('Мышцы · 72 ч', 'Muscles · 72 h', 'Μύες · 72 ώρες')}</div>
        <div id="intel-device-muscles" aria-live="polite"></div>
        <div class="intel-device-actions">
          <button type="button" class="intel-device-btn" data-action="intel:biometrics">${tri('Биометрия без ИИ', 'Biometrics without AI', 'Βιομετρικά χωρίς AI')}</button>
          <button type="button" class="intel-device-btn is-quiet" data-action="intel:openSettings">${tri('Подключить ключ', 'Connect a key', 'Σύνδεση κλειδιού')}</button>
          ${raw(enable)}
        </div>
      </section>`;
}

/**
 * Данные — только локальная база: тот же Heatmap, что кормит БИОМЕТРИЮ и
 * снимок коуча. Отказ базы — пусто, не ошибка.
 * @returns {Promise<Record<string, number>>}
 */
export async function onDeviceMuscles() {
  try {
    return fatiguePercent(await Heatmap.compute());
  } catch {
    return {};
  }
}

/** Track live MuscleLumen instances mounted inside on-device slots for leak-free teardown. */
const _slotTeardown = new WeakMap();

/**
 * Слот мышц — DOM-узлами через textContent: имена не проходят через HTML вовсе.
 * При флаге 'muscle-lumen' монтирует ленивую 2.5D карту восстановления 72 ч поверх списка.
 * @param {HTMLElement|null} slot `#intel-device-muscles`
 */
export async function renderOnDevice(slot) {
  if (!slot) return;
  const prevDestroy = _slotTeardown.get(slot);
  if (typeof prevDestroy === 'function') {
    prevDestroy();
    _slotTeardown.delete(slot);
  }
  const rawScores = await Heatmap.compute().catch(() => ({}));
  const rows = onDeviceRows(fatiguePercent(rawScores));
  if (slot.isConnected === false) return;
  const el = (/** @type {string} */ tag, /** @type {string} */ cls, text = '') => {
    const n = document.createElement(tag);
    n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  if (!rows.length) {
    slot.replaceChildren(el('p', 'intel-device-empty', tri('Мышцы свежие: за 72 часа нагрузки не было.', 'Muscles are fresh: no load in the last 72 hours.', 'Οι μύες είναι ξεκούραστοι: κανένα φορτίο τις τελευταίες 72 ώρες.')));
    return;
  }
  const list = el('ul', 'intel-device-muscles');
  for (const r of rows) {
    const li = el('li', `intel-device-row${r.high ? ' is-high' : ''}`);
    const track = el('span', 'intel-device-track');
    const fill = el('span', 'intel-device-fill');
    fill.style.transform = `scaleX(${r.pct / 100})`;
    track.append(fill);
    li.append(el('span', 'intel-device-name', r.name), track, el('span', 'intel-device-pct', `${r.pct}%`));
    list.append(li);
  }
  if (!flag('muscle-lumen')) {
    slot.replaceChildren(list);
    return;
  }
  const mapHost = el('div', 'intel-lumen-host');
  slot.replaceChildren(mapHost, list);
  Promise.all([import('./shared/muscle-lumen.js'), import('./shared/anatomy-adapter.js')])
    .then(async ([{ mountMuscleLumen }, { heatmapToLumenWeights }]) => {
      if (slot.isConnected === false || mapHost.isConnected === false) return;
      const weights = heatmapToLumenWeights(rawScores);
      const inst = await mountMuscleLumen(mapHost, {
        weights,
        mode: 'recovery',
        compact: true,
        lang: /** @type {'ru'|'en'|'el'} */ (getLang()),
        onFallback: () => mapHost.remove(),
      });
      if (!inst.ok) return;
      if (slot.isConnected === false) { inst.destroy(); return; }
      _slotTeardown.set(slot, inst.destroy);
    })
    .catch(() => mapHost.remove());
}

/* ════════════════════════════════════════════════════════
   LUMEN-2 — Full-Canvas Biometrics Studio (AIR ×2, флаг 'muscle-lumen')
   Чистые функции ниже гоняются unit-тестами; DOM собирается через textContent.
   ════════════════════════════════════════════════════════ */

/**
 * Pure filter for 21-zone display weights in Biometrics Studio ('all' | 'high' | 'fresh').
 * Real fatigue percentages stay untouched for inspector readouts.
 * @param {Record<string, number>} rawWeights
 * @param {'all'|'high'|'fresh'} filter
 * @returns {Record<string, number>}
 */
export function filterLumenWeights(rawWeights, filter = 'all') {
  const src = rawWeights || {};
  if (filter === 'high') {
    /** @type {Record<string, number>} */
    const out = {};
    for (const [k, v] of Object.entries(src)) {
      if (Number(v) >= 0.6) out[k] = Number(v);
    }
    return out;
  }
  if (filter === 'fresh') {
    /** @type {Record<string, number>} */
    const out = {};
    for (const m of LUMEN_MUSCLES) {
      if ((Number(src[m.id]) || 0) <= 0.05) out[m.id] = 0.22;
    }
    return out;
  }
  return { ...src };
}

/**
 * Localized recovery status & semantic tone class for a fatigue percentage (0..100).
 * @param {number} pct
 * @param {'ru'|'en'|'el'} [lang]
 */
export function recoveryStatus(pct, lang = /** @type {'ru'|'en'|'el'} */ (getLang())) {
  const p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const pick = (/** @type {string} */ ru, /** @type {string} */ en, /** @type {string} */ el) =>
    lang === 'ru' ? ru : lang === 'el' ? el : en;
  if (p <= 0) return { label: pick('Свежая · готова к нагрузке', 'Fresh · ready to train', 'Φρέσκος · έτοιμος'), tone: 'is-fresh' };
  if (p < 30) return { label: pick('Разогрета · можно грузить', 'Warmed up · ready', 'Ζεσταμένος · έτοιμος'), tone: 'is-warm' };
  if (p < 60) return { label: pick('Умеренно · ~12–24 ч', 'Moderate · ~12–24 h', 'Μέτρια · ~12–24 ώρες'), tone: 'is-mid' };
  if (p < 80) return { label: pick('Устала · отдых ~24 ч', 'Fatigued · rest ~24 h', 'Κουρασμένος · ~24 ώρες'), tone: 'is-mid' };
  return { label: pick('Пик · отдых ~36 ч', 'Peak · rest ~36 h', 'Αιχμή · ~36 ώρες'), tone: 'is-high' };
}

/**
 * Safe readiness presentation handling `index === null` (`confidence === 'none'`).
 * @param {{ index?: number|null, cns?: number, confidence?: string }|null|undefined} data
 * @param {'ru'|'en'|'el'} [lang]
 */
export function readinessState(data, lang = /** @type {'ru'|'en'|'el'} */ (getLang())) {
  const pick = (/** @type {string} */ ru, /** @type {string} */ en, /** @type {string} */ el) =>
    lang === 'ru' ? ru : lang === 'el' ? el : en;
  const cns = Math.max(0, Math.min(100, Math.round(Number(data?.cns) || 0)));
  const cnsTone = cns >= 70 ? 'is-high' : cns >= 40 ? 'is-mid' : 'is-fresh';
  const rawIdx = data?.index;
  if (data?.confidence === 'none' || rawIdx === null || rawIdx === undefined || !Number.isFinite(Number(rawIdx))) {
    return {
      index: null,
      numText: '—',
      word: pick('Мало данных', 'Not enough data', 'Λίγα δεδομένα'),
      tone: 'is-none',
      cns,
      cnsTone,
    };
  }
  const index = Math.max(0, Math.min(100, Math.round(Number(rawIdx))));
  const tone = index >= 90 ? 'is-fresh' : index >= 50 ? 'is-mid' : 'is-high';
  const word =
    index >= 90
      ? pick('Отлично', 'Excellent', 'Άριστα')
      : index >= 70
        ? pick('Хорошо', 'Good', 'Καλά')
        : index >= 50
          ? pick('Умеренно', 'Moderate', 'Μέτρια')
          : pick('Внимание', 'Caution', 'Προσοχή');
  return { index, numText: String(index), word, tone, cns, cnsTone };
}

/** Track teardown callbacks for Biometrics overlay instances (zero WebGL/listener leaks). */
const _bioTeardown = new WeakMap();

/** @param {HTMLElement|null|undefined} overlay */
export function teardownBiometricOverlay(overlay) {
  if (!overlay) return;
  const fn = _bioTeardown.get(overlay);
  if (typeof fn === 'function') {
    fn();
    _bioTeardown.delete(overlay);
  }
}

/**
 * Mounts AIR ×2 Full-Canvas Biometrics Studio (Variant B) inside `#intel-radar-overlay`.
 * Falls back cleanly via `onFallback` if WebGL2 or anatomy assets are unavailable.
 * @param {HTMLElement} overlay
 * @param {{
 *   readinessData?: any,
 *   rawScores?: Record<string, number>,
 *   heatmap?: Record<string, number>,
 *   text?: { summary?: string },
 *   L?: Record<string, string>,
 *   onFallback?: () => void
 * }} opts
 */
export function mountBiometricLumenHud(overlay, { readinessData, rawScores, heatmap, text, L, onFallback } = {}) {
  if (!overlay) return;
  teardownBiometricOverlay(overlay);

  const lang = /** @type {'ru'|'en'|'el'} */ (getLang());
  const pick = (/** @type {string} */ ru, /** @type {string} */ en, /** @type {string} */ el) =>
    lang === 'ru' ? ru : lang === 'el' ? el : en;
  const el = (/** @type {string} */ tag, /** @type {string} */ cls, txt = '') => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt) n.textContent = txt;
    return n;
  };
  const svg = (/** @type {string} */ d, w = 18, h = 18) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', String(w));
    s.setAttribute('height', String(h));
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2.1');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    s.appendChild(p);
    return s;
  };

  const rState = readinessState(readinessData, lang);
  const groups = Object.entries(heatmap || {})
    .filter(([, v]) => Number.isFinite(Number(v)) && Number(v) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]));

  const ac = new AbortController();
  let lumenInst = /** @type {any} */ (null);
  let activeFilter = /** @type {'all'|'high'|'fresh'} */ ('all');
  let baseWeights = heatmapToLumenWeights(rawScores);
  let selectedZone = /** @type {{ id: string, label: string, pct: number }|null} */ (null);

  const shell = el('div', 'intel-bio-shell');
  shell.setAttribute('role', 'dialog');
  shell.setAttribute('aria-modal', 'true');
  shell.setAttribute('aria-label', pick('Биометрия', 'Biometrics', 'Βιομετρικά'));

  // ── Header: Title + 72h + Close ──
  const head = el('header', 'intel-bio-head');
  const titleWrap = el('div', 'intel-bio-title-row');
  titleWrap.append(
    el('h2', 'intel-bio-title', pick('Биометрия', 'Biometrics', 'Βιομετρικά')),
    el('span', 'intel-bio-window', pick('72 ч', '72 h', '72 ώρες'))
  );
  const closeBtn = el('button', 'intel-bio-close');
  closeBtn.type = 'button';
  closeBtn.dataset.action = 'intel:closeOverlay';
  closeBtn.dataset.overlay = overlay.id || 'intel-radar-overlay';
  closeBtn.setAttribute('aria-label', L?.close || pick('Закрыть', 'Close', 'Κλείσιμο'));
  closeBtn.appendChild(svg('M18 6L6 18M6 6l12 12'));
  head.append(titleWrap, closeBtn);

  // ── Nav row: Tabs (Map | Summary) + Zone Filters (All | ≥60% | Fresh) ──
  const nav = el('div', 'intel-bio-nav');
  const tabs = el('div', 'intel-bio-tabs');
  tabs.setAttribute('role', 'tablist');
  const tabMap = el('button', 'intel-bio-tab is-active', pick('Карта', 'Map', 'Χάρτης'));
  tabMap.type = 'button';
  tabMap.setAttribute('role', 'tab');
  tabMap.setAttribute('aria-selected', 'true');
  const tabSum = el('button', 'intel-bio-tab', pick('Сводка', 'Summary', 'Σύνοψη'));
  tabSum.type = 'button';
  tabSum.setAttribute('role', 'tab');
  tabSum.setAttribute('aria-selected', 'false');
  tabs.append(tabMap, tabSum);

  const filters = el('div', 'intel-bio-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', pick('Фильтр зон', 'Zone filter', 'Φίλτρο ζωνών'));
  /** @type {Array<[('all'|'high'|'fresh'), string]>} */
  const filterDefs = [
    ['all', pick('Все', 'All', 'Όλα')],
    ['high', '≥60%'],
    ['fresh', pick('Свежие', 'Fresh', 'Φρέσκα')],
  ];
  const filterBtns = filterDefs.map(([key, label]) => {
    const b = el('button', `intel-bio-flt${key === 'all' ? ' is-on' : ''}`, label);
    b.type = 'button';
    b.dataset.flt = key;
    b.setAttribute('aria-pressed', String(key === 'all'));
    filters.appendChild(b);
    return b;
  });
  nav.append(tabs, filters);

  // ── Panels container (visibility+opacity+transform -> zero WebGL buffer flash) ──
  const stageDeck = el('div', 'intel-bio-deck');

  // Panel 1: Full-Canvas Map
  const panelMap = el('div', 'intel-bio-panel intel-bio-panel--map is-active');
  const canvasWrap = el('div', 'intel-bio-canvas-wrap');

  const floatKpi = el('button', 'intel-bio-air-kpi');
  floatKpi.type = 'button';
  floatKpi.setAttribute('aria-label', pick('Открыть сводку', 'Open summary', 'Άνοιγμα σύνοψης'));
  const kpiRdy = el('span', 'intel-bio-air-stat');
  kpiRdy.append(
    el('span', `intel-bio-air-num ${rState.tone}`, rState.numText),
    el('span', 'intel-bio-micro', pick('Гот.', 'Rdy', 'Ετ.'))
  );
  const kpiCns = el('span', 'intel-bio-air-stat');
  kpiCns.append(
    el('span', `intel-bio-air-num ${rState.cnsTone}`, `${rState.cns}%`),
    el('span', 'intel-bio-micro', pick('ЦНС', 'CNS', 'ΚΝΣ'))
  );
  floatKpi.append(kpiRdy, kpiCns);

  const mapHost = el('div', 'intel-bio-lumen-host');
  canvasWrap.append(floatKpi, mapHost);

  // Bottom focus readout (updated in-place via textContent, never recreated)
  const focusBar = el('div', 'intel-bio-focus');
  const focusLeft = el('div', 'intel-bio-focus-left');
  const focusName = el('div', 'intel-bio-focus-name');
  const focusSub = el('div', 'intel-bio-focus-sub');
  focusLeft.append(focusName, focusSub);
  const focusPct = el('div', 'intel-bio-focus-pct');
  focusBar.append(focusLeft, focusPct);
  panelMap.append(canvasWrap, focusBar);

  const syncFocus = () => {
    let zone = selectedZone;
    if (!zone) {
      const top = Object.entries(baseWeights).sort((a, b) => b[1] - a[1])[0];
      if (top && LUMEN_BY_ID[top[0]]) {
        zone = { id: top[0], label: lumenMuscleLabel(top[0], lang), pct: Math.round(top[1] * 100) };
      }
    }
    if (!zone) {
      focusName.textContent = pick('Все зоны свежие', 'All zones fresh', 'Όλες οι ζώνες φρέσκες');
      focusSub.textContent = pick('21 из 21 готовы к работе', '21 of 21 ready to train', '21 από 21 έτοιμες');
      focusPct.textContent = '0%';
      focusPct.className = 'intel-bio-focus-pct is-fresh';
      return;
    }
    const st = recoveryStatus(zone.pct, lang);
    focusName.textContent = zone.label;
    focusSub.textContent = st.label;
    focusPct.textContent = `${zone.pct}%`;
    focusPct.className = `intel-bio-focus-pct ${st.tone}`;
  };

  // Panel 2: Pure Typographic Summary (0 box clutter)
  const panelSum = el('div', 'intel-bio-panel intel-bio-panel--sum');
  panelSum.setAttribute('aria-hidden', 'true');
  const sumScroll = el('div', 'intel-bio-sum-scroll');

  const heroRow = el('div', 'intel-bio-kpi-pair');
  const heroLeft = el('div', 'intel-bio-kpi-col');
  heroLeft.append(el('span', 'intel-bio-micro', pick('Готовность', 'Readiness', 'Ετοιμότητα')));
  const heroLine = el('div', 'intel-bio-kpi-line');
  heroLine.append(
    el('span', `intel-bio-hero-num ${rState.tone}`, rState.numText),
    el('span', 'intel-bio-kpi-word', rState.word)
  );
  heroLeft.appendChild(heroLine);

  const heroRight = el('div', 'intel-bio-kpi-col is-right');
  heroRight.append(
    el('span', 'intel-bio-micro', pick('ЦНС', 'CNS', 'ΚΝΣ')),
    el('span', `intel-bio-hero-num ${rState.cnsTone}`, `${rState.cns}%`)
  );
  heroRow.append(heroLeft, heroRight);
  sumScroll.appendChild(heroRow);

  // 4 readiness factors (2px scaleX hairline meters)
  const partsWrap = el('div', 'intel-bio-parts');
  /** @type {Array<[string, number|null|undefined]>} */
  const partDefs = [
    [pick('Восстановление', 'Recovery', 'Αποκατάσταση'), readinessData?.parts?.recovery],
    [pick('Нагрузка ACWR', 'ACWR load', 'Φορτίο ACWR'), readinessData?.parts?.acwr],
    [pick('Монотонность', 'Monotony', 'Μονοτονία'), readinessData?.parts?.monotony],
    [pick('Тренд', 'Trend', 'Τάση'), readinessData?.parts?.trend],
  ];
  for (const [label, rawVal] of partDefs) {
    const row = el('div', 'intel-bio-part-row');
    row.appendChild(el('span', 'intel-bio-part-lbl', label));
    if (rawVal === null || rawVal === undefined || !Number.isFinite(Number(rawVal))) {
      row.appendChild(el('span', 'intel-bio-part-none', pick('нет данных', 'no data', 'χωρίς δεδομένα')));
    } else {
      const v = Math.max(0, Math.min(100, Math.round(Number(rawVal))));
      const tone = v >= 90 ? 'is-fresh' : v >= 50 ? 'is-mid' : 'is-high';
      const track = el('span', 'intel-bio-track');
      const fill = el('span', `intel-bio-fill ${tone}`);
      fill.style.transform = `scaleX(${v / 100})`;
      track.appendChild(fill);
      row.append(track, el('span', `intel-bio-part-val ${tone}`, String(v)));
    }
    partsWrap.appendChild(row);
  }
  sumScroll.appendChild(partsWrap);

  // Muscle fatigue open list (tapping jumps back to Map focused on that zone)
  const secHead = el('div', 'intel-bio-sec-head');
  secHead.append(
    el('span', 'intel-bio-micro', pick('Мышцы за 72 ч', 'Muscles · 72 h', 'Μύες · 72 ώρες')),
    el('span', 'intel-bio-micro', groups.length ? String(groups.length) : '0%')
  );
  sumScroll.appendChild(secHead);

  const switchTab = (/** @type {'map'|'sum'} */ next) => {
    const isMap = next === 'map';
    tabMap.classList.toggle('is-active', isMap);
    tabSum.classList.toggle('is-active', !isMap);
    tabMap.setAttribute('aria-selected', String(isMap));
    tabSum.setAttribute('aria-selected', String(!isMap));
    panelMap.classList.toggle('is-active', isMap);
    panelSum.classList.toggle('is-active', !isMap);
    panelMap.setAttribute('aria-hidden', String(!isMap));
    panelSum.setAttribute('aria-hidden', String(isMap));
    filters.classList.toggle('is-muted', !isMap);
    haptic(4);
    if (isMap) lumenInst?.wake?.();
  };

  if (!groups.length) {
    const freshNote = el('div', 'intel-bio-fresh-note');
    freshNote.append(
      svg('M20 6L9 17l-5-5', 16, 16),
      el('span', '', pick('Все 21 зоны свежие · 0%', 'All 21 zones fresh · 0%', 'Όλες οι 21 ζώνες φρέσκες · 0%'))
    );
    sumScroll.appendChild(freshNote);
  } else {
    const list = el('div', 'intel-bio-list');
    for (const [grp, rawPct] of groups) {
      const pct = Math.max(0, Math.min(100, Math.round(Number(rawPct))));
      const st = recoveryStatus(pct, lang);
      const row = el('button', 'intel-bio-row');
      row.type = 'button';
      const track = el('span', 'intel-bio-track');
      const fill = el('span', `intel-bio-fill ${st.tone}`);
      fill.style.transform = `scaleX(${pct / 100})`;
      track.appendChild(fill);
      row.append(
        el('span', 'intel-bio-row-name', localizedMuscleName(grp, lang)),
        track,
        el('span', `intel-bio-row-pct ${st.tone}`, `${pct}%`)
      );
      row.addEventListener('click', () => {
        const targetId = (HEATMAP_TO_LUMEN[grp] || [])[0] || (LUMEN_BY_ID[grp] ? grp : null);
        if (targetId) {
          selectedZone = { id: targetId, label: localizedMuscleName(grp, lang), pct };
          syncFocus();
          lumenInst?.setSelected?.(targetId);
          switchTab('map');
        }
      }, { signal: ac.signal });
      list.appendChild(row);
    }
    sumScroll.appendChild(list);
  }

  const summaryText = String(text?.summary || '').trim();
  if (summaryText) {
    sumScroll.appendChild(el('p', 'intel-bio-verdict', summaryText));
  }
  panelSum.appendChild(sumScroll);

  stageDeck.append(panelMap, panelSum);
  shell.append(head, nav, stageDeck);
  overlay.classList.add('is-lumen-air');
  overlay.replaceChildren(shell);
  syncFocus();

  // Wire controls
  tabMap.addEventListener('click', () => switchTab('map'), { signal: ac.signal });
  tabSum.addEventListener('click', () => switchTab('sum'), { signal: ac.signal });
  floatKpi.addEventListener('click', () => switchTab('sum'), { signal: ac.signal });

  for (const btn of filterBtns) {
    btn.addEventListener('click', () => {
      activeFilter = /** @type {'all'|'high'|'fresh'} */ (btn.dataset.flt || 'all');
      for (const b of filterBtns) {
        const on = b === btn;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
      }
      haptic(4);
      lumenInst?.setWeights?.(baseWeights, filterLumenWeights(baseWeights, activeFilter));
    }, { signal: ac.signal });
  }

  const cleanup = () => {
    ac.abort();
    lumenInst?.destroy?.();
    lumenInst = null;
  };
  _bioTeardown.set(overlay, cleanup);

  const fallback = () => {
    cleanup();
    _bioTeardown.delete(overlay);
    overlay.classList.remove('is-lumen-air');
    if (typeof onFallback === 'function') onFallback();
  };

  import('./shared/muscle-lumen.js')
    .then(async ({ mountMuscleLumen }) => {
      if (overlay.isConnected === false || mapHost.isConnected === false) { cleanup(); return; }
      const inst = await mountMuscleLumen(mapHost, {
        weights: filterLumenWeights(baseWeights, activeFilter),
        mode: 'recovery',
        tone: 'neutral',
        bgToken: '--c-bg',
        silhouette: false,
        frameless: true,
        lang,
        onSelect: (info) => {
          selectedZone = info;
          syncFocus();
        },
        onFallback: fallback,
      });
      if (!inst.ok) return;
      if (overlay.isConnected === false) { inst.destroy(); return; }
      lumenInst = inst;
      if (activeFilter !== 'all') inst.setWeights?.(baseWeights, filterLumenWeights(baseWeights, activeFilter));
    })
    .catch(fallback);
}

/**
 * PRIV-2: фото для коуча. В «Анониме» не берём; перерисовка через canvas стирает
 * скрытые данные файла (место, время, камеру). Не вышло — не шлём и говорим об этом.
 * @param {Blob} file
 * @param {HTMLElement|null} wrap куда написать отказ
 * @returns {Promise<string|null>} JPEG data URL, длинная сторона не больше 1600
 */
export async function readVisionPhoto(file, wrap) {
  const refuse = (/** @type {string} */ text) => {
    const note = document.createElement('p');
    note.className = 'intel-vision-preview';
    note.setAttribute('role', 'status');
    note.textContent = text;
    wrap?.replaceChildren(note);
    return null;
  };
  if (getPrivacyMode() === 'anon') {
    return refuse(tri(
      'В режиме «Аноним» фото не отправляется.',
      'Photos are not sent in Anonymous mode.',
      'Στην ανώνυμη λειτουργία οι φωτογραφίες δεν στέλνονται.',
    ));
  }
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return refuse(tri(
      'Не удалось обработать фото, оно не будет отправлено.',
      'Could not process the photo, it will not be sent.',
      'Η φωτογραφία δεν μπορεί να υποστεί επεξεργασία και δεν θα σταλεί.',
    ));
  }
}
