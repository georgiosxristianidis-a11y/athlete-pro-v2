/* ════════════════════════════════════════════════════════
   sw.js — Athlete Pro | Phase 1 architecture
   Service Worker: cache-first + offline fallback
   Privacy-aware: never caches /api/*. Honors air-gapped mode
   by short-circuiting all /api/* requests with 503.
════════════════════════════════════════════════════════ */

const CACHE_NAME = 'athlete-pro-v121-8db05063';

/* ── Two-phase precache (card PRECACHE-1) ──
   ASSETS — бут-замыкание: то, что index.html просит сам на холодном старте
   (entry-скрипты, modulepreload, нелениво подключённые стили, шрифты, иконки).
   Только оно едет в `install`, то есть цена установки по сотовой = цена первого
   открытия, а не всего офлайн-набора.

   ASSETS_WARM — остальной офлайн: экраны, до которых пользователь может не
   дойти ни разу. Прогревается после `activate`, в фоне, не блокируя ни
   установку, ни навигацию. Офлайн полный — набор тот же, сдвинут во времени.

   Оба списка генерит `npm run build:sw` (scripts/build-sw.mjs), руками не
   трогать: сторожит test/sw-cache-name.test.js. */
const ASSETS = [
  '/index.html',
  '/manifest.json',
  '/js/app.js',
  '/js/boot.js',
  '/js/claude.store.js',
  '/js/dashboard.js',
  '/js/dashboard.store.js',
  '/js/db/backup.js',
  '/js/db/core.js',
  '/js/db/events.js',
  '/js/db/metrics.js',
  '/js/db/nutrition.js',
  '/js/db/onerm.js',
  '/js/db/planned.js',
  '/js/db/settings.js',
  '/js/db/workouts.js',
  '/js/db.js',
  '/js/events.js',
  '/js/flags.js',
  '/js/locale.store.js',
  '/js/onboarding.js',
  '/js/privacy.store.js',
  '/js/profile.store.js',
  '/js/shared/ai-engine.js',
  '/js/shared/block-names.js',
  '/js/shared/block-ticks.js',
  '/js/shared/chamber-pill.js',
  '/js/shared/cryptoClient.js',
  '/js/shared/errors-ui.js',
  '/js/shared/exercise-registry.js',
  '/js/shared/format.js',
  '/js/shared/lazy-css.js',
  '/js/shared/ppl-color.js',
  '/js/shared/ppl-gauge.js',
  '/js/shared/sparkline.js',
  '/js/shared/spring.js',
  '/js/shared/sw-update.js',
  '/js/shared/swap-groups.js',
  '/js/shared/sync-secrets.js',
  '/js/shared/theme.js',
  '/js/shared/utils.js',
  '/js/shared/volume-trend.js',
  '/js/shared/week.js',
  '/js/shared/working-sets.js',
  '/js/shell.js',
  '/js/strength-engine.js',
  '/js/theme-boot.js',
  '/js/timer.js',
  '/js/version.js',
  '/js/workout.store.js',
  '/css/base.css',
  '/css/dashboard.css',
  '/icons/favicon.ico',
  '/icons/icon-192.png',
  '/icons/icon-64.png',
  '/assets/panda-poster.jpg',
  '/fonts/instrument-sans-latin.woff2',
  '/fonts/manrope-cyrillic.woff2',
  '/fonts/manrope-latin.woff2'
];

const ASSETS_WARM = [
  '/exercises-library.json',
  '/js/ai-consent.view.js',
  '/js/ai-settings.store.js',
  '/js/ai-settings.view.js',
  '/js/analytics.all-exercises.js',
  '/js/analytics.cal-picker.js',
  '/js/analytics.calendar.js',
  '/js/analytics.gym-time.js',
  '/js/analytics.hero-header.js',
  '/js/analytics.hero.store.js',
  '/js/analytics.progression-curves.js',
  '/js/analytics.range.js',
  '/js/analytics.store.js',
  '/js/analytics.strength-curves.js',
  '/js/analytics.view.js',
  '/js/analytics.weekly-chart.js',
  '/js/body-stats.core.js',
  '/js/body-stats.js',
  '/js/claude.peek.js',
  '/js/claude.view.js',
  '/js/coach-snapshot.store.js',
  '/js/db/progression-cache.js',
  '/js/features/pip.js',
  '/js/features/wake-lock.js',
  '/js/home-panda.js',
  '/js/insights.engine.js',
  '/js/intel.air-hero.js',
  '/js/intel.air.js',
  '/js/intel.dock.js',
  '/js/intel.engine.js',
  '/js/intel.on-device.js',
  '/js/intel.ready-strip.js',
  '/js/intel.store.js',
  '/js/intel.view.js',
  '/js/intel.voice-wave.js',
  '/js/island-profile.store.js',
  '/js/island-settings.view.js',
  '/js/journal.store.js',
  '/js/journal.view.js',
  '/js/locale.lab.js',
  '/js/plate-calc.js',
  '/js/privacy.view.js',
  '/js/profile.js',
  '/js/profile.view/bento.js',
  '/js/profile.view/hexagon-radar.js',
  '/js/profile.view/lift-bars.js',
  '/js/profile.view/passport-c-trophies.js',
  '/js/profile.view/passport-c.calc.js',
  '/js/profile.view/passport-c.js',
  '/js/profile.view/passport-hero.js',
  '/js/profile.view/radar-axis-card.js',
  '/js/profile.view/relic-inspector.js',
  '/js/profile.view/settings.js',
  '/js/profile.view.js',
  '/js/progressive-overload.js',
  '/js/rest-timer.js',
  '/js/shared/ai-status.js',
  '/js/shared/air-markdown.js',
  '/js/shared/anatomy-adapter.js',
  '/js/shared/athlete-room.js',
  '/js/shared/avatar-ring.js',
  '/js/shared/backup-lock.js',
  '/js/shared/badge-ladders.js',
  '/js/shared/body-map.js',
  '/js/shared/coach-snapshot.js',
  '/js/shared/confirm.js',
  '/js/shared/csv-export.js',
  '/js/shared/digit-roll.js',
  '/js/shared/download.js',
  '/js/shared/dynamic-island.js',
  '/js/shared/equipment-label.js',
  '/js/shared/exercise-hints.js',
  '/js/shared/exercise-identity.js',
  '/js/shared/exercise-label.js',
  '/js/shared/exercise-labels.js',
  '/js/shared/exercise-records.js',
  '/js/shared/exercise-shorthand.js',
  '/js/shared/family-curves.js',
  '/js/shared/field-shake.js',
  '/js/shared/frame-meter.js',
  '/js/shared/gym-equipment.js',
  '/js/shared/hint-resolve.js',
  '/js/shared/home-matter.js',
  '/js/shared/integrity.js',
  '/js/shared/island-tracker.js',
  '/js/shared/lift-map.js',
  '/js/shared/local-insights.js',
  '/js/shared/logger-sections.js',
  '/js/shared/lww.js',
  '/js/shared/mascot-host.js',
  '/js/shared/muscle-lumen.js',
  '/js/shared/orm-list.js',
  '/js/shared/panda-atlas.js',
  '/js/shared/panda-mood.js',
  '/js/shared/panda-rig-physics.js',
  '/js/shared/panda-rig.js',
  '/js/shared/panda-rive.js',
  '/js/shared/panda-video.js',
  '/js/shared/plate-math.js',
  '/js/shared/ppl-capsule.js',
  '/js/shared/relic-audio.js',
  '/js/shared/rest-full-host.js',
  '/js/shared/rest-full-math.js',
  '/js/shared/rest-full.js',
  '/js/shared/rest-next-set.js',
  '/js/shared/room-journal.js',
  '/js/shared/sheet.js',
  '/js/shared/sse.js',
  '/js/shared/stats-focus.js',
  '/js/shared/swap-strip.js',
  '/js/shared/sync-dot.js',
  '/js/shared/sync-merge.js',
  '/js/shared/tap-gesture.js',
  '/js/shared/txt-export.js',
  '/js/shared/workout-dedupe-key.js',
  '/js/stale-session.store.js',
  '/js/supabase-check.js',
  '/js/supabase.js',
  '/js/sync.js',
  '/js/ui/drag-number.js',
  '/js/ui/drum-picker.js',
  '/js/ui/factory.js',
  '/js/ui/seg-pill.js',
  '/js/usage.js',
  '/js/vendor/supabase.umd.js',
  '/js/workers/crypto.worker.js',
  '/js/workout.view/exercise-hint.js',
  '/js/workout.view/handlers.js',
  '/js/workout.view/ledger-duel.js',
  '/js/workout.view/modals.js',
  '/js/workout.view/picker-muscles.js',
  '/js/workout.view/render.js',
  '/js/workout.view/sections.js',
  '/js/workout.view/stale-rescue.js',
  '/js/workout.view/summary.js',
  '/js/workout.view/swap-quick.js',
  '/js/workout.view/weight-fill.js',
  '/js/workout.view.js',
  '/css/analytics.css',
  '/css/athlete-room.css',
  '/css/body-stats.css',
  '/css/claude.css',
  '/css/dynamic-island.css',
  '/css/intel.css',
  '/css/journal.css',
  '/css/muscle-lumen.css',
  '/css/privacy.css',
  '/css/profile.css',
  '/css/rest-full.css',
  '/css/summary.css',
  '/css/workout.css',
  '/fonts/orbitron-latin.woff2'
];

/* Media lives outside ASSETS (card F-7) — see scripts/build-sw.mjs. Kept in
   sync with the exclusion list there. */
const MEDIA_RE = /\.(?:mp4|webm|m4a|mp3|ogg|mov)$/i;

/* ── Privacy mode — synced from main thread via postMessage ── */
let privacyMode = 'cloud'; // default; updated when client posts message

/* ── SW-CACHE: код из CACHE_NAME без сети, флаг 'sw-cache-first' ──
   SW не видит localStorage: страница постит флаг сообщением (js/app.js), SW
   кладёт его на диск. Отдельный кеш SETTINGS_CACHE — потому что activate
   сносит всё, кроме CACHE_NAME, и флаг внутри версии обнулялся бы на каждом
   деплое; activate его щадит. До первого сообщения — OFF, путь как раньше. */
const SETTINGS_CACHE = 'ap-sw-settings';
const CACHE_FIRST_KEY = '/__sw/cache-first';
// Dev-хосты всегда network-first: правка видна без `npm run build:sw`.
const IS_DEV_HOST = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);
let cacheFirstOn = null; // Promise<boolean>; null — ещё не читали с диска

function readCacheFirst() {
  if (!cacheFirstOn) {
    cacheFirstOn = caches
      .open(SETTINGS_CACHE)
      .then((cache) => cache.match(CACHE_FIRST_KEY))
      .then((res) => (res ? res.text() : '0'))
      .then((v) => v === '1')
      .catch(() => false);
  }
  return cacheFirstOn;
}

function writeCacheFirst(on) {
  cacheFirstOn = Promise.resolve(on);
  return caches
    .open(SETTINGS_CACHE)
    .then((cache) => cache.put(CACHE_FIRST_KEY, new Response(on ? '1' : '0')))
    .catch(() => {});
}

self.addEventListener('message', (e) => {
  if (e.data?.type === 'privacy-mode') {
    privacyMode = e.data.mode || 'cloud';
  }
  if (e.data?.type === 'sw-cache-first') {
    const saved = writeCacheFirst(e.data.on === true);
    if (e.waitUntil) e.waitUntil(saved);
  }
  // Honest "apply now" handshake: the page's Update action posts this so a
  // waiting SW activates immediately → activate/claim → controllerchange → reload.
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

/* ── Concurrency-limited precache ──
   Adding ~90 assets with one fetch each, all at once, used to swamp the dev
   server right as the page made its own dynamic imports → aborted requests →
   failed module loads. Cap concurrency so install never starves page traffic. */
async function precache(cache, urls, concurrency = 6, skipCached = false) {
  const queue = urls.slice();
  async function worker() {
    while (queue.length) {
      const url = queue.shift();
      try {
        // Прогрев может стартовать заново после сна воркера (PRECACHE-1) —
        // без этой проверки он качал бы уже лежащее в кеше по второму разу.
        if (skipCached && (await cache.match(url))) continue;
        await cache.add(url);
      } catch (err) {
        console.warn('SW cache add failed:', url, err);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
}

/* ── Warm phase (PRECACHE-1) ──
   Второй список качается ПОСЛЕ активации и намеренно не висит в waitUntil:
   иначе воркер остаётся в состоянии `activating`, пока не докачает всё, а на
   это ждёт `navigator.serviceWorker.ready` — приватность (js/privacy.store.js)
   постит режим именно через него. Прогрев в фоне ничего не блокирует.

   Идемпотентно и самолечится: воркер могут усыпить посреди прогрева, поэтому
   первый же fetch добирает недокачанное, а неудача сбрасывает флаг — следующий
   запрос попробует снова. Что не успело лечь в кеш, всё равно ляжет туда через
   runtime-кеширование в fetch-обработчике. */
let warming = null;

function warmCache() {
  if (warming) return warming;
  warming = caches
    .open(CACHE_NAME)
    // Concurrency 2, не 6: прогрев идёт параллельно с живой навигацией, и его
    // задача — не мешать ей, а доехать.
    .then((cache) => precache(cache, ASSETS_WARM, 2, true))
    .catch((err) => {
      console.warn('SW warm precache failed:', err);
      warming = null;
    });
  return warming;
}

/* ── Install: precache the boot closure only, skip waiting ── */
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE_NAME).then((cache) => precache(cache, ASSETS)));
});

/* ── Activate: prune old caches, then warm the rest in the background ── */
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== SETTINGS_CACHE)
            .map((k) => caches.delete(k))
        )
      )
          .then(() => self.clients.claim())
          .then(() => { warmCache(); })
  );
});

/* ── Fetch: cache-first, network fallback. /api/* never cached. ── */
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.startsWith('chrome-extension')) return;

  // Воркер, разбуженный запросом после сна, продолжает прогрев с того места,
  // где его прервали (PRECACHE-1). Проверка — булев флаг, не работа.
  if (!warming) warmCache();

  const url = new URL(e.request.url);

  // /_vercel/* — платформенные эндпоинты (Web Analytics, js/usage.js). Мимо
  // воркера целиком: путь networkFirst закешировал бы script.js и после
  // отключения счётчика оффлайн-копия продолжила бы подниматься из кеша.
  if (url.pathname.startsWith('/_vercel/')) return;

  // Cross-origin (Google Fonts, jsDelivr CDN) → don't intercept; let the browser
  // fetch it directly. Routing opaque cross-origin responses through our
  // network-first/cache logic produced "FetchEvent ... network error" noise and
  // net::ERR_FAILED under Save-Data / adblock / offline.
  if (url.origin !== self.location.origin) return;

  const isApi = url.pathname.startsWith('/api/');

  if (isApi) {
    // Air-gapped mode: short-circuit /api/* with synthetic 503
    if (privacyMode === 'airgap') {
      e.respondWith(
        new Response(JSON.stringify({ error: 'air-gapped: network blocked', code: 'airgap' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      return;
    }
    // Otherwise: pass through, never cache
    e.respondWith(
      fetch(e.request).catch(
        () =>
          new Response(JSON.stringify({ error: 'network error' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          })
      )
    );
    return;
  }

  // Normalize URL to prevent Cache DOS and O(N) lookup
  const cleanPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const cleanReq = new Request(url.origin + cleanPath);

  const dest = e.request.destination;
  // Code (JS/CSS/HTML) → network-first so refactors appear immediately instead
  // of being masked by a stale cache. Everything else (json/img/media/font) →
  // cache-first for speed; it rarely changes.
  const isCode =
    dest === 'script' ||
    dest === 'style' ||
    dest === 'document' ||
    /\.(?:js|mjs|css|html)$/.test(cleanPath);

  // Media is out of the precache (F-7) and gets its own cache-first path,
  // because a <video> asks with Range and the plain path would never store it.
  if (!isCode && (dest === 'video' || dest === 'audio' || MEDIA_RE.test(cleanPath))) {
    e.respondWith(mediaCacheFirst(e.request, cleanReq));
    return;
  }

  e.respondWith(isCode ? codeResponse(e.request, cleanReq, dest) : cacheFirst(e.request, cleanReq));
});

/* Код: флаг ON (и не dev-хост) — из CACHE_NAME без сети, промах — в сеть.
   Только CACHE_NAME, не caches.match по всем кешам: он и есть атомарная
   версия (хеш манифеста), смесь версий модулей = белый экран. Таймаут-гонку
   «сеть или кеш, кто быстрее» сюда не добавлять по той же причине.
   `cache: 'no-store'` от страницы — всегда сеть: так ходит версия-поллинг
   (`/js/version.js?uc=…`, js/app.js), страховка от залипшей версии. */
async function codeResponse(request, cleanReq, dest) {
  if (!IS_DEV_HOST && request.cache !== 'no-store' && (await readCacheFirst())) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(cleanReq, { ignoreVary: true });
    if (cached) return cached;
  }
  return networkFirst(request, cleanReq, dest);
}

/* Cache a successful, non-private response without blocking the return. */
function maybeCache(response, cleanReq) {
  if (!response || response.status !== 200 || response.type === 'opaque') return;
  const cacheControl = response.headers.get('cache-control') || '';
  if (cacheControl.includes('no-store') || response.headers.has('set-cookie')) return;
  const clone = response.clone();
  caches.open(CACHE_NAME).then((cache) => cache.put(cleanReq, clone));
}

async function networkFirst(request, cleanReq, dest) {
  try {
    const response = await fetch(request);
    maybeCache(response, cleanReq);
    return response;
  } catch {
    const cached = await caches.match(cleanReq, { ignoreVary: true });
    if (cached) return cached;
    if (dest === 'document') {
      const fallback = await caches.match('/index.html', { ignoreVary: true });
      if (fallback) return fallback;
    }
    // Honest network failure — NOT a synthetic 408. A fake 408 made import()
    // fail hard with no retry; Response.error() surfaces the real condition.
    return Response.error();
  }
}

/* ── Media: cache-first, filled on first real playback ──
   A cache hit answers a ranged request with a 206 slice (rangeFromCached).
   Until 2026-12-14 it got the whole cached 200: a playing element coped (all
   184 KB sit in its buffer), but a paused `preload="metadata"` element never
   completed `currentTime = x` — no `seeked`, readyState stuck at 1 (measured
   14.12 in Chromium against the panda atlas, which seeks on loadedmetadata
   before play()). The same file over the network (206) seeks at once.
   Storing is the part that needs care: a media element asks with
   `Range: bytes=0-`, the server answers 206, and maybeCache() drops it
   (status !== 200). A 206 spanning the entire file is a complete body, so it
   is re-labelled 200 and stored under the range-free key; a genuinely partial
   response is left alone and the next full request warms the cache instead. */
async function mediaCacheFirst(request, cleanReq) {
  const cached = await caches.match(cleanReq, { ignoreVary: true });
  if (cached) return rangeFromCached(request, cached);
  try {
    const response = await fetch(request);
    cacheWholeMedia(response, cleanReq);
    return response;
  } catch {
    return Response.error();
  }
}

/* Single `bytes=a-b` / `bytes=a-` / `bytes=-n` range → 206 slice of the cached
   body. No Range header, multi-range or a malformed one → the whole 200, as
   before. Out of bounds → 416 with `bytes * /size`, per RFC 9110. */
async function rangeFromCached(request, cached) {
  const range = request.headers.get('range');
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) return cached;
  const body = await cached.blob();
  const size = body.size;
  let start;
  let end;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${size}` },
    });
  }
  const headers = new Headers(cached.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(body.slice(start, end + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers,
  });
}

function cacheWholeMedia(response, cleanReq) {
  if (!response || response.type === 'opaque') return;
  if (response.status === 200) {
    maybeCache(response, cleanReq);
    return;
  }
  if (response.status !== 206) return;
  const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '');
  if (!m || m[1] !== '0' || Number(m[2]) !== Number(m[3]) - 1) return;
  const clone = response.clone();
  clone
    .blob()
    .then((body) => {
      const headers = new Headers(clone.headers);
      headers.delete('content-range');
      headers.set('content-length', String(body.size));
      return caches
        .open(CACHE_NAME)
        .then((cache) =>
          cache.put(cleanReq, new Response(body, { status: 200, statusText: 'OK', headers }))
        );
    })
    .catch(() => {
      /* body already consumed or quota exceeded — stay uncached */
    });
}

async function cacheFirst(request, cleanReq) {
  const cached = await caches.match(cleanReq, { ignoreVary: true });
  if (cached) return cached;
  try {
    const response = await fetch(request);
    maybeCache(response, cleanReq);
    return response;
  } catch {
    return Response.error();
  }
}

/* ── Notifications — Background rest alarm ── */
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      if (list.length) return list[0].focus();
      return clients.openWindow('/');
    })
  );
});
