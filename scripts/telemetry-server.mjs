/* ════════════════════════════════════════════════════════
   telemetry-server.mjs — Mobile Field Testing helper
   Standalone static server + phone log collector.
   Usage:
     node scripts/telemetry-server.mjs          # localhost only
     node scripts/telemetry-server.mjs --lan    # expose to local network
   Never replaces server.js — debug tool only.
   ════════════════════════════════════════════════════════ */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync, execFile } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LAN = process.argv.includes('--lan');
const HOST = LAN ? '0.0.0.0' : '127.0.0.1';
// Fixed port for stable phone URLs (e.g. http://<host>.local:3000). Falls back
// to an OS-assigned ephemeral port when PORT is unset.
const PORT = Number(process.env.PORT) || 0;
const LOG_FILE = path.join(ROOT, 'telemetry.log');
const MAX_BODY = 64 * 1024;

/* Build identity of the tree this server actually serves. Field checks failed
   silently before: the LAN server kept serving an old worktree while a fix
   landed on another branch with the same VERSION string — the phone had no way
   to tell. Refreshed with a short TTL so a rebase/checkout under a
   long-running server shows up within seconds — but асинхронно: `git status`
   takes seconds on Windows worktrees and execSync per request would freeze the
   whole event loop (observed: /__build hung >10s and starved static files). */
const BUILD_TTL = 10_000;
let _build = null;
let _buildAt = 0;
let _refreshing = false;

function _git(args, cb) {
  execFile('git', args, { cwd: ROOT, encoding: 'utf8' }, (err, out) => cb(err ? null : String(out).trim()));
}

function refreshBuildInfo() {
  if (_refreshing) return;
  _refreshing = true;
  _git(['rev-parse', '--abbrev-ref', 'HEAD'], (branch) => {
    _git(['rev-parse', '--short', 'HEAD'], (hash) => {
      _git(['status', '--porcelain', '-uno'], (st) => {
        _build = {
          branch: branch || 'unknown',
          hash: hash || 'unknown',
          dirty: st !== null && st !== '',
          root: ROOT,
        };
        _buildAt = Date.now();
        _refreshing = false;
      });
    });
  });
}

/* Serves the last known value immediately; a stale one kicks off a background
   refresh (stale-while-revalidate). CLI startup seeds it synchronously so the
   banner and first request are already correct. */
function buildInfo() {
  if (!_build || Date.now() - _buildAt > BUILD_TTL) refreshBuildInfo();
  return _build || { branch: 'unknown', hash: 'pending', dirty: false, root: ROOT };
}

function seedBuildInfoSync() {
  try {
    const run = (cmd) => execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    _build = {
      branch: run('git rev-parse --abbrev-ref HEAD'),
      hash: run('git rev-parse --short HEAD'),
      dirty: run('git status --porcelain -uno') !== '',
      root: ROOT,
    };
    _buildAt = Date.now();
  } catch { /* non-git checkout — endpoint reports unknown */ }
}

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.riv': 'application/octet-stream',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
};

// PERIM-2: field server (--lan on gym Wi-Fi) must enforce the exact same
// static allowlist as server.js / vercel.json includeFiles, never serving
// /.env, /server.js, /routes/*, /lib/*, or /telemetry.log over LAN.
const STATIC_DIR_ROOTS = new Map(
  ['css', 'js', 'icons', 'fonts', 'assets', 'legal'].map((dir) => [dir, path.join(ROOT, dir)]),
);
const ROOT_FILES = new Map([
  ['/', path.join(ROOT, 'index.html')],
  ['/index.html', path.join(ROOT, 'index.html')],
  ['/manifest.json', path.join(ROOT, 'manifest.json')],
  ['/sw.js', path.join(ROOT, 'sw.js')],
  ['/exercises-library.json', path.join(ROOT, 'exercises-library.json')],
]);

export function resolveTelemetryStaticPath(rawUrl) {
  const urlStr = typeof rawUrl === 'string' && rawUrl.length > 0 ? rawUrl : '/';
  const queryIdx = urlStr.indexOf('?');
  const rawPathname = queryIdx === -1 ? urlStr : urlStr.slice(0, queryIdx);
  if (!rawPathname.startsWith('/')) {
    return { status: 400, filePath: null };
  }
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return { status: 400, filePath: null };
  }
  if (decoded.includes('\0') || !decoded.startsWith('/')) {
    return { status: 400, filePath: null };
  }
  const cleanPath = decoded.replace(/\\/g, '/');
  const rootFile = ROOT_FILES.get(cleanPath);
  if (rootFile) {
    return { status: 200, filePath: rootFile };
  }
  const secondSlash = cleanPath.indexOf('/', 1);
  if (secondSlash === -1) {
    return { status: 403, filePath: null };
  }
  const topDir = cleanPath.slice(1, secondSlash);
  const subRel = cleanPath.slice(secondSlash + 1);
  const dirRoot = STATIC_DIR_ROOTS.get(topDir);
  if (!dirRoot || !subRel || subRel.includes(':')) {
    return { status: 403, filePath: null };
  }
  const candidate = path.resolve(dirRoot, subRel);
  if (!candidate.startsWith(dirRoot + path.sep)) {
    return { status: 403, filePath: null };
  }
  const relSegments = candidate.slice(dirRoot.length + 1).split(path.sep);
  if (relSegments.some((seg) => !seg || seg.startsWith('.'))) {
    return { status: 403, filePath: null };
  }
  return { status: 200, filePath: candidate };
}

export function createTelemetryServer({ lan = LAN } = {}) {
  return http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', lan ? '*' : 'http://localhost');
    res.setHeader('Access-Control-Allow-Methods', 'OPTIONS, POST, GET, HEAD');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    // Field stand must never serve stale bytes: without validators the browser
    // heuristically caches JS/CSS and a «fixed» build keeps running old code on
    // the phone — the exact failure mode this server exists to prevent.
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = req.url || '/';
    const qIdx = reqUrl.indexOf('?');
    const pathname = qIdx === -1 ? reqUrl : reqUrl.slice(0, qIdx);

    if (pathname === '/api/telemetry' && req.method === 'POST') {
      let body = '';
      let byteLen = 0;
      let aborted = false;
      req.on('data', (chunk) => {
        if (aborted) return;
        byteLen += Buffer.byteLength(chunk);
        if (byteLen > MAX_BODY) {
          aborted = true;
          res.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' });
          res.end('Payload Too Large');
          req.destroy();
          return;
        }
        body += chunk.toString();
      });
      req.on('end', () => {
        if (aborted) return;
        try {
          const data = JSON.parse(body);
          const level = String(data.level).slice(0, 16).replace(/[^\w-]/g, '');
          const message = String(data.message).slice(0, 2000).replace(/[\r\n]/g, ' ');
          fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] [${level}] ${message}\n`);
          console.log(`[PHONE] ${level}: ${message}`);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } catch {
          res.writeHead(400);
          res.end();
        }
      });
      return;
    }

    if (pathname === '/__build' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(buildInfo()));
      return;
    }

    if (pathname === '/api/ai-status' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ gemini: false, anthropic: false }));
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const resolved = resolveTelemetryStaticPath(reqUrl);
    if (resolved.status !== 200 || !resolved.filePath) {
      res.writeHead(resolved.status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(resolved.status === 400 ? 'Bad Request' : 'Forbidden');
      return;
    }

    const filePath = resolved.filePath;
    const extname = String(path.extname(filePath)).toLowerCase();
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
      if (error) {
        const notFound = error.code === 'ENOENT' || error.code === 'EISDIR';
        res.writeHead(notFound ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(notFound ? 'Not found' : 'Server error');
      } else {
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(req.method === 'HEAD' ? undefined : content);
      }
    });
  });
}

export function startTelemetryServer(port = 0, host = '127.0.0.1', opts = {}) {
  const srv = createTelemetryServer(opts);
  return new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(port, host, () => resolve(srv));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seedBuildInfoSync();
  const server = createTelemetryServer({ lan: LAN });
  server.listen(PORT, HOST, () => {
    const { port } = server.address();
    const b = buildInfo();
    console.log('\n==============================================');
    console.log('Athlete Pro Telemetry Server (field testing)');
    console.log(`   Build:   ${b.branch}@${b.hash}${b.dirty ? ' (dirty)' : ''}`);
    console.log(`   Root:    ${b.root}`);
    console.log(`   Local:   http://localhost:${port}`);
    if (LAN) {
      import('os').then((os) => {
        const interfaces = os.networkInterfaces();
        let localIp = '127.0.0.1';
        for (const name of Object.keys(interfaces)) {
          for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) localIp = iface.address;
          }
        }
        console.log(`   Network: http://${localIp}:${port}`);
        console.log('   Logs:    telemetry.log');
        console.log('==============================================\n');
      });
    } else {
      console.log('   (localhost only — pass --lan for phone testing)');
      console.log('==============================================\n');
    }
  });
}
