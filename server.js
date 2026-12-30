'use strict';
import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { correlationMiddleware, logWarn } from './lib/logger.js';
import { sharedRateLimitStore } from './lib/rateLimitStore.js';

import coachRouter from './routes/coach.js';
import integrationsRouter from './routes/integrations.js';
import { errorMiddleware } from './lib/errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// Trust the first proxy hop (Vercel/Nginx) so express-rate-limit keys on the
// real client IP from X-Forwarded-For, not the shared balancer IP.
app.set('trust proxy', 1);

// ── Security headers
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"], // только компиляция wasm (Rive-панда), JS eval закрыт
      scriptSrcAttr: ["'none'"], // CSP Phase 2: all inline on* migrated to event-delegation (js/events.js)
      styleSrc: ["'self'", "'unsafe-inline'"], // fonts self-hosted in /fonts — no Google origins
      imgSrc: ["'self'", "data:", "blob:", "https://*.supabase.co"],
      // PERIM-2: ИИ ходит только через свой бэкенд (/api/coach), Firebase в js/ нет.
      // Anthropic/Google/Firebase здесь были готовым каналом вывода BYOK-ключа при XSS.
      connectSrc: ["'self'", "https://*.supabase.co"],
      fontSrc: ["'self'"],
      workerSrc: ["'self'"],
      mediaSrc: ["'self'", "blob:"],
      objectSrc: ["'none'"],
      formAction: ["'self'"], // AUD-C02: внедрённая <form> не уводит ввод на чужой origin
      // Required for http:// LAN access from the phone: helmet's default
      // upgrade-insecure-requests forces https on subresources and breaks
      // every asset load on http://192.168.x.x:3001.
      upgradeInsecureRequests: null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));

// ── gzip/brotli compression for all text responses, кроме SSE.
// zlib копит кадры до закрытия потока: text/event-stream (стрим /api/coach)
// приходил в браузер одним куском в конце генерации, heartbeat `: ping` — там же
// (CORE-3). Filter смотрит Content-Type, который маршрут ставит до первой записи.
app.use(compression({
  filter: (req, res) =>
    /^text\/event-stream/i.test(String(res.getHeader('Content-Type') || ''))
      ? false
      : compression.filter(req, res),
}));

// Handle favicon.ico explicitly. Отдавал PNG под именем .ico, пока настоящего
// .ico в репо не было; теперь есть — отдаём его.
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(__dirname, 'icons', 'favicon.ico')));

// ── Global API Rate Limiter
const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  // CORE-2: общее хранилище, если задано (KV/Upstash) — иначе дефолтный
  // MemoryStore express-rate-limit (лимит одного инстанса, не пользователя).
  store: sharedRateLimitStore('rl:global:'),
  handler: (req, res) => res.status(429).json({ error: 'Too many requests, please try again later.' })
});

// ── Strict CORS
const allowedOrigins = process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : ['http://localhost:3001', 'http://127.0.0.1:3001', 'http://localhost:3000', 'http://127.0.0.1:3000'];
app.use(cors({
  origin: function(origin, callback) {
    // Same-origin module scripts DO send an Origin header — throwing here
    // turns every asset into a 500 on any non-whitelisted host/port
    // (LAN phone testing, alt ports). callback(null, false) simply omits
    // CORS headers: same-origin keeps working, foreign origins are blocked
    // by the browser itself.
    callback(null, !origin || allowedOrigins.includes(origin));
  },
  credentials: true
}));

app.use(correlationMiddleware);
app.use(express.json({ limit: '100kb' }));
app.use('/api/', globalApiLimiter);

// ── API Routes (Prioritized)
app.use('/api/coach', coachRouter);
app.use('/api', integrationsRouter);

app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    logWarn(req, 'json_parse_error', 'Invalid JSON body', { type: err.type });
    return res.status(400).json({
      error: 'Invalid JSON body',
      requestId: req.correlationId,
    });
  }
  next(err);
});

// Media keeps a real cache policy. The blanket `etag:false` below targets
// CODE, where a byte-size-identical edit is routine ('1.24.1' → '1.25.4') and
// makes the mtime+size ETag lie. Binaries don't change size in place, so their
// ETag stays honest — keep it, paired with a short max-age. Without this mount
// media falls through to the default `public, max-age=0` with no validator,
// i.e. panda-voice.mp4 (327 KB) is re-downloaded in full on every HTTP-cache
// miss instead of answering 304. Staleness is bounded by max-age; the SW busts
// its own copy via CACHE_NAME.
app.use('/assets', express.static(path.join(__dirname, 'assets'), {
  etag: true,
  lastModified: false,
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  },
}));

const STATIC_OPTS = {
  // Vercel normalizes bundled-file mtimes to a constant (Oct 2018), so
  // Last-Modified lies and the mtime+size weak ETag COLLIDES across releases
  // for any file whose byte size didn't change (version.js is always 35 B:
  // '1.24.1' → '1.25.4'). A returning client revalidates → 304 → runs stale
  // code forever (field case: phone stuck on 1.24.1 while prod served 1.25.4).
  // No validators + no-cache ⇒ the browser must fetch the full fresh body.
  etag: false,
  lastModified: false,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store');
    } else if (filePath.endsWith('.js') || filePath.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (filePath.endsWith('.woff2')) {
      // Self-hosted fonts never change in place (renamed if replaced)
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  },
};

// PERIM-2: статика по allowlist, не express.static(__dirname). Рядом с server.js
// лежит бандл функции Vercel (routes/, lib/, package.json), локально — весь репо:
// прод отдавал исходники бэкенда с системными промптами по прямой ссылке.
// Список = includeFiles из vercel.json (сверяет test/perimeter-guard.test.js).
// Каталог монтируется со СВОИМ корнем: фильтр по первому сегменту перед общим
// static обходится путём /js/../server.js (send нормализует его внутри корня),
// а у корня-каталога `..` упирается в 403.
for (const dir of ['css', 'js', 'icons', 'fonts', 'legal']) {
  app.use(`/${dir}`, express.static(path.join(__dirname, dir), STATIC_OPTS));
}
// Файлы корня — только по точному пути: шелл, sw.js (scope требует корня),
// manifest и библиотека упражнений, которую клиент тянет сам.
const ROOT_FILES = new Set(['/', '/index.html', '/manifest.json', '/sw.js', '/exercises-library.json']);
const rootStatic = express.static(__dirname, STATIC_OPTS);
app.use((req, res, next) => (ROOT_FILES.has(req.path) ? rootStatic(req, res, next) : next()));

// PERF-3: Explicit robots.txt endpoint to avoid SPA fallback returning index.html
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /api/\n');
});

// SPA deep-link fallback: any non-API GET that didn't match a static file
// returns index.html so direct URLs / client-side nav resolve. Sits after
// express.static (real files win) and before the error middleware. On Vercel
// every request is routed to this function, so this also serves the app shell.
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  // /_vercel/* принадлежит платформе (Web Analytics для js/usage.js). Если
  // запрос дошёл сюда — эндпоинта нет: локальный запуск или Web Analytics не
  // включена в проекте. Отдать шелл нельзя: <script src> получил бы 200
  // text/html и упал синтаксической ошибкой вместо тихого script.onerror.
  if (req.path.startsWith('/_vercel/')) return res.sendStatus(404);
  // Same anti-stale rules as the static route: the app shell must never be
  // cached (no-store) and must not carry Vercel's lying mtime validator.
  res.sendFile(path.join(__dirname, 'index.html'), {
    etag: false,
    lastModified: false,
    headers: { 'Cache-Control': 'no-store' },
  });
});

// ── Global Error Handling
app.use(errorMiddleware);

/**
 * Port resolution (keeps your phone testing and Claude's preview on separate
 * ports so they never collide):
 *   PORT env  →  `--port=N` / `--port N` CLI arg  →  3000 (default).
 * Your `npm run dev` (localhost) / `npm run dev:lan` (phone) → 3000. Claude's
 * preview launches with `--port=3001`.
 */
function resolvePort() {
  if (process.env.PORT) return Number(process.env.PORT);
  const i = process.argv.findIndex(a => a === '--port' || a.startsWith('--port='));
  if (i !== -1) {
    const v = process.argv[i].includes('=') ? process.argv[i].split('=')[1] : process.argv[i + 1];
    if (v && !Number.isNaN(Number(v))) return Number(v);
  }
  return 3000;
}

/**
 * Localhost по умолчанию, в LAN — только по явной просьбе: `npm run dev:lan`
 * (--lan) или HOST=0.0.0.0. Так задумано в 53e674c; f9a7277 зашил 0.0.0.0 и
 * перестал читать флаг — любой `npm run dev` светил весь API с живыми ключами
 * в Wi-Fi, а dev:lan был плацебо (PERIM-2).
 */
export function resolveHost(env = process.env, argv = process.argv) {
  return env.HOST || (argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1');
}

export function startServer(port = resolvePort()) {
  const host = resolveHost();
  return new Promise((resolve) => {
    const server = app.listen(port, host, () => {
      const p = server.address().port;
      if (port !== 0) console.log(`\n  Athlete Pro  →  http://localhost:${p}\n`);
      if (host === '0.0.0.0') {
        import('node:os').then((os) => {
          for (const ifaces of Object.values(os.networkInterfaces())) {
            for (const iface of ifaces || []) {
              if (iface.family === 'IPv4' && !iface.internal) {
                console.log(`  LAN (phone)  →  http://${iface.address}:${p}\n`);
              }
            }
          }
        });
      }
      resolve(server);
    });
  });
}

// Node.js ESM equivalent of require.main === module
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer();
}

export default app;
