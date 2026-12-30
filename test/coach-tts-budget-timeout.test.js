// @ts-check
/**
 * Гард: POST /api/coach/tts ограничивает время ожидания апстрима через AbortSignal
 * и возвращает зарезервированный серверный бюджет при сетевом обрыве, таймауте,
 * битом JSON или пустом ответе без usageMetadata.
 *
 * Без try/catch и signal вокруг fetch(generativelanguage.googleapis.com):
 *   1. зависший сокет держал воркер бесконечно;
 *   2. любое сетевое исключение уходило в asyncHandler мимо budget.settle(0),
 *      навсегда сжигая резерв худшего случая в месячном потолке серверного ключа.
 */
import { describe, test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const SERVER_KEY = 'AIza' + 's'.repeat(35);
const savedEnv = {
  GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  SERVER_KEY_MONTHLY_CAP_USD: process.env.SERVER_KEY_MONTHLY_CAP_USD,
  COACH_TTS_TIMEOUT_MS: process.env.COACH_TTS_TIMEOUT_MS,
  KV_REST_API_URL: process.env.KV_REST_API_URL,
  KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
};

let server;
let baseUrl;
let geminiRef;
let realGeminiKey;
const realFetch = globalThis.fetch;

before(async () => {
  // Гарантируем in-memory счётчик бюджета с маленьким потолком, которого хватает
  // ровно на один параллельный резерв длинного TTS-запроса: если резерв утечёт,
  // следующий запрос немедленно упадёт в 429 BUDGET_EXHAUSTED.
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = SERVER_KEY;
  // Один запрос 900 симв. резервирует ~55 тыс. микродолларов (5400 out × $10/1M + вход).
  // Потолок $0.08 (80 тыс.) пропускает ровно один активный резерв; если первый не вернулся
  // через settle(0), второй запрос улетит в 110 тыс. > 80 тыс. и упадёт с 429 BUDGET_EXHAUSTED.
  process.env.SERVER_KEY_MONTHLY_CAP_USD = '0.08';

  const mod = await import('../lib/geminiClient.js');
  geminiRef = mod.gemini;
  realGeminiKey = geminiRef.apiKey;
  geminiRef.apiKey = SERVER_KEY;

  const { startServer } = await import('../server.js');
  server = await startServer(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  globalThis.fetch = realFetch;
  if (geminiRef) geminiRef.apiKey = realGeminiKey;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (server) await new Promise((resolve) => server.close(resolve));
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.COACH_TTS_TIMEOUT_MS;
});

let ipSeq = 1;
function postTts(body) {
  // Отдельный IP на каждый запрос, чтобы apiLimiter (20/мин) никогда не мешал проверке бюджета.
  const ip = `10.77.0.${ipSeq++}`;
  return realFetch(`${baseUrl}/api/coach/tts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/coach/tts — таймаут и возврат серверного бюджета', () => {
  const longText = 'Ж'.repeat(900); // резерв ~13.5 тыс. микродолларов при потолке 20 тыс.

  test('сетевой обрыв fetch возвращает резерв бюджета и не сливает сырой текст ошибки', async () => {
    let sawSignal = false;
    globalThis.fetch = async (url, init) => {
      const href = typeof url === 'string' ? url : url.url;
      if (!href.includes('generativelanguage.googleapis.com')) return realFetch(url, init);
      sawSignal = init?.signal instanceof AbortSignal;
      throw new Error('ECONNRESET secret-internal-host.googleapis.com');
    };

    // Два сбоя подряд превысили бы потолок $0.02 (2 × ~$0.0135 > $0.02), если бы
    // первый не вернул свой резерв через settle(0).
    const r1 = await postTts({ text: longText });
    assert.equal(r1.status, 502);
    const b1 = await r1.json();
    assert.equal(b1.code, 'UPSTREAM_ERROR');
    assert.doesNotMatch(JSON.stringify(b1), /secret-internal-host|ECONNRESET/, 'сырой текст ошибки провайдера утёк клиенту');
    assert.equal(sawSignal, true, 'в fetch не передан AbortSignal');

    const r2 = await postTts({ text: longText });
    assert.equal(r2.status, 502, 'второй запрос упёрся в 429 BUDGET_EXHAUSTED — резерв первого утёк');
  });

  test('зависший апстрим прерывается по COACH_TTS_TIMEOUT_MS с 504 AI_TIMEOUT и возвращает резерв', async () => {
    process.env.COACH_TTS_TIMEOUT_MS = '50';
    let abortedByServer = false;

    globalThis.fetch = async (url, init) => {
      const href = typeof url === 'string' ? url : url.url;
      if (!href.includes('generativelanguage.googleapis.com')) return realFetch(url, init);
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          abortedByServer = true;
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    };

    const res = await postTts({ text: longText });
    assert.equal(res.status, 504);
    const body = await res.json();
    assert.equal(body.code, 'AI_TIMEOUT');
    assert.equal(abortedByServer, true, 'таймаут не вызвал controller.abort() на запросе к Gemini');

    // Проверяем, что бюджет после таймаута полностью освобождён: следующий успешный вызов проходит.
    globalThis.fetch = async (url, init) => {
      const href = typeof url === 'string' ? url : url.url;
      if (!href.includes('generativelanguage.googleapis.com')) return realFetch(url, init);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { data: 'UklGRg==' } }] } }],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 50 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const okRes = await postTts({ text: longText });
    assert.equal(okRes.status, 200, 'после таймаута резерв не вернулся — живой запрос заблокирован');
    const okBody = await okRes.json();
    assert.equal(okBody.audioBase64, 'UklGRg==');
  });

  test('пустой ответ без аудио и без usageMetadata освобождает резерв, а не списывает максимум', async () => {
    globalThis.fetch = async (url, init) => {
      const href = typeof url === 'string' ? url : url.url;
      if (!href.includes('generativelanguage.googleapis.com')) return realFetch(url, init);
      return new Response(JSON.stringify({ candidates: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const r1 = await postTts({ text: longText });
    assert.equal(r1.status, 500);
    const r2 = await postTts({ text: longText });
    assert.equal(r2.status, 500, 'пустой ответ без usageMetadata оставил резерв висеть и выбил потолок');
  });

  test('разрыв клиента после полученного 200 с usageMetadata списывает фактический расход, а не обнуляет его', async () => {
    let resolveBody;
    globalThis.fetch = async (url, init) => {
      const href = typeof url === 'string' ? url : url.url;
      if (!href.includes('generativelanguage.googleapis.com')) return realFetch(url, init);
      // Имитируем ситуацию: Gemini уже сгенерировал и тарифицировал огромный ответ (~$0.075),
      // а клиент рвёт соединение ровно во время дочитывания JSON-тела.
      return {
        ok: true,
        status: 200,
        json: () =>
          new Promise((resolve) => {
            resolveBody = () =>
              resolve({
                candidates: [{ content: { parts: [{ inlineData: { data: 'UklGRg==' } }] } }],
                usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 7500 }, // ~$0.07505 из $0.08
              });
          }),
      };
    };

    const clientAbort = new AbortController();
    const inFlight = realFetch(`${baseUrl}/api/coach/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.77.0.${ipSeq++}` },
      signal: clientAbort.signal,
      body: JSON.stringify({ text: 'Жми!' }),
    }).catch(() => null);

    // Ждём пока сервер дойдёт до response.json(), затем рвём клиентский сокет и отдаём тарифицированный JSON.
    for (let i = 0; i < 40 && !resolveBody; i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(resolveBody, 'сервер не дошёл до чтения ответа апстрима');
    clientAbort.abort();
    await inFlight;
    await new Promise((r) => setTimeout(r, 20));
    resolveBody();
    await new Promise((r) => setTimeout(r, 30));

    // В бюджете $0.08 уже списано ~$0.07505 → новый запрос с резервом ~$0.055 обязан получить 429.
    const nextRes = await postTts({ text: longText });
    assert.equal(nextRes.status, 429, 'разрыв клиента после тарификации Google обнулил фактический расход (обход BUDGET-1)');
  });
});
