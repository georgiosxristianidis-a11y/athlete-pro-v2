/**
 * CLOUD-3: Supabase SDK обновляет токен сам (`autoRefreshToken`: таймер, старт,
 * возврат на вкладку) и делает это мимо барьера `cloud` в js/sync.js. Барьер для
 * этого пути — `fetch`, переданный в `createClient`.
 *
 * Тест гоняет настоящий вендорный SDK с протухшей сессией, а не заглушку: вопрос
 * «дошёл ли запрос до сети» задаётся глобальному `fetch`.
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import 'fake-indexeddb/auto';

const _ls = new Map();
globalThis.localStorage = /** @type {*} */ ({
  getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: (k) => _ls.delete(k),
  clear: () => _ls.clear(),
});
// Без window и document SDK считает, что он не в браузере: сессию в localStorage не
// читает, обновлять ему нечего — и тест на airgap зеленеет впустую.
globalThis.window = /** @type {*} */ ({
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
  location: { href: 'http://localhost/', origin: 'http://localhost' },
});
globalThis.document = /** @type {*} */ ({ visibilityState: 'visible' });
globalThis.BroadcastChannel = /** @type {*} */ (undefined); // держал бы процесс живым

const { createCloudClient } = await import('../js/supabase.js');
const { getPrivacyMode, setPrivacyMode } = await import('../js/privacy.store.js');

const SDK_URL = new URL('../js/vendor/supabase.umd.js', import.meta.url);
vm.runInThisContext(fs.readFileSync(SDK_URL, 'utf8') + '\nglobalThis.__sdk = supabase;');
const sdk = globalThis.__sdk;

const URL_ = 'https://project-under-test.supabase.co';
const SESSION_KEY = 'sb-project-under-test-auth-token';
const user = { id: 'u-1', aud: 'authenticated' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (exp) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp })}.c2ln`;
const now = () => Math.floor(Date.now() / 1000);
const session = (exp, refresh) => ({
  access_token: jwt(exp),
  refresh_token: refresh,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: exp,
  user,
});

const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;
/** @type {{ url: string, auth: string | null }[]} */
let sent = [];
/** @type {any[]} */
let clients = [];

/** Клиент с протухшей сессией: SDK обязан захотеть обновить токен сам. */
function client() {
  const c = createCloudClient(sdk, URL_, 'anon-key');
  clients.push(c);
  return c;
}

beforeEach(() => {
  _ls.clear();
  _ls.set(SESSION_KEY, JSON.stringify(session(now() - 60, 'old-refresh')));
  sent = [];
  // Закрытый запрос SDK повторяет с паузами до 30 с: паузы сжаты, повторы остаются все.
  globalThis.setTimeout = /** @type {*} */ ((fn, _ms, ...args) => realSetTimeout(fn, 1, ...args));
  globalThis.fetch = /** @type {*} */ (
    async (url, init) => {
      sent.push({ url: String(url), auth: new Headers(init?.headers).get('Authorization') });
      const body = String(url).includes('/token') ? session(now() + 3600, 'new-refresh') : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  );
});

afterEach(async () => {
  for (const c of clients) await c.auth.stopAutoRefresh();
  clients = [];
  globalThis.fetch = realFetch;
  globalThis.setTimeout = realSetTimeout;
  await setPrivacyMode('airgap');
});

const refreshes = () => sent.filter((r) => r.url.includes('/auth/v1/token')).length;
const pause = (ms) => new Promise((r) => realSetTimeout(r, ms));

describe('CLOUD-3: собственный таймер SDK упирается в airgap', () => {
  test('airgap: автообновление токена не доходит до сети, сессия цела', async () => {
    assert.equal(getPrivacyMode(), 'airgap');
    client();
    await pause(600); // старт, тик и все внутренние повторы SDK
    assert.deepEqual(
      sent,
      [],
      'SDK сходил в Supabase в airgap: ' + sent.map((r) => r.url).join(', ')
    );
    assert.equal(
      JSON.parse(_ls.get(SESSION_KEY)).refresh_token,
      'old-refresh',
      'закрытая дверь разлогинила: SDK принял её за отказ сервера'
    );
  });

  test('контроль: в cloud SDK обновляет токен сам, без единого вызова из приложения', async () => {
    await setPrivacyMode('cloud');
    client();
    for (let i = 0; i < 100 && !refreshes(); i++) await pause(20);
    assert.ok(refreshes() > 0, 'автообновления нет — тест выше зеленеет впустую');
  });

  test('режим спрашивается на каждом запросе: cloud → airgap закрывает живого клиента', async () => {
    await setPrivacyMode('cloud');
    const c = client();
    await c.from('workouts').select('*');
    assert.ok(
      sent.some((r) => r.url.includes('/rest/v1/workouts')),
      'контроль: запрос данных в cloud обязан уйти'
    );
    await setPrivacyMode('airgap');
    sent = [];
    await c.auth.refreshSession();
    const { error } = await c.from('workouts').select('*');
    assert.deepEqual(sent, []);
    assert.ok(error, 'закрытый запрос выглядит успешным');
  });

  test('anon: Authorization не срезан — иначе RLS вернёт пустоту', async () => {
    await setPrivacyMode('anon');
    const c = client();
    await c.from('workouts').select('*');
    const rest = sent.find((r) => r.url.includes('/rest/v1/'));
    assert.match(rest?.auth ?? '', /^Bearer ey/);
  });
});

test('в js/supabase.js клиент создаётся в одном месте, с барьером', () => {
  const src = fs
    .readFileSync(new URL('../js/supabase.js', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.equal(
    src.match(/\.createClient\(/g)?.length,
    1,
    'второй createClient — второй выход наружу'
  );
  assert.match(src, /createCloudClient\(await loadSupabaseSdk\(\)/);
});
