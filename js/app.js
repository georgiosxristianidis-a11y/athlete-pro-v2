// @ts-check
/* ════════════════════════════════════════════════════════
   app.js — Athlete Pro entry point (ES Module)
   Imports all modules, bridges globals for onclick, boots the app
   ════════════════════════════════════════════════════════ */

import './events.js'; // global event-delegation dispatcher (CSP: no inline on*)
import { on } from './events.js';
import { DB, openDB } from './db.js';
import { Timer } from './timer.js';
import { Nav, Toast } from './shell.js';
import { Dashboard } from './dashboard.js';
import { initPrivacy, getPrivacyMode, onPrivacyChange } from './privacy.store.js';
import { initLocale, t } from './locale.store.js';
import { loadHapticPref } from './profile.store.js';
import { haptic } from './shared/utils.js';
import { State } from './workout.store.js';
import { VERSION } from './version.js';
import { forceUpdate } from './shared/sw-update.js';
import { applyTheme, watchSystemTheme } from './shared/theme.js';
import { ensureCss } from './shared/lazy-css.js';
import { flag } from './flags.js';

/* ── Lazy-loaded modules ── */
async function _loadWorkout() {
  // workout.view.js сам ставит window.Workout, поэтому одного его мало: признак
  // отработавшего загрузчика — RestTimer (REST-HOME: «+15»/«Пропустить» молчали).
  if (window.Workout && window.RestTimer) return window.Workout;
  const [WorkoutMod, { RestTimer }, { PlateCalc }] = await Promise.all([
    import('./workout.view.js'),
    import('./rest-timer.js'),
    import('./plate-calc.js'),
  ]);
  const W = WorkoutMod.Workout || WorkoutMod.default || WorkoutMod;
  window.Workout = W;
  window.RestTimer = RestTimer;
  window.PlateCalc = PlateCalc;
  const { Integrity } = await import('./shared/integrity.js');
  Integrity.check();
  return W;
}

async function _loadProfile() {
  if (window.Profile) return window.Profile;
  const [ProfileMod, { SupabaseCheck }, { renderProfile }] = await Promise.all([
    import('./profile.js'),
    import('./supabase-check.js'),
    import('./profile.view.js'),
  ]);
  const P = ProfileMod.Profile || ProfileMod.default || ProfileMod;
  window.Profile = P;
  window.SupabaseCheck = SupabaseCheck;
  window.ProfileView = { renderProfile };
  const { Integrity } = await import('./shared/integrity.js');
  Integrity.check();
  return P;
}

async function _loadIntel() {
  if (window.IntelView) return window.IntelView;
  const { IntelView } = await import('./intel.view.js');
  window.IntelView = IntelView;
  return IntelView;
}

/** @type {typeof import('./shared/athlete-room.js').AthleteRoom|null} */
let _athleteRoomMod = null;
async function _loadAthleteRoom() {
  if (_athleteRoomMod) return _athleteRoomMod;
  const { AthleteRoom } = await import('./shared/athlete-room.js');
  _athleteRoomMod = AthleteRoom;
  window.AthleteRoom = AthleteRoom;
  const { Integrity } = await import('./shared/integrity.js');
  Integrity.check();
  return AthleteRoom;
}

/* ── Dynamic Island (A14-хвост) — вне бут-графа ──
   Потребители (timer, rest-timer, handlers, island-settings) зовут остров
   через window.DynamicIsland. Пока модуль не приехал, там стоит шим ниже:
   каждый вызов встаёт в очередь на один промис и проигрывается в том же
   порядке. Без шима show() на восстановленной сессии (Nav.go('s-train')
   раньше idle) ушёл бы в пустоту. Сам модуль при загрузке ставит
   window.DynamicIsland на настоящий объект — дальше вызовы идут напрямую.
   CSS раньше модуля: show()/setRestProgress() зовут init() сами, и без
   стилей остров моргнул бы голым (LOAD-1). ensureCss не reject-ит. */
/** @type {Promise<typeof import('./shared/dynamic-island.js').DynamicIsland>|null} */
let _islandP = null;
function _loadIsland() {
  if (!_islandP) {
    _islandP = ensureCss('css/dynamic-island.css')
      .then(() => import('./shared/dynamic-island.js'))
      .then(({ DynamicIsland }) => {
        window.DynamicIsland = DynamicIsland;
        return DynamicIsland;
      })
      .catch((e) => {
        _islandP = null; // чанк не доехал — следующий вызов попробует снова
        throw e;
      });
  }
  return _islandP;
}
/** Весь публичный API острова — сверяет test/island-shim.test.js. */
const ISLAND_API = [
  'init',
  'show',
  'hide',
  'update',
  'setRestProgress',
  'stopTimer',
  'pulseSetComplete',
  'toggleExpand',
  'triggerPiP',
  'showFinishReady',
  'clearFinishReady',
  'say',
  '_tapFinish',
];

/* ── Bridge: expose to window for legacy global handlers + delegation ── */
window.DB = DB;
window.Nav = Nav;
window.Toast = Toast;
window.Timer = Timer;
window.Dashboard = Dashboard;
window.DynamicIsland = Object.fromEntries(
  ISLAND_API.map((m) => [
    m,
    (...args) =>
      _loadIsland()
        .then((DI) => DI[m](...args))
        .catch((e) => console.warn('[island]', m, e)),
  ])
);
// __lazyShim: Integrity.check() пропускает шим — без метки любой check()
// (Workout, Claude FAB, Stats) до загрузки Athlete Room видел 2 метода из 6
// и показывал «Integrity error» (полевой баг 06.11, медленная сеть).
window.AthleteRoom = {
  __lazyShim: true,
  open() {
    return _loadAthleteRoom().then((AR) => AR.open());
  },
  initAvatar() {
    return _loadAthleteRoom().then((AR) => AR.initAvatar());
  },
};
window._loadWorkout = _loadWorkout;
window._loadProfile = _loadProfile;
window._loadIntel = _loadIntel;
window._loadAthleteRoom = _loadAthleteRoom;

/* ── Static-shell delegation (bottom nav + avatar in index.html) ── */
on('nav:go', (el) => window.Nav.go(el.dataset.s, el.dataset.force ? { force: true } : undefined));
on('ar:open', () => {
  window.AthleteRoom.open();
});

/* ── Clock ── */
const clockEl = document.getElementById('status-time');
function updateClock() {
  clockEl.textContent = new Date().toLocaleTimeString('en', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
updateClock();
setInterval(updateClock, 30000);

/* ── Network status ── */
window.addEventListener('online', () =>
  document.getElementById('di-dot')?.classList.replace('offline', 'online')
);
window.addEventListener('offline', () =>
  document.getElementById('di-dot')?.classList.replace('online', 'offline')
);

// UX-ISL-C
document.getElementById('status-bar')?.classList.toggle('island-safe', flag('header-island-safe'));

/* ── Privacy indicator wiring ── */
// Island Settings is reachable by long-pressing the Island; the status-bar
// indicator answers to the same gesture with the same timing/haptic, so the
// hold never dead-ends (it used to react to tap only).
const PRIVACY_LONG_PRESS_MS = 450;
let _privacyPressTimer = null;
let _privacyLongPressed = false;

function _startPrivacyPress() {
  clearTimeout(_privacyPressTimer);
  _privacyLongPressed = false;
  _privacyPressTimer = setTimeout(() => {
    _privacyPressTimer = null;
    _privacyLongPressed = true;
    haptic([30, 50, 30]);
    window.Nav.go('s-island-settings');
  }, PRIVACY_LONG_PRESS_MS);
}

function _cancelPrivacyPress() {
  clearTimeout(_privacyPressTimer);
  _privacyPressTimer = null;
}

function _renderPrivacyIndicator() {
  const el = document.getElementById('privacy-indicator');
  if (!el) return;
  const mode = getPrivacyMode();

  // Logic Fix: Indicator is always visible and clickable to open Privacy Menu
  el.style.cursor = 'pointer';
  el.removeAttribute('hidden');
  el.onclick = () => {
    // The long-press already navigated — don't run the tap action on release.
    if (_privacyLongPressed) {
      _privacyLongPressed = false;
      return;
    }
    window.Nav.go('s-island-settings');
  };
  el.onpointerdown = () => _startPrivacyPress();
  el.onpointerup = () => _cancelPrivacyPress();
  el.onpointerleave = () => _cancelPrivacyPress();
  el.onpointercancel = () => _cancelPrivacyPress();
  // Mobile: a hold on the icon must not raise the native callout menu.
  el.oncontextmenu = (e) => e.preventDefault();

  el.classList.remove('mode-cloud', 'mode-anon', 'mode-airgap');
  el.classList.add('mode-' + mode);

  let paths = '';
  if (mode === 'cloud') {
    // Cloud icon (Unlocked / Cloud)
    paths = '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>';
  } else if (mode === 'anon') {
    // Anonymous icon (Incognito)
    paths =
      '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-1a7 7 0 0 1 14 0v1"/><line x1="3" y1="3" x2="21" y2="21"/>';
  } else {
    // Air-gap icon (Locked)
    paths = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>';
  }

  el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
    width="11" height="11">${paths}</svg>`;

  el.title =
    mode === 'airgap'
      ? t('privacy.airgap')
      : mode === 'anon'
        ? t('privacy.anon')
        : t('privacy.cloud');
}

/* ── Backup reminder (GYM-GRADE DoD-5) — soft nudge, ≤1 toast / 2 weeks ── */
async function _checkBackupReminder() {
  try {
    const { shouldRemindBackup, K_LAST_EXPORT, K_LAST_REMIND } = await import('./db/backup.js');
    const [lastExportAt, lastRemindAt, workouts] = await Promise.all([
      DB.Settings.get(K_LAST_EXPORT, 0),
      DB.Settings.get(K_LAST_REMIND, 0),
      // shouldRemindBackup only checks workoutCount > 0 — no need for the
      // full history read (PERF-HIST): one cursor hit is enough.
      DB.Workouts.getLast(1),
    ]);
    if (
      !shouldRemindBackup({
        lastExportAt: Number(lastExportAt) || 0,
        lastRemindAt: Number(lastRemindAt) || 0,
        workoutCount: workouts.length,
      })
    )
      return;
    await DB.Settings.set(K_LAST_REMIND, Date.now());
    const { t } = await import('./locale.store.js');
    Toast.show(t('backup.remind'), 'info', 12000, {
      action: {
        label: t('backup.remind_cta'),
        onClick: async () => (await _loadProfile()).exportData(),
      },
    });
  } catch (e) {
    console.warn('[backup] reminder check failed', e);
  }
}

/* Тему уже прошил синхронный js/theme-boot.js (до первой отрисовки). Здесь —
   то, чего классический boot-скрипт не умеет: цвет статус-бара (meta) и
   подписка на смену системной темы для режима 'auto'. */
applyTheme();
watchSystemTheme();

/* ── PERF-9c — остров и FAB после первого кадра онбординга ──
   Флаг 'onboarding-defer-chrome' (OFF). Без флага гейта нет: остров и FAB
   стартуют в idle, как раньше, и на первом визите делят канал с
   onboarding.js до его LCP (замер 29.11: ≈36 KiB высокого приоритета).
   С флагом defer ниже ждёт _chromeGate: его снимает шаг онбординга — сразу,
   если онбординг не нужен (возвращающийся), иначе после LCP-записи внутри
   оверлея. Не rAF: rAF+setTimeout срабатывает ДО presentation кадра, а LCP
   штампуется по presentation — запросы уходили за 3 мс до LCP и считались
   «до LCP». Без LCP API (Safari) — второй кадр с оверлеем. Страховка 3 с:
   в скрытой вкладке rAF мёртв, LCP не приходит — гейт не виснет. */
/** @type {(() => void)|null} */
let _releaseChrome = null;
const _chromeGate = flag('onboarding-defer-chrome')
  ? new Promise((r) => {
      _releaseChrome = () => r(undefined);
    })
  : null;
/* PERF-9d — Athlete Room и usage.js за тем же гейтом, флаг 'onboarding-defer-room'
   (OFF). Свой промис, но снимается тем же _releaseChrome: он оборачивает
   предыдущий, поэтому точки снятия (возвращающийся, LCP-запись, finally) общие
   для обоих флагов в любом сочетании. Повторный вызов resolve безвреден. */
const _roomGate = flag('onboarding-defer-room')
  ? new Promise((r) => {
      const prev = _releaseChrome;
      _releaseChrome = () => {
        prev?.();
        r(undefined);
      };
    })
  : null;
/** @param {() => void} fn */
const _afterRoomGate = (fn) => (_roomGate ? _roomGate.then(fn) : fn());
/** LCP онбординга случился (или первый кадр оверлея без LCP API, или 3 с). */
function _afterOverlayPaint() {
  return new Promise((resolve) => {
    /** @type {PerformanceObserver|null} */
    let po = null;
    const done = () => {
      clearTimeout(fallback);
      po?.disconnect();
      resolve(undefined);
    };
    const fallback = setTimeout(done, 3000);
    if (PerformanceObserver.supportedEntryTypes?.includes('largest-contentful-paint')) {
      po = new PerformanceObserver((list) => {
        const hit = list
          .getEntries()
          .some((e) => /** @type {any} */ (e).element?.closest?.('#onboarding-overlay'));
        if (hit) setTimeout(done, 0);
      });
      po.observe({ type: 'largest-contentful-paint', buffered: true });
      return;
    }
    const tick = () => {
      if (document.getElementById('onboarding-overlay')) {
        // rAF перед кадром с оверлеем → setTimeout после его отрисовки
        requestAnimationFrame(() => setTimeout(done, 0));
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

openDB()
  .then(initPrivacy)
  .then(initLocale)
  .then(loadHapticPref) // P0-HAPTIC: тумблер «Вибрация» в кеш haptic() до первого тапа
  .then(() => {
    // Initial UI Setup (Synchronous)
    _renderPrivacyIndicator();
    onPrivacyChange(_renderPrivacyIndicator);

    // Defer non-critical logic to improve boot performance. The timeout is
    // load-bearing: continuous rAF work (springs/island) can starve idle
    // callbacks forever, which would silently skip Island/FAB/reminder init.
    const defer = window.requestIdleCallback
      ? (fn) => window.requestIdleCallback(fn, { timeout: 2000 })
      : (fn) => setTimeout(fn, 200);
    defer(() => {
      // Стили Острова и FAB — здесь же, а не в шапке: контейнер Острова пуст
      // до init(), FAB до renderFAB() не существует. Ждём CSS перед вставкой,
      // иначе оба моргнут нестилизованными (LOAD-1).
      const startChrome = () => {
        _loadIsland()
          .then((DI) => DI.init())
          .catch((e) => console.warn('[island] load failed', e));

        /* ── Claude FAB (lazy-loaded) ── */
        Promise.all([import('./claude.view.js'), ensureCss('css/claude.css')]).then(
          async ([{ Claude }]) => {
            window.Claude = Claude;
            const fab = Claude.renderFAB();
            // PERF-9c: FAB родился под уже открытым онбордингом — setShellInert
            // его не видел (F-11). Довести инерт до нового контейнера.
            if (_chromeGate) {
              await fab;
              if (document.getElementById('onboarding-overlay')) {
                (await import('./onboarding.js')).setShellInert(true);
              }
            }
            const { Integrity } = await import('./shared/integrity.js');
            Integrity.check();
          }
        );
      };
      if (_chromeGate) _chromeGate.then(startChrome);
      else startChrome();
      _afterRoomGate(() => {
        _loadAthleteRoom()
          .then((AR) => AR.initAvatar())
          .catch(() => {});
      });

      _checkBackupReminder();

      // FRAME-1: debug-замер кадров, флаг 'frame-meter' (OFF) — модуль не грузится.
      if (flag('frame-meter')) {
        import('./shared/frame-meter.js').then((m) => m.initFrameMeter()).catch(() => {});
      }

      // Счётчик установок (флаг 'usage-stats', ON) — последним в defer:
      // приватность и локаль уже инициализированы, до первого кадра он не
      // касается ни сети, ни DOM. Ошибки глотает сам, catch — от импорта.
      _afterRoomGate(() => {
        import('./usage.js')
          .then(({ initUsage, trackAppOpen }) => initUsage().then(trackAppOpen))
          .catch(() => {});
      });
    });
  })
  .then(async () => {
    const { needsOnboarding, showOnboarding } = await import('./onboarding.js');
    if (await needsOnboarding()) {
      const shown = showOnboarding();
      if (_releaseChrome) _afterOverlayPaint().then(_releaseChrome);
      try {
        await shown;
      } finally {
        _releaseChrome?.();
      }
    }
    _releaseChrome?.();
  })
  .then(async () => {
    const hasSession = localStorage.getItem('ap-active-session');
    if (hasSession) {
      // Nav.on('s-train') already loads the Workout module and calls
      // Workout.load() — don't call it here too, it double-runs setInterval/
      // event listeners and fires two overlapping view transitions on boot.
      await Nav.go('s-train');
      return;
    }
    Dashboard.load();
  })
  .catch((err) => {
    console.error('[boot] DB failed', err);
    Toast.show(t('boot.storage'), 'error');
  });

/* ── Navigation Handlers ── */
Nav.on('s-home', () => Dashboard.load());
Nav.on('s-train', async () => {
  const Workout = await _loadWorkout();
  await Workout.load();
});
Nav.on('s-stats', async () => {
  const { Analytics } = await import('./analytics.view.js');
  window.Analytics = Analytics;
  const { Integrity } = await import('./shared/integrity.js');
  Integrity.check();
  await Analytics.load();
});
Nav.on('s-journal', async () => {
  const { Journal } = await import('./journal.view.js');
  window.Journal = Journal;
  await Journal.load();
});
Nav.on('s-profile', async () => {
  const Profile = await _loadProfile();
  await Profile.load();
});
Nav.on('s-intel', async () => {
  const IntelView = await _loadIntel();
  await IntelView.load();
});
Nav.on('s-island-settings', async () => {
  const { loadIslandSettings } = await import('./island-settings.view.js');
  loadIslandSettings();
});
Nav.on('s-passport-trophies', async () => {
  const { loadPassportTrophies } = await import('./profile.view/passport-c-trophies.js');
  await loadPassportTrophies();
});

on('nav:back', () => history.back());

/* ── Error boundary — F3 ─────────────────────────────────────────────────── */
// Deliberately none here. Both the `error` and the `unhandledrejection`
// boundary live in js/boot.js, which is evaluated before this module's import
// graph — a second pair of handlers here re-logged and re-toasted everything
// boot.js had already classified as benign and suppressed with preventDefault()
// (preventDefault stops the default report, not the other listeners).

/* ── Modal focus trap — F6 ───────────────────────────────────────────────── */
// Selectors for keyboard-reachable elements
const _FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function _trapFocus(overlay) {
  // Store previously focused element for restoration on close
  overlay._prevFocus = document.activeElement;

  // Move focus into the modal on next frame (after DOM paint)
  requestAnimationFrame(() => {
    // If the sheet already put focus inside itself, leave it there. This rAF
    // is queued from the MutationObserver microtask, i.e. after any rAF the
    // sheet scheduled next to appendChild, so it runs second in the same frame:
    // without this check it moved the body-stats form's tapped field focus
    // onto the close button.
    if (overlay.contains(document.activeElement)) return;
    const els = [...overlay.querySelectorAll(_FOCUSABLE)];
    if (els.length) els[0].focus();
  });

  overlay.addEventListener('keydown', (e) => {
    // Esc closes any modal. Листы из реестра «назад» закрывает shell.js (BACK-1).
    if (e.key === 'Escape') {
      if (!overlay.dataset.sheet) overlay.remove();
      return;
    }
    if (e.key !== 'Tab') return;

    const els = [...overlay.querySelectorAll(_FOCUSABLE)];
    if (!els.length) return;
    const first = els[0];
    const last = els[els.length - 1];

    if (e.shiftKey) {
      if (document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}

// Watch document.body for modal-overlay additions / removals
new MutationObserver((mutations) => {
  for (const mut of mutations) {
    for (const node of mut.addedNodes) {
      if (node.nodeType === 1 && node.classList?.contains('modal-overlay')) {
        _trapFocus(node);
      }
    }
    for (const node of mut.removedNodes) {
      if (node.nodeType === 1 && node.classList?.contains('modal-overlay')) {
        node._prevFocus?.focus?.();
      }
    }
  }
}).observe(document.body, { childList: true });

/* ── Service Worker ── */
if ('serviceWorker' in navigator) {
  let _swReg = null;

  // When a new SW takes control, reload once so fresh code/CSS is applied
  // without the user having to clear storage from the Application tab. But
  // never reload out from under an in-progress workout (data-loss) — defer
  // via a toast the user can apply now, and otherwise apply silently once
  // the session ends.
  let _swReloaded = false;
  const _applyUpdate = () => {
    if (_swReloaded) return;
    _swReloaded = true;
    window.location.reload();
  };

  // Ask a waiting worker to activate NOW (real handshake); if there is no new
  // worker to activate, the deploy is code-only / the SW is stuck — evacuate.
  // In both cases mark this remote as "attempted" so a repeat that still fails
  // escalates to a one-time forceUpdate on next load instead of looping.
  const _requestUpdate = (worker, remote) => {
    if (remote) {
      try {
        sessionStorage.setItem('ap-upd-try', remote);
      } catch {
        /* private mode */
      }
    }
    if (worker) worker.postMessage({ type: 'SKIP_WAITING' });
    else forceUpdate();
  };

  const _promptUpdate = (worker, remote) => {
    if (_swReloaded) return;
    const label = remote ? t('boot.update_available', { v: remote }) : t('boot.update_ready');
    Toast.show(label, 'info', 0, {
      action: { label: t('boot.update'), onClick: () => _requestUpdate(worker, remote) },
    });
  };

  navigator.serviceWorker
    .register('/sw.js')
    .then((reg) => {
      _swReg = reg;
      // Coming back online is the one moment a stale SW is most likely to be
      // sitting around — nudge it to check for a fresh version.
      window.addEventListener('online', () => reg.update());

      // SW-CACHE: SW не видит localStorage — постим флаг каждый запуск, и ON, и
      // OFF, чтобы kill switch доезжал тем же путём (как privacy-mode).
      navigator.serviceWorker.ready
        .then((r) => r.active?.postMessage({ type: 'sw-cache-first', on: flag('sw-cache-first') }))
        .catch(() => {});

      // A fresh worker may already be parked (installed on a previous visit).
      if (reg.waiting && navigator.serviceWorker.controller) _promptUpdate(reg.waiting);

      // Catch a worker that finishes installing while the tab is open.
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) _promptUpdate(nw);
        });
      });
    })
    .catch(() => {});

  // On the very first visit there is no old controller — the page is already
  // running the freshest code, so claim() must not trigger a reload.
  let _hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!_hadController) {
      _hadController = true;
      return;
    }
    if (_swReloaded) return;
    try {
      sessionStorage.removeItem('ap-upd-try');
    } catch {
      /* private mode */
    }
    if (State.phase !== 'active') {
      _applyUpdate();
      return;
    }
    Toast.show(t('boot.update_ready'), 'info', 0, {
      action: { label: t('boot.update_apply'), onClick: _applyUpdate },
    });
    const waitForEnd = setInterval(() => {
      if (State.phase !== 'active') {
        clearInterval(waitForEnd);
        _applyUpdate();
      }
    }, 5000);
  });

  // SW-UX: версия-поллинг — на старте и при возврате из фона сверяем VERSION
  // с сервером (cache:no-store, мимо SW-кеша и HTTP-кеша). Свежее на сервере →
  // будим SW (путь controllerchange выше применит с гардом тренировки); если
  // waiting-воркера нет — форс-эвакуация по клику. Loop-guard: если прошлый
  // клик "Update" на этот же remote не помог (SW упрямый) — один раз
  // forceUpdate на входе, чтобы вечный тихий луп стал одной эвакуацией.
  let _lastVerCheck = 0;
  let _promptedVer = '';
  const _checkVersion = async () => {
    if (Date.now() - _lastVerCheck < 5 * 60 * 1000) return;
    _lastVerCheck = Date.now();
    _swReg?.update().catch(() => {});
    try {
      const res = await fetch('/js/version.js?uc=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return;
      const remote = (await res.text()).match(/VERSION = '([^']+)'/)?.[1];
      if (!remote || remote === VERSION || _promptedVer === remote) return;
      _promptedVer = remote;
      // Loop-guard: previously attempted this exact version and we're STILL on
      // the old bundle → the SW is stuck. Evacuate once (not during a workout).
      let _tried = null;
      try {
        _tried = sessionStorage.getItem('ap-upd-try');
      } catch {
        /* private mode */
      }
      if (_tried === remote && State.phase !== 'active') {
        try {
          sessionStorage.removeItem('ap-upd-try');
        } catch {
          /* private mode */
        }
        forceUpdate();
        return;
      }
      if (State.phase === 'active') return; // после тренировки SW-путь предложит сам
      // Give the reg.update()/updatefound path ~8s to surface a waiting worker;
      // if one appears use the clean skipWaiting handshake, else force-evacuate.
      setTimeout(() => {
        if (_swReloaded) return; // SW уже применил обновление сам
        _promptUpdate(_swReg?.waiting || null, remote);
      }, 8000);
    } catch {
      /* офлайн — молчим */
    }
  };
  setTimeout(_checkVersion, 4000); // не толкаемся с первым рендером
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) _checkVersion();
  });
}

/* ── Storage Persistence (Phase 5) ── */
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().then((granted) => {
    if (granted) console.log('[Storage] Persistence granted (Anti-Eviction active)');
  });
}

/* ── Scroll FPS Optimization (Phase 5) ── */
let _scrollTimer;
window.addEventListener(
  'scroll',
  () => {
    if (!document.body.classList.contains('is-scrolling')) {
      document.body.classList.add('is-scrolling');
    }
    clearTimeout(_scrollTimer);
    _scrollTimer = setTimeout(() => {
      document.body.classList.remove('is-scrolling');
    }, 150);
  },
  { passive: true, capture: true }
);
