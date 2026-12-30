// @ts-check
/* ════════════════════════════════════════════════════════
   profile.js — Athlete Pro  |  Profile: settings, metrics, data management
   ════════════════════════════════════════════════════════ */

import {
  getAllSettings,
  getStoredLang,
  adjustRestDuration,
  setWeightUnit,
  toggleHapticPref,
  toggleAutoProgressPref,
  toggleKeepAwakePref,
  getNotifyRest,
  setNotifyRest,
  togglePandaHidden,
  revealMascot,
  exportBackupJson,
  saveLastExportAt,
  importBackupJson,
  deleteAllUserData,
  getAllWorkouts,
  deduplicateWorkouts,
  getGymPlace,
  saveGymPlace,
  loadTxtExportSources,
  computeAge,
  getEquipmentOff,
  toggleEquipmentKind,
} from './profile.store.js';
import { t, getLang, tri } from './locale.store.js';
import { labT } from './locale.lab.js';
import { renderProfile } from './profile.view.js';
import { renderSettings, renderLab, backupSubLabel, backupMetaLabel } from './profile.view/settings.js';
import { VERSION } from './version.js';
import { Toast } from './shell.js';
import { on, onChange } from './events.js';
import { haptic, esc } from './shared/utils.js';
import { forceUpdate } from './shared/sw-update.js';
import { createTapGesture } from './shared/tap-gesture.js';
import { equipLabelKey } from './shared/gym-equipment.js';
import { clearSeen } from './shared/digit-roll.js';
import { setWakeLockEnabled } from './features/wake-lock.js';

on('profile:clearData', () => window.Profile.clearAllData());
onChange('profile:importFile', (el, e) => window.Profile._onImportFile(e));
on('pc:openTrophies', () => {
  haptic(6);
  window.Nav?.go('s-passport-trophies');
});

/* UX-2j: жест Лаборатории — 5 тапов по строке версии, пауза между тапами ≤3 с. */
const LAB_TAPS = 5;
const LAB_TAP_WINDOW_MS = 3000;

export const Profile = (() => {
  /* ══════════════════════════════════════════════
     MAIN LOAD
     ══════════════════════════════════════════════ */
  /**
   * Load and render the profile screen.
   * @returns {Promise<void>}
   */
  /* PP-6: full load() rebuilds the whole screen, including #profile-passport —
     which then refills itself from IndexedDB asynchronously. Every settings
     toggle used to go through here, so the passport was destroyed and rebuilt
     ~20 times a session, and the layout collapsed and re-grew under the user's
     finger each time. load() is now reserved for entering the screen and for
     import (which can rewrite everything); toggles go to the scoped refreshers
     below. */
  async function load() {
    const screen = document.getElementById('s-profile');
    if (!screen) return;

    try {
      const [syncStatus, settings, cloudConfigured, equipmentOff] = await Promise.all([
        _syncStatus(), getAllSettings(), _cloudConfigured(), getEquipmentOff(),
      ]);
      const lang = getLang() || 'en';
      const { flag: _flag } = await import('./flags.js');

      screen.innerHTML = `
      <div class="screen-header">
        <div>
          <div class="screen-title" id="profile-title">${esc(t('profile.title'))}</div>
          <div class="screen-sub" id="profile-sub">${esc(t('profile.sub'))}</div>
        </div>
      </div>

      <!-- ── Passport UI ── -->
      <div id="profile-passport"></div>

      <!-- Кнопка бэкапа переехала в секцию DATA настроек (PROF-1): она
           дублировала тамошний «Экспорт JSON» — одно действие в двух местах
           экрана. Одно-тапность сохранена, подпись с датой последнего
           бэкапа тоже. -->

      <!-- ── APP SETTINGS (MODULAR) ── -->
      <!-- PP-6: wrapper exists so _refreshSettings() can swap the settings
           markup alone. Plain div, no styling of its own: .screen is padding
           only (no flex/gap), so it doesn't disturb the vertical rhythm. -->
      <div id="profile-settings-block" class="${_flag('settings-calm') ? 'settings-calm' : ''}">${renderSettings(settings, lang, syncStatus, cloudConfigured)}</div>

      <!-- ── DANGER ZONE ── -->
      <div class="section-label-alt" id="profile-danger-label" style="color:var(--c-red); opacity:0.8">${esc(t('profile.danger_zone'))}</div>
      <button class="danger-btn" id="clear-data-btn" data-action="profile:clearData">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18">
          <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        </svg>
        <span id="clear-data-label">${esc(t('profile.clear_all'))}</span>
      </button>

      <!-- ── Version (Subtle Elite) ── -->
      <!-- padding-bottom: 120px — не ритм, а клиренс таб-бара, тот же, что у .screen. -->
      <div id="app-build-stamp" style="margin-top: var(--sp-6); text-align: center; opacity: 0.25; font-size: var(--fs-1); font-weight: var(--fw-black); letter-spacing: 0.15em; color: var(--c-text-2); text-transform: uppercase;">
        Athlete Pro v${VERSION} · Elite Edition
      </div>
      <!-- LAB-3: Лаборатория под строкой версии, свёрнута. Клиренс таб-бара
           (120px) переехал сюда со строки версии — блок теперь последний.
           UX-2j: скрыта целиком, пока жест (5 тапов по версии) её не открыл. -->
      <div id="profile-lab-block" style="padding-bottom: 120px;" hidden>${renderLab(equipmentOff)}</div>
      <input type="file" id="import-file-input" accept=".json" style="display:none" data-change="profile:importFile">
    `;

      _refreshPassport(lang);
      _appendBuildStamp();
      _wireVersionTap();
    } catch (err) {
      console.error('Profile load error', err);
      screen.innerHTML = `<div style="padding:var(--sp-3);">${esc(t('profile.load_error'))}</div>`;
    }
  }

  /* ══════════════════════════════════════════════
     PP-6 — SCOPED REFRESHERS
     Same idea as privacy.view.js:_setMode — touch the node that actually
     changed, leave the rest of the screen (and the scroll position) alone.
     Handlers are delegated on `document` (events.js), so swapping innerHTML
     never loses a listener and nothing needs re-binding.
     ══════════════════════════════════════════════ */

  async function _syncStatus() {
    try {
      const { SyncManager } = await import('./sync.js');
      return SyncManager.getStatus();
    } catch (e) {
      console.warn('Offline mode: sync.js failed to load', e.message);
      return 'offline';
    }
  }

  /* CLOUD-1: Supabase в конфиге? Нет — карточка «Облако» не рисуется. Флаг
     берётся из модуля, а не из window.__cloudConfigured: глобал ставится побочным
     эффектом той же загрузки и мог не успеть к первому рендеру. supabase.js и так
     тянет sync.js — динамический импорт граф бута не меняет. */
  async function _cloudConfigured() {
    try {
      const { isCloudConfigured } = await import('./supabase.js');
      return isCloudConfigured;
    } catch {
      return false;
    }
  }

  /** Re-render the settings block only. Every toggle lands here. */
  async function _refreshSettings() {
    const block = document.getElementById('profile-settings-block');
    if (!block) return;
    const [syncStatus, settings, lang, cloudConfigured] = await Promise.all([
      _syncStatus(),
      getAllSettings(),
      getStoredLang(),
      _cloudConfigured(),
    ]);
    const { flag } = await import('./flags.js');
    block.classList.toggle('settings-calm', flag('settings-calm'));
    block.innerHTML = renderSettings(settings, lang, syncStatus, cloudConfigured);
  }

  /* LAB-3: Лаборатория вне #profile-settings-block и не перерисовывается —
     раскрытый <details> захлопнулся бы под пальцем, а тумблер терял бы свой
     transition. Правим узлы на месте, тексты — через textContent. */
  async function _syncLabRow(name) {
    const { flag, isOverridden } = await import('./flags.js');
    document.getElementById(`sw-lab-${name}`)?.classList.toggle('on', flag(name));
    if (name === 'settings-calm') {
      document.getElementById('profile-settings-block')?.classList.toggle(name, flag(name));
    }
    // UX-2j: «Снаряды» живут в Лаборатории и появляются вместе с флагом.
    if (name === 'gym-equipment') {
      const equip = document.getElementById('lab-equipment');
      if (equip) equip.hidden = !flag(name);
    }
    const badge = document.querySelector(`[data-lab-changed="${CSS.escape(name)}"]`);
    if (badge) badge.hidden = !isOverridden(name);
  }

  async function _syncLabVariant(name) {
    const { variant, isVariantOverridden } = await import('./flags.js');
    const cur = variant(name);
    document.querySelectorAll(`[data-variant="${CSS.escape(name)}"]`).forEach((btn) => {
      const active = /** @type {HTMLElement} */ (btn).dataset.value === cur;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const badge = document.querySelector(`[data-lab-var-changed="${CSS.escape(name)}"]`);
    if (badge) badge.hidden = !isVariantOverridden(name);
  }

  function _relabelLab() {
    const set = (el, text) => {
      if (el) el.textContent = text;
    };
    set(document.getElementById('profile-lab-label'), t('settings.lab'));
    set(document.getElementById('profile-lab-hint'), t('settings.lab_hint'));
    document.querySelectorAll('[data-lab-var-title]').forEach((el) => {
      const name = /** @type {HTMLElement} */ (el).dataset.labVarTitle || '';
      set(el, labT(`lab.${name.replace(/-/g, '_')}`));
    });
    document.querySelectorAll('[data-lab-var-sub]').forEach((el) => {
      const name = /** @type {HTMLElement} */ (el).dataset.labVarSub || '';
      set(el, labT(`lab.${name.replace(/-/g, '_')}_sub`));
    });
    document.querySelectorAll('[data-lab-var-changed]').forEach((el) => set(el, t('lab.changed')));
    document
      .querySelectorAll('[data-lab-var-label]')
      .forEach((el) => set(el, labT(/** @type {HTMLElement} */ (el).dataset.labVarLabel || '')));
    document.querySelectorAll('[data-lab-title]').forEach((el) => set(el, labT(`lab.${el.dataset.labTitle}`)));
    document.querySelectorAll('[data-lab-sub]').forEach((el) => set(el, labT(`lab.${el.dataset.labSub}_sub`)));
    document.querySelectorAll('[data-lab-changed]').forEach((el) => set(el, t('lab.changed')));
    set(document.getElementById('lab-equip-title'), t('equip.title'));
    set(document.getElementById('lab-equip-sub'), t('equip.sub'));
    document.querySelectorAll('[data-equip-kind-label]').forEach((el) => set(el, t(equipLabelKey(el.dataset.equipKindLabel))));
    set(document.getElementById('lab-reset-title'), labT('lab.reset_title'));
    set(document.getElementById('lab-reset-sub'), labT('lab.reset_sub'));
    set(document.getElementById('lab-flags-reset'), labT('lab.reset_btn'));
    set(document.getElementById('lab-sw-sub'), tri('Сбросить кеш и поставить SW заново. Тренировки не трогает.', 'Clear the cache and reinstall the SW. Workouts are kept.', 'Καθαρισμός cache και επανεγκατάσταση SW. Οι προπονήσεις μένουν.'));
    set(document.getElementById('lab-sw-reinstall'), tri('Переустановить SW', 'Reinstall SW', 'Επανεγκατάσταση SW'));
  }

  /** Re-render the passport only — for actions that change workouts, not settings. */
  function _refreshPassport(lang) {
    const el = document.getElementById('profile-passport');
    if (!el) return Promise.resolve();
    const done = lang
      ? renderProfile(el, lang)
      : getStoredLang().then((l) => renderProfile(el, l));
    return done.catch(console.error);
  }

  /* Language touches text everywhere, so this is the widest refresher — but it
     still updates blocks in place instead of replacing the screen, which is
     what kept the passport alive. */
  async function _refreshLangDependent() {
    const lang = await getStoredLang();

    const title = document.getElementById('profile-title');
    if (title) title.textContent = t('profile.title');
    const sub = document.getElementById('profile-sub');
    if (sub) sub.textContent = t('profile.sub');

    /* Кнопка бэкапа больше не правится здесь поимённо: она внутри
       #profile-settings-block, который _refreshSettings() ниже перерисовывает
       целиком — уже на новом языке. */

    const dangerLabel = document.getElementById('profile-danger-label');
    if (dangerLabel) dangerLabel.textContent = t('profile.danger_zone');

    const clearLabel = document.getElementById('clear-data-label');
    if (clearLabel) clearLabel.textContent = t('profile.clear_all');

    await _refreshSettings();
    _relabelLab();
    await _refreshPassport(lang);
  }

  /* Field-check identity: the dev/LAN server exposes /__build (branch+hash of
     the tree it serves). VERSION alone can't distinguish builds — the 0kg-fix
     retest silently ran an old worktree with the same version string.
     LOAD-8: prod has no such endpoint, so every profile visit there logged a
     404 and left a dead request in the network panel. The endpoint only ever
     exists on localhost or a LAN IP (scripts/telemetry-server.mjs --lan) —
     gate on that instead of eating the failure, so prod stays silent and the
     stamp still works on stands. textContent only — no markup injection
     surface. */
  function _isLocalHost() {
    const h = location.hostname;
    return (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      /^192\.168\.\d{1,3}\.\d{1,3}$/.test(h) ||
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) ||
      /^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(h)
    );
  }

  async function _appendBuildStamp() {
    if (!_isLocalHost()) return;
    try {
      const res = await fetch('/__build', { cache: 'no-store' });
      if (!res.ok) return;
      const b = await res.json();
      if (!b || !b.hash) return;
      const el = document.getElementById('app-build-stamp');
      if (!el) return;
      el.textContent = el.textContent.trim() + ` · ${b.branch}@${b.hash}${b.dirty ? '+' : ''}`;
    } catch {
      /* offline — no stamp */
    }
  }

  /* UX-2j: 5 тапов по строке версии за ~3 с открывают Лабораторию — по
     умолчанию #profile-lab-block скрыт целиком. Раньше те же 5 тапов делали
     переустановку SW; она теперь кнопка внутри Лаборатории (reinstallSw).
     Открытое состояние живёт до следующего load() экрана. */
  function _wireVersionTap() {
    const el = document.getElementById('app-build-stamp');
    if (!el || el._tapWired) return;
    el._tapWired = true;
    const hit = createTapGesture(LAB_TAPS, LAB_TAP_WINDOW_MS);
    el.addEventListener('click', () => {
      haptic(8);
      if (hit()) _openLab();
    });
  }

  function _openLab() {
    const block = document.getElementById('profile-lab-block');
    if (!block) return;
    block.hidden = false;
    const details = document.getElementById('profile-lab');
    if (details) details.open = true;
    block.scrollIntoView({ behavior: 'smooth', block: 'start' });
    Toast.show(tri('Лаборатория открыта', 'Labs unlocked', 'Το Labs άνοιξε'), 'info');
  }

  /** Ручной выход из залипшего SW: unregister + сброс Cache Storage, IndexedDB
   *  (тренировки) не трогается. Кнопка в Лаборатории. */
  function reinstallSw() {
    Toast.show(tri('Обновление…', 'Updating…', 'Ενημέρωση…'), 'info');
    return forceUpdate();
  }

  async function adjustRest(delta) {
    await adjustRestDuration(delta);
    _refreshSettings();
  }

  async function setUnit(unit) {
    await setWeightUnit(unit);
    _refreshSettings();
  }

  async function toggleHaptic() {
    await toggleHapticPref();
    _refreshSettings();
  }

  async function toggleAutoProgress() {
    await toggleAutoProgressPref();
    _refreshSettings();
  }

  /** FIELD-6 — тумблер снаряда; вид приходит из data-атрибута, стор пропускает только известные. */
  async function toggleEquip(kind) {
    const off = await toggleEquipmentKind(kind);
    // UX-2j: чек-лист в Лаборатории не перерисовывается — правим тумблер на месте.
    document.getElementById(`sw-equip-${kind.replace(/ /g, '-')}`)?.classList.toggle('on', !off.includes(kind));
  }

  async function togglePanda() {
    const next = await togglePandaHidden();

    const { Claude } = await import('./claude.view.js');
    if (next) {
      const fabContainer = document.getElementById('claude-fab-container');
      if (fabContainer) {
        const { destroyFabMascot } = await import('./shared/mascot-host.js');
        destroyFabMascot(fabContainer);
        fabContainer.remove();
      }
    } else {
      Claude.renderFAB();
    }
    _refreshSettings();
  }

  /** Безопасно снимает текущий FAB (включая teardown контроллера маскота) и собирает заново. */
  async function _rebuildFab() {
    const existing = document.getElementById('claude-fab-container');
    if (existing) {
      const { destroyFabMascot } = await import('./shared/mascot-host.js');
      destroyFabMascot(existing);
      existing.remove();
    }
    const { Claude } = await import('./claude.view.js');
    await Claude.renderFAB();
  }

  /** Тумблер живой панды (флаг 'fab-video' на устройстве) — полевой чек без консоли. */
  async function toggleFabVideo() {
    const { flag, setLabFlag } = await import('./flags.js');
    const next = !flag('fab-video');
    setLabFlag('fab-video', next);
    if (next) {
      // маскот/FAB должны быть видимы, иначе включение «в пустоту»
      await revealMascot();
    }
    // применить вживую: пересобрать FAB под новый флаг
    await _rebuildFab();
    Toast.show(next ? t('profile.mascot_live_on') : t('profile.mascot_live_off'), 'success');
    _refreshSettings();
  }

  /**
   * PANDA-1 — тумблер реакций маскота (флаг 'panda-moods' на устройстве).
   * Мимики рендерятся в видео-FAB, поэтому включение тянет за собой 'fab-video':
   * иначе тумблер включал бы невидимое.
   */
  async function togglePandaMoods() {
    const { flag, setLabFlag } = await import('./flags.js');
    const next = !flag('panda-moods');
    setLabFlag('panda-moods', next);
    if (next) {
      setLabFlag('fab-video', true);
      await revealMascot();
    }
    await _rebuildFab();
    Toast.show(next ? t('profile.panda_mood_on') : t('profile.panda_mood_off'), 'success');
    _refreshSettings();
  }

  /**
   * LAB-1 — тумблер Лаборатории. Имя приходит из data-атрибута, поэтому
   * пропускаем только белый список: чужое имя флага сюда не доедет.
   * @param {string} name
   */
  async function toggleLabFlag(name) {
    const { flag, setLabFlag, LAB_FLAGS } = await import('./flags.js');
    if (!LAB_FLAGS.includes(name)) return;
    const next = !flag(name);
    setLabFlag(name, next);
    // SW не видит localStorage: флаг тёплого старта постим сразу, а не ждём
    // следующего запуска — тот же путь, что в js/app.js.
    if (name === 'sw-cache-first' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((r) => r.active?.postMessage({ type: 'sw-cache-first', on: next }))
        .catch(() => {});
    }
    if (name === 'panda-rig-fab' || name === 'panda-rive') {
      haptic(10);
      await _rebuildFab();
    } else if (name === 'obsidian-steel-ui') {
      haptic(10);
      if (next) document.documentElement.setAttribute('data-ui', 'obsidian-steel');
      else document.documentElement.removeAttribute('data-ui');
    } else if (name === 'passport-c-plus') {
      haptic(10);
      await _refreshPassport();
    } else {
      Toast.show(t('lab.restart'), 'success');
    }
    // Настройки тоже: часть карточек там рисуется за лаб-флагом (gym-equipment).
    _refreshSettings();
    _syncLabRow(name);
  }

  /**
   * Многовариантный переключатель Лаборатории (например, `panda-renderer`).
   * Значение фильтруется по белому списку `VARIANT_DEFAULTS`.
   * @param {string} name
   * @param {string} val
   */
  async function setLabVariant(name, val) {
    const { setLabVariant: saveVariant, VARIANT_DEFAULTS } = await import('./flags.js');
    if (!name || !VARIANT_DEFAULTS[name]) return;
    if (!saveVariant(name, val)) return;
    haptic(10);
    if (name === 'panda-renderer') {
      await _rebuildFab();
    }
    await _syncLabVariant(name);
  }

  /**
   * Safe Mode из Лаборатории: снимает все локальные флаги и варианты обратно к
   * дефолтам релиза, синхронизирует sw-cache-first с SW, обновляет UI и FAB.
   */
  async function resetLabFlags() {
    const { flag, resetAllFlags, LAB_FLAGS, VARIANT_DEFAULTS } = await import('./flags.js');
    resetAllFlags();
    if (flag('obsidian-steel-ui')) document.documentElement.setAttribute('data-ui', 'obsidian-steel');
    else document.documentElement.removeAttribute('data-ui');
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((r) => r.active?.postMessage({ type: 'sw-cache-first', on: flag('sw-cache-first') }))
        .catch(() => {});
    }
    haptic(15);
    for (const name of LAB_FLAGS) await _syncLabRow(name);
    for (const name of Object.keys(VARIANT_DEFAULTS)) await _syncLabVariant(name);
    await _rebuildFab();
    await _refreshPassport();
    Toast.show(labT('lab.reset_done'), 'success');
    _refreshSettings();
  }

  async function exportData() {
    const { flag } = await import('./flags.js');
    if (!flag('backup-lock')) return exportPlainData();
    const { openLockSheet } = await import('./shared/backup-lock.js');
    openLockSheet({ getJson: exportBackupJson, save: _saveBackup });
  }

  async function exportPlainData() {
    await _saveBackup(await exportBackupJson());
  }

  async function _saveBackup(json) {
    const { downloadText, exportFilename } = await import('./shared/download.js');
    downloadText(json, exportFilename('backup', 'json'), 'application/json');
    const now = Date.now();
    await saveLastExportAt(now);
    Toast.show(t('backup.done'), 'success');
    // Refresh the date in place — no full re-render (export can be triggered
    // from the reminder toast while another screen is active). Дата живёт в
    // двух узлах сразу: видимая мета в шапке карточки и длинная подпись в
    // title кнопки (hover на десктопе) — патчим оба, иначе тултип соврёт.
    const meta = document.getElementById('backup-meta');
    if (meta) {
      meta.textContent = backupMetaLabel(now);
      meta.style.color = 'var(--c-text-3)';
    }
    const cta = document.querySelector('[data-action="settings:exportData"]');
    if (cta) cta.setAttribute('title', backupSubLabel(now));
  }

  function importData() {
    document.getElementById('import-file-input')?.click();
  }

  async function _onImportFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Без сброса повторный выбор того же файла (после отмены пароля) молчит.
    e.target.value = '';
    const fail = () => Toast.show(t('profile.import_fail'), 'error');
    const apply = async (json) => {
      try {
        await importBackupJson(json);
        // BOOT-1: импорт документ не перезагружает — без сброса барабан Home
        // докрутил бы разницу «до импорта → после» как будто это новая тренировка.
        clearSeen();
        Toast.show(t('profile.import_ok'), 'success');
        // Import can rewrite everything — settings, workouts, language. This is
        // the one case where a full rebuild is the honest answer; it's rare and
        // heavy by nature, so the re-render cost doesn't matter.
        load();
      } catch {
        fail();
      }
    };
    try {
      const text = await file.text();
      const { isLockedBackup, openUnlockSheet } = await import('./shared/backup-lock.js');
      if (isLockedBackup(text)) await openUnlockSheet(text, apply);
      else await apply(text);
    } catch {
      fail();
    }
  }

  let _deleteTapTimer = null;
  async function clearAllData() {
    const btn = document.getElementById('clear-data-btn');
    if (!btn) return;
    if (_deleteTapTimer) {
      clearTimeout(_deleteTapTimer);
      _deleteTapTimer = null;
      btn.classList.add('slide-out');
      setTimeout(async () => {
        await deleteAllUserData();
        window.location.reload();
      }, 400);
    } else {
      haptic(40);
      btn.classList.add('armed');
      _deleteTapTimer = setTimeout(() => {
        _deleteTapTimer = null;
        btn.classList.remove('armed');
      }, 3000);
    }
  }

  async function toggleKeepAwake() {
    const next = await toggleKeepAwakePref(); // BG-1: default ON (opt-out)
    setWakeLockEnabled(next !== 'off'); // UX-2a: действует сразу и на идущую тренировку
    _refreshSettings();
  }

  /**
   * Сигнал об окончании отдыха. Разрешение у браузера просим ЗДЕСЬ и только
   * здесь — по осознанному тапу, а не посреди первого отдыха, как делал
   * rest-timer.js до 1.26. Правило простое: системный диалог показывается
   * ровно тогда, когда пользователь сам попросил включить.
   *
   * Отказ не прячем: тумблер откатывается назад, и тост объясняет, что
   * чинить надо в настройках сайта — само приложение уже ничего не может.
   */
  async function toggleNotify() {
    const supported = typeof Notification !== 'undefined';
    const isOn =
      (await getNotifyRest()) === 'on' && supported && Notification.permission === 'granted';

    if (isOn) {
      await setNotifyRest('off');
      Toast.show(t('settings.notify_off'), 'info');
      return _refreshSettings();
    }

    if (!supported) {
      Toast.show(t('settings.notify_denied'), 'error');
      return;
    }

    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission().catch(() => 'denied');
    if (perm !== 'granted') {
      // Настройку не включаем: иначе тумблер горел бы при глухом разрешении.
      await setNotifyRest('off');
      Toast.show(t('settings.notify_denied'), 'error');
      return _refreshSettings();
    }

    await setNotifyRest('on');
    haptic(10);
    Toast.show(t('settings.notify_on'), 'success');
    return _refreshSettings();
  }

  async function setLang(lang) {
    const { setLang: setLocaleLang } = await import('./locale.store.js');
    await setLocaleLang(lang);
    _refreshLangDependent();
  }

  async function exportCsv() {
    const { workoutsToCsv, downloadCsv } = await import('./shared/csv-export.js');
    const { exportFilename } = await import('./shared/download.js');
    const workouts = await getAllWorkouts();
    downloadCsv(workoutsToCsv(workouts), exportFilename('workouts', 'csv'));
  }

  /* TXT — выгрузка «для человека»: журнал текстом, читаемый без приложения.
     Дату последнего бэкапа НЕ обновляет: вернуть данные назад импортом умеет
     только JSON, и напоминалка про бэкап обязана считать именно его.

     Шапку собираем здесь, а не в txt-export.js: та функция чистая и про базу
     ничего не знает — ей передают готовый паспорт. Зал и страну спрашиваем
     один раз (дальше подставляются молча из настроек), потому что журнал
     обычно уезжает тренеру, и «где это было» — часть ответа. */
  async function exportTxt() {
    const { gym: gymSaved, country: countrySaved } = await getGymPlace();

    // Спрашиваем, пока место не заполнено. Заполнено — не мешаем: менять
    // можно, стерев значение (следующий экспорт снова спросит).
    let place = { gym: gymSaved || '', country: countrySaved || '' };
    if (!gymSaved && !countrySaved) {
      const { promptFieldsDialog } = await import('./shared/confirm.js');
      const res = await promptFieldsDialog({
        title: t('data.place_title'),
        message: t('data.place_msg'),
        fields: [
          { key: 'gym', label: t('data.place_gym'), placeholder: t('data.place_gym') },
          { key: 'country', label: t('data.place_country'), placeholder: t('data.place_country') },
        ],
        confirmLabel: t('data.place_save'),
        cancelLabel: tri('Отмена', 'Cancel', 'Ακύρωση'),
      });
      if (!res) return; // отмена — файл не создаём
      place = res;
      await saveGymPlace(place);
    }

    const { workoutsToTxt } = await import('./shared/txt-export.js');
    const { downloadText, exportFilename } = await import('./shared/download.js');

    const { workouts, orms, customName, profile, metrics } = await loadTxtExportSources();

    const txt = workoutsToTxt(workouts, {
      lang: getLang(),
      athlete: {
        name: customName || profile?.name || '',
        age: computeAge(profile?.dob),
        weight: metrics?.weight || null,
        gym: place.gym,
        country: place.country,
      },
      records: orms.map((r) => ({ name: r.id, value: Number(r.value) || 0 })),
    });
    downloadText(txt, exportFilename('log', 'txt'));
    Toast.show(t('data.export_txt_done'), 'success');
  }

  /**
   * Тема оформления: dark | light | auto.
   * @param {'dark'|'light'|'auto'} pref
   */
  async function setTheme(pref) {
    const { setThemePref } = await import('./shared/theme.js');
    setThemePref(pref);
    haptic(10);
    _refreshSettings();
  }

  async function deduplicateDB() {
    const { t } = await import('./locale.store.js');
    const removed = await deduplicateWorkouts();
    Toast.show(t('data.dedup_done', { n: removed }), removed > 0 ? 'success' : 'info');
    // Dedup changes workouts, not settings — only the passport is stale.
    _refreshPassport();
  }

  async function syncConnect() {
    try {
      const { SyncManager } = await import('./sync.js');
      const user = await SyncManager.signIn();
      const { t } = await import('./locale.store.js');
      if (user) {
        Toast.show(t('sync.status.idle'), 'success');
      } else {
        Toast.show(t('sync.status.error'), 'error');
      }
    } catch (e) {
      Toast.show(t('sync.you_offline'), 'error');
    }
  }

  async function syncDisconnect() {
    try {
      const { SyncManager } = await import('./sync.js');
      await SyncManager.signOut();
      _refreshSettings();
    } catch (e) {
      Toast.show(t('sync.you_offline'), 'error');
    }
  }

  /* ── Events ── */
  if (typeof window !== 'undefined') {
    window.addEventListener('ap-sync-status', (e) => {
      const status = e.detail?.status || 'idle';
      const el = document.getElementById('profile-sync-status');
      if (el) {
        const color =
          status === 'syncing'
            ? 'var(--c-blue)'
            : status === 'error'
              ? 'var(--c-red)'
              : status === 'offline'
                ? 'var(--c-text-3)'
                : 'var(--c-accent)';
        el.innerHTML = `
          <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${color}; box-shadow:0 0 8px ${status === 'offline' ? 'transparent' : color};"></span>
          <span style="font-size:var(--fs-1); font-weight:var(--fw-black); color:var(--c-text-3); text-transform:uppercase;">${status}</span>
        `;
      }
    });
  }

  return {
    load,
    adjustRest,
    setUnit,
    toggleHaptic,
    toggleKeepAwake,
    toggleAutoProgress,
    togglePanda,
    toggleFabVideo,
    togglePandaMoods,
    toggleLabFlag,
    setLabVariant,
    resetLabFlags,
    toggleEquip,
    reinstallSw,
    setLang,
    exportData,
    exportPlainData,
    exportCsv,
    exportTxt,
    importData,
    setTheme,
    toggleNotify,
    _onImportFile,
    clearAllData,
    syncConnect,
    syncDisconnect,
    deduplicateDB,
  };
})();
