'use strict';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { AIOrchestrator } from '../lib/aiOrchestrator.js';
import { logInfo, logWarn } from '../lib/logger.js';
import { asyncHandler, publicError } from '../lib/errors.js';
import { stripSecrets } from '../js/shared/sync-secrets.js';
import { DEFAULT_AI_ENGINE, keyLooksValid } from '../js/shared/ai-engine.js';
import { SNAPSHOT_VERSION, DOORS, LIMITS, CAPS } from '../js/shared/coach-snapshot.js';
import { sharedRateLimitStore } from '../lib/rateLimitStore.js';
import {
  reserveServerSpend, byteTokens, OUT_TOKENS, TTS_MODEL, TTS_OUT_TOKENS_PER_CHAR, priceFor, usageMicros,
} from '../lib/serverKeyBudget.js';
import { z } from 'zod';

const router = express.Router();

// ── Rate limiters ────────────────────────────────────────────────────────────
// CORE-2: свой store на каждый лимитер — иначе разные маршруты делят один
// счётчик в общем хранилище. undefined → дефолтный MemoryStore.
const _limitOpts = {
  windowMs: 60 * 1000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) =>
    res.status(429).json({ error: 'Too many requests — please slow down.', requestId: req.correlationId }),
};
const coachLimiter = rateLimit({ ..._limitOpts, max: 10, store: sharedRateLimitStore('rl:coach:') });
const apiLimiter   = rateLimit({ ..._limitOpts, max: 20, store: sharedRateLimitStore('rl:api:') });

/**
 * BYOK, не похожий на ключ, до провайдера не доезжает. Сервер предпочитает
 * `customKey` ключу окружения, поэтому половина строки в поле настроек
 * превращала рабочий запрос в 400 API_KEY_INVALID — так недельный отчёт и
 * падал в поле. Клиент отсекает это же в `aiAuth()`, но гейт на форму обязан
 * стоять с обеих сторон: в маршруты ходят и мимо интерфейса.
 * @param {string} engine
 * @param {string|null|undefined} customKey
 * @returns {string|undefined}
 */
function _safeCustomKey(engine, customKey) {
  return customKey && keyLooksValid(engine, customKey) ? customKey : undefined;
}

const generatePlanSchema = z.object({
  workoutHistory: z.array(z.any()).optional().default([]),
  oneRMs: z.array(z.any()).optional().default([]),
  goals: z.string().optional().default('strength'),
  experience: z.string().optional().default('intermediate'),
  engine: z.enum(['gemini', 'anthropic']).optional().default(DEFAULT_AI_ENGINE)
});

/* ── POST /generate-plan ── */
router.post('/generate-plan', apiLimiter, asyncHandler(async (req, res) => {
  const parseResult = generatePlanSchema.safeParse(req.body);
  if (!parseResult.success) return res.status(400).json({ error: 'Invalid input schema', details: parseResult.error.issues });
  
  const {
    workoutHistory,
    oneRMs,
    goals,
    experience,
    engine
  } = parseResult.data;

  logInfo(req, 'plan_generation_started', `Generating plan for ${goals}`);

  const DEFAULT_PLAN = {
    push: [{ name: 'Bench Press', sets: 4, reps: 8, weight: 80, notes: '' }],
    pull: [{ name: 'Deadlift', sets: 4, reps: 5, weight: 120, notes: '' }],
    legs: [{ name: 'Squat', sets: 4, reps: 6, weight: 100, notes: '' }]
  };

  const system = _buildPlanGenerationPrompt(workoutHistory, oneRMs, goals, experience);
  const prompt = 'Generate a highly personalized 3-day PPL rotation. Return JSON only.';
  // BUDGET-1: маршрут без BYOK — всегда серверный ключ. Потолок исчерпан — план по умолчанию.
  const budget = await reserveServerSpend(req, {
    engine, inTokens: byteTokens(system, prompt), outTokens: OUT_TOKENS.json,
  });
  if (!budget.ok) {
    return res.json({ success: true, plan: DEFAULT_PLAN, generated: true, note: 'Default plan — AI unavailable' });
  }
  let content;
  try {
    content = await AIOrchestrator.generateJSON({
      system,
      prompt,
      engine
    }, req, res);
  } catch (err) {
    // Offline-first contract: degrade to default plan instead of erroring
    logWarn(req, 'plan_generation_fallback', err.message, { code: err.code });
    return res.json({
      success: true,
      plan: DEFAULT_PLAN,
      generated: true,
      note: 'Default plan — AI unavailable'
    });
  }

  const plan = _parseGeneratedPlan(content, DEFAULT_PLAN);
  res.json({ success: true, plan, generated: true, aiNotes: content });
}));

const COACH_MAX_MESSAGES = 40;
const COACH_MAX_CONTENT_LEN = 12000;
// Idle keep-alive: proxies (nginx/Vercel) drop silent connections while the model thinks.
const SSE_HEARTBEAT_MS = Number(process.env.COACH_SSE_HEARTBEAT_MS) || 15000;

const coachMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(COACH_MAX_CONTENT_LEN),
});

/* CORE-4: модель получает снимок движков, а не сырые записи БД. Схема — второй
   рубеж после сборщика (`js/shared/coach-snapshot.js`): ключи вне списка
   срезаются zod'ом, значения за потолками CAPS — 400. Состав ключей сверяет с
   `SNAPSHOT_KEYS` `test/coach-snapshot.test.js`. */
const _pct = z.number().min(0).max(100).nullable();
const _text = (n) => z.string().max(n);
const _prof = (n) => z.string().max(n).nullable();
const _int = (hi) => z.number().int().min(0).max(hi).nullable();

export const coachSnapshotSchema = z.object({
  v: z.literal(SNAPSHOT_VERSION),
  lang: z.enum(['ru', 'en', 'el']),
  door: z.enum(DOORS),
  readiness: z.object({
    index: _pct,
    confidence: z.enum(['none', 'low', 'ok']),
    parts: z.object({ acwr: _pct, recovery: _pct, monotony: _pct, trend: _pct }),
  }),
  cns: z.number().min(0).max(100),
  fatigue: z.record(_text(CAPS.shortText), z.number().min(0).max(100))
    .refine((o) => Object.keys(o).length <= CAPS.muscles),
  insights: z.array(z.object({
    kind: _text(CAPS.kind), title: _text(CAPS.insightTitle), body: _text(CAPS.insightBody),
  })).max(LIMITS.insights),
  e1rm: z.array(z.object({
    exercise: _text(CAPS.exercise),
    kg: z.number().min(0).max(CAPS.kg),
    shift4w: z.number().min(-CAPS.kg).max(CAPS.kg).nullable(),
  })).max(LIMITS.e1rm),
  sessions: z.array(z.object({
    type: _text(CAPS.kind),
    hoursAgo: z.number().min(0).max(CAPS.hours),
    tonnageKg: z.number().min(0).max(CAPS.tonnageKg),
    durationMin: z.number().min(0).max(CAPS.minutes),
    exercises: z.array(z.object({
      name: _text(CAPS.exercise), sets: z.number().int().min(0).max(CAPS.setsPerExercise),
    })).max(LIMITS.exercisesPerSession),
  })).max(LIMITS.sessions),
  profile: z.object({
    name: _prof(CAPS.name),
    age: _int(CAPS.age),
    // PRIV-2: только в «Анониме»; старый клиент ключа не шлёт.
    ageRange: _prof(CAPS.shortText).optional(),
    sex: z.enum(['m', 'f']).nullable(),
    goal: _prof(CAPS.shortText),
    equipment: _prof(CAPS.shortText),
    experienceYears: _int(CAPS.years),
    injuries: z.array(_text(CAPS.injury)).max(CAPS.injuries).nullable(),
    limitationsText: _prof(CAPS.limitations),
    mode: _prof(CAPS.shortText),
    timeMin: _int(CAPS.timeMin),
  }),
});

export const coachSchema = z.object({
  snapshot: coachSnapshotSchema.optional(),
  messages: z.array(coachMessageSchema).min(1).max(COACH_MAX_MESSAGES),
  images: z.array(z.any()).optional().default([]),
  engine: z.enum(['gemini', 'anthropic']).optional().default(DEFAULT_AI_ENGINE),
  customKey: z.string().optional(),
  tone: z.coerce.number().min(0).max(100).optional().default(50)
});

/* ── POST / (Main Coach SSE) ── */
router.post('/', coachLimiter, asyncHandler(async (req, res) => {
  const parseResult = coachSchema.safeParse(req.body);
  if (!parseResult.success) return res.status(400).json({ error: 'Invalid input schema', details: parseResult.error.issues });

  let {
    snapshot,
    messages,
    images,
    engine,
    customKey,
    tone
  } = parseResult.data;

  // Профиль в промпт идёт только внутри снимка — белый список в схеме, сырой
  // объект стора до промпта не доезжает (CORE-1/CORE-4).
  customKey = _safeCustomKey(engine, customKey);

  // Final sanitization to prevent Gemini 400 errors
  if (!Array.isArray(images)) images = [];

  if (!Array.isArray(messages) || !messages.length) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  const system = _buildSystemPrompt(snapshot, tone);

  // BUDGET-1: резерв до заголовков SSE — отказ уходит чистым JSON.
  const budget = await reserveServerSpend(req, {
    engine, customKey, inTokens: byteTokens(system, messages, images), outTokens: OUT_TOKENS.stream,
  });
  if (!budget.ok) {
    return res.status(budget.status).json({ error: budget.error, code: budget.code, requestId: req.correlationId });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // disable proxy buffering so chunks flush immediately

  // Track client disconnect so we never write to a dead socket.
  let clientGone = false;
  res.on('close', () => { clientGone = true; });
  const canWrite = () => !clientGone && !res.writableEnded;

  const heartbeat = setInterval(() => {
    if (canWrite()) res.write(': ping\n\n');
  }, SSE_HEARTBEAT_MS);

  try {
    await AIOrchestrator.streamResponse({
      system,
      messages,
      images,
      engine,
      customKey,
      onChunk: (text) => { if (canWrite()) res.write(`data: ${JSON.stringify({ text })}\n\n`); }
    }, req, res);

    if (canWrite()) res.write('data: [DONE]\n\n');
  } catch (err) {
    if (res.headersSent) {
      // Mid-stream failure: headers already flushed, so a JSON error is impossible.
      // Emit a structured SSE error frame the client can render instead of a silent drop.
      logWarn(req, 'coach_stream_failed', err.message, { code: err.code });
      if (canWrite()) {
        res.write(`data: ${JSON.stringify({ error: publicError(err), code: err.code || 'STREAM_ERROR' })}\n\n`);
      }
    } else {
      // Failed before the first byte (e.g. missing API key): drop the staged stream
      // headers so errorMiddleware can respond as clean application/json.
      res.removeHeader('Content-Type');
      res.removeHeader('X-Accel-Buffering');
      throw err;
    }
  } finally {
    clearInterval(heartbeat);
    // Only close here in streaming mode; the rethrow path leaves the response
    // open so errorMiddleware can still send a JSON error (e.g. missing API key).
    if (res.headersSent && !res.writableEnded) res.end();
  }
}));

/* `nullish`, а не `optional`: BYOK-ключ живёт в IndexedDB, где «не сохранён» —
   это null, и он доезжает в теле запроса. При `optional()` такой запрос падал
   400-м на входе, так и не дав серверу взять собственный ключ из окружения —
   озвучка молчала у всех, кто не завёл свой ключ Gemini. */
// CORE-2: без .max() озвучка каждого символа — второй платный вызов после
// текстового ответа, ничем не ограниченный по длине (auto-speech ON читает
// целиком, произвольно длинный ответ модели).
const TTS_MAX_TEXT_LEN = 2000;
const DEFAULT_TTS_TIMEOUT_MS = 30_000;

function _ttsTimeoutMs() {
  const raw = Number(process.env.COACH_TTS_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TTS_TIMEOUT_MS;
}

export const ttsSchema = z.object({
  text: z.string().min(1, 'text is required').max(TTS_MAX_TEXT_LEN),
  customKey: z.string().nullish()
});

/* ── POST /tts (Gemini 2.5 Flash Preview TTS) ── */
router.post('/tts', apiLimiter, asyncHandler(async (req, res) => {
  const parseResult = ttsSchema.safeParse(req.body);
  if (!parseResult.success) return res.status(400).json({ error: 'Invalid input schema', details: parseResult.error.issues });

  const { text, customKey } = parseResult.data;

  const { gemini } = await import('../lib/geminiClient.js');
  // TTS прибит к Gemini, поэтому и форма ключа проверяется по нему.
  const byok = _safeCustomKey('gemini', customKey);
  const apiKey = byok || gemini.apiKey;

  if (!apiKey || apiKey === 'dummy-key') {
    return res.status(500).json({ error: 'GOOGLE_GENERATIVE_AI_API_KEY is not configured.' });
  }

  const ttsPrompt = `Скажи мотивирующим и суровым голосом тренера: ${text}`;
  // BUDGET-1: резерв по оценке сверху, после ответа — досчёт по usageMetadata.
  const budget = await reserveServerSpend(req, {
    engine: 'gemini', customKey: byok, model: TTS_MODEL,
    inTokens: byteTokens(ttsPrompt), outTokens: text.length * TTS_OUT_TOKENS_PER_CHAR,
  });
  if (!budget.ok) {
    return res.status(budget.status).json({ error: budget.error, code: budget.code, requestId: req.correlationId });
  }

  const controller = new AbortController();
  const timeoutMs = _ttsTimeoutMs();
  let timedOut = false;
  let clientGone = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  res.on('close', () => {
    if (!res.writableEnded) {
      clientGone = true;
      controller.abort();
    }
  });

  let response;
  let result;
  try {
    // CORE-2: ключ в заголовке, не в query — тот же паттерн, что уже верно
    // делает /verify-key. URL с ?key= оседает в логах прокси/сервера открытым текстом.
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: ttsPrompt }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Fenrir" } } }
        },
        model: TTS_MODEL
      })
    });

    if (!response.ok) {
      // Отказ провайдера не тарифицируется — резерв возвращается целиком.
      await budget.settle(0);
      const errText = await response.text().catch(() => '');
      logWarn(req, 'tts_failed', `TTS API error: ${errText}`);
      if (clientGone) return;
      return res.status(response.status).json({ error: 'TTS Generation failed' });
    }

    result = await response.json();
  } catch (err) {
    // Сетевой обрыв, таймаут или битый JSON от апстрима не должны оставлять
    // висящий резерв в месячном счётчике серверного ключа.
    await budget.settle(0);
    if (clientGone) return;
    if (timedOut) {
      logWarn(req, 'tts_timeout', `TTS timed out after ${timeoutMs}ms`);
      return res.status(504).json({ error: 'TTS request timed out', code: 'AI_TIMEOUT', requestId: req.correlationId });
    }
    logWarn(req, 'tts_network_error', err?.message || String(err));
    return res.status(502).json({ error: 'TTS Generation failed', code: 'UPSTREAM_ERROR', requestId: req.correlationId });
  } finally {
    clearTimeout(timer);
  }

  const actual = usageMicros(priceFor(TTS_MODEL), result?.usageMetadata);
  if (actual !== null) await budget.settle(actual);

  if (clientGone) {
    if (actual === null) await budget.settle(0);
    return;
  }

  const pcmData = result?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

  if (!pcmData) {
    if (actual === null) await budget.settle(0);
    return res.status(500).json({ error: 'No audio data returned from Gemini' });
  }

  res.json({ success: true, audioBase64: pcmData });
}));

/* Язык UI с фронта (`getLang()`), одно правило на все маршруты ИИ. Клиент без
   поля `lang` (старее CORE-6) получает прежний дефолт чата — русский. */
const uiLangSchema = z.enum(['ru', 'en', 'el']).optional();
function _langName(lang) {
  return lang === 'en' ? 'English' : lang === 'el' ? 'Greek' : 'Russian';
}

const weeklyReportSchema = z.object({
  workouts: z.array(z.any()).optional().default([]),
  profile: z.any().optional().default({}),
  engine: z.enum(['gemini', 'anthropic']).optional().default(DEFAULT_AI_ENGINE),
  customKey: z.string().optional(),
  lang: uiLangSchema
});

/* ── POST /weekly-report ── */
router.post('/weekly-report', coachLimiter, asyncHandler(async (req, res) => {
  const parseResult = weeklyReportSchema.safeParse(req.body);
  if (!parseResult.success) return res.status(400).json({ error: 'Invalid input schema', details: parseResult.error.issues });

  const { workouts, profile: rawProfile, engine, lang } = parseResult.data;
  const customKey = _safeCustomKey(engine, parseResult.data.customKey);
  const profile = stripSecrets(rawProfile);

  logInfo(req, 'weekly_report_started', `Generating weekly report`);

  // Язык в промпте не стоял вовсе — модель отвечала по-английски и русскому UI.

  // CORE-6: score больше не входит в промпт — «UI считает движок, модель
  // объясняет». Модель отвечает только текстом, число ниже (_weeklyScore)
  // считается локально и не зависит от того, ответила модель или нет.
  const system = `You are "Athlete Pro Analyst", an elite sports data scientist.
Analyze the user's past 7 days of workouts.
Return ONLY JSON with this exact schema:
{
  "summary": "<string, 2-3 sentences of harsh but motivating feedback>",
  "pros": ["<string>", "<string>"],
  "cons": ["<string>", "<string>"]
}
If no workouts exist, encourage them to start.
LANGUAGE: Write every string value in ${_langName(lang)} — the app's UI language.`;

  const prompt = `Workouts (Last 7 Days): ${JSON.stringify(workouts)}
Profile: ${JSON.stringify(profile)}`;

  // Вызов стоял ВНЕ try: try ловил только разбор JSON, а падение самого ИИ
  // (сеть, 400 API_KEY_INVALID, лимит провайдера) уходило asyncHandler'ом в
  // 500. Пользователь вместо отчёта получал пустой экран — при том что счёт
  // и сводку по недельным цифрам можно отдать и без модели.
  // BUDGET-1: потолок исчерпан — тот же честный фолбэк, что и при падении ИИ.
  const budget = await reserveServerSpend(req, {
    engine, customKey, inTokens: byteTokens(system, prompt), outTokens: OUT_TOKENS.json,
  });
  let content = null;
  if (budget.ok) {
    try {
      content = await AIOrchestrator.generateJSON({ system, prompt, engine, customKey }, req, res);
    } catch (err) {
      logWarn(req, 'weekly_report_ai_failed', err?.message || String(err));
    }
  }

  let text = null;
  if (content) {
    try {
      text = _parseWeeklyReport(content);
    } catch (err) {
      logWarn(req, 'weekly_report_parse_failed', err?.message || String(err));
    }
  }

  const fallback = _weeklyReportFallback(workouts, lang);
  const report = { score: _weeklyScore(workouts), ...(text || fallback) };
  res.json({ success: true, report, degraded: !text });
}));

/**
 * Ответ модели идёт прямо в DOM (`_renderReportOverlay`, CORE-1): без формы
 * ничего не проверяет, что `pros`/`cons` действительно массивы строк
 * разумной длины. Схема зеркалит `_parseBiometricsReport` — тот же приём
 * для того же класса ответа.
 * @param {string} content
 * @returns {{summary:string,pros:string[],cons:string[]}|null}
 */
function _parseWeeklyReport(content) {
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  const raw = JSON.parse(jsonMatch[0]);
  const strings = (arr) =>
    (Array.isArray(arr) ? arr : [])
      .filter((s) => typeof s === 'string')
      .slice(0, 10)
      .map((s) => s.slice(0, 200));
  return {
    summary: typeof raw.summary === 'string' ? raw.summary.slice(0, 500) : '',
    pros: strings(raw.pros),
    cons: strings(raw.cons),
  };
}

/**
 * Недельный score — всегда локально (CORE-6), независимо от того, ответила
 * ли модель. Три тренировки в неделю — целевая частота PPL; 100 за неё,
 * дальше потолок. Та же формула, что раньше жила только в фолбэке —
 * не калибровка заново, просто больше не только для случая «ИИ упал».
 * @param {Array<any>} workouts
 * @returns {number}
 */
function _weeklyScore(workouts) {
  const sessions = Array.isArray(workouts) ? workouts.length : 0;
  return Math.min(100, Math.round((sessions / 3) * 100));
}

/**
 * Отчёт без модели. Считается по тем же семи дням, что ушли бы в промпт, —
 * то есть это не заглушка «данные нечитаемы», а честный минимум: сколько
 * тренировок, сколько тоннажа, и куда двигаться.
 * @param {Array<any>} workouts
 * @param {'ru'|'en'|'el'} [lang]
 */
function _weeklyReportFallback(workouts, lang) {
  const list = Array.isArray(workouts) ? workouts : [];
  const sessions = list.length;
  const tonnage = list.reduce((s, w) => s + (Number(w?.tonnage) || 0), 0);
  if (lang === 'el') {
    if (!sessions) {
      return {
        summary: 'Καμία προπόνηση τις τελευταίες 7 ημέρες. Ο coach είναι εκτός σύνδεσης — ξεκίνα με μία.',
        pros: [],
        cons: ['Μηδέν προπονήσεις αυτή την εβδομάδα'],
      };
    }
    return {
      summary: `Προπονήσεις σε 7 ημέρες: ${sessions}, όγκος ${Math.round(tonnage)} kg. Ο coach είναι εκτός σύνδεσης — αυτά είναι τα δικά σου νούμερα, όχι η ανάλυσή του.`,
      pros: [`Καταγεγραμμένες προπονήσεις: ${sessions}`],
      cons: sessions < 3 ? ['Λιγότερες από τρεις προπονήσεις την εβδομάδα'] : [],
    };
  }
  if (lang !== 'en') {
    if (!sessions) {
      return {
        summary: 'За последние 7 дней тренировок нет. Коуч сейчас офлайн — начни с одной.',
        pros: [],
        cons: ['Ноль тренировок за неделю'],
      };
    }
    return {
      summary: `Тренировок за 7 дней: ${sessions}, тоннаж ${Math.round(tonnage)} кг. Коуч сейчас офлайн — это твои собственные цифры, а не его разбор.`,
      pros: [`Записано тренировок: ${sessions}`],
      cons: sessions < 3 ? ['Меньше трёх тренировок за неделю'] : [],
    };
  }
  if (!sessions) {
    return {
      summary: 'No sessions logged in the last 7 days. The coach is offline — start with one.',
      pros: [],
      cons: ['Zero sessions this week'],
    };
  }
  return {
    summary: `${sessions} session(s), ${Math.round(tonnage)} kg moved in the last 7 days. The coach is offline right now — these are your own numbers, not its read on them.`,
    pros: [`${sessions} session(s) logged`],
    cons: sessions < 3 ? ['Below three sessions this week'] : [],
  };
}

const biometricsScanSchema = z.object({
  workouts: z.array(z.any()).optional().default([]),
  profile: z.any().optional().default({}),
  engine: z.enum(['gemini', 'anthropic']).optional().default(DEFAULT_AI_ENGINE),
  customKey: z.string().optional(),
  lang: uiLangSchema
});

/* ── POST /biometrics-scan ──
 * Текстовая оценка для HUD-3: injuryRisk / summary из истории и профиля.
 * CORE-6: cnsFatigue/muscleDamage больше не запрашиваются у модели — те же
 * числа считает локальный движок (fetchReadiness()/Heatmap.compute() на
 * клиенте), а не выдумывает модель на каждый вызов.
 * Fallback вместо 500: сеть/ключ мертвы → пустой текст + пометка, чтобы UI
 * не падал (числа у него и так локальные, от модели тут только проза). */
router.post('/biometrics-scan', coachLimiter, asyncHandler(async (req, res) => {
  const parseResult = biometricsScanSchema.safeParse(req.body);
  if (!parseResult.success) return res.status(400).json({ error: 'Invalid input schema', details: parseResult.error.issues });

  const { workouts, profile: rawProfile, engine, lang } = parseResult.data;
  const customKey = _safeCustomKey(engine, parseResult.data.customKey);
  const profile = stripSecrets(rawProfile);

  // Раньше summary был прибит к русскому — английский UI получал русскую прозу.
  const system = `You are "Athlete Pro Medical AI".
Assess injury risk from the recent history and the profile.
Return ONLY JSON with this exact schema, no markdown and no comments:
{
  "injuryRisk": "<Low|Medium|High>",
  "summary": "<2 sentences in ${_langName(lang)}, a read of the athlete's state>"
}
LANGUAGE: "summary" MUST be in ${_langName(lang)} — the app's UI language. "injuryRisk" stays one of the three English enum values.`;

  const prompt = `Workouts (last 10): ${JSON.stringify(workouts)}
Profile: ${JSON.stringify(profile)}`;

  // BUDGET-1: потолок исчерпан — тот же фолбэк, что и при падении ИИ.
  const budget = await reserveServerSpend(req, {
    engine, customKey, inTokens: byteTokens(system, prompt), outTokens: OUT_TOKENS.json,
  });
  if (!budget.ok) {
    return res.json({ success: true, report: { injuryRisk: 'Low', summary: '' }, warning: budget.code });
  }
  let content;
  try {
    content = await AIOrchestrator.generateJSON({ system, prompt, engine, customKey }, req, res);
  } catch (err) {
    logWarn(req, 'biometrics_scan_fallback', err.message, { code: err.code });
    return res.json({
      success: true,
      report: { injuryRisk: 'Low', summary: '' },
      warning: 'AI biometrics unavailable'
    });
  }

  const report = _parseBiometricsReport(content);
  res.json({ success: true, report });
}));

function _parseBiometricsReport(content) {
  const fallback = { injuryRisk: 'Low', summary: '' };
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallback;
    const raw = JSON.parse(jsonMatch[0]);
    const risk = ['Low', 'Medium', 'High'].includes(raw.injuryRisk) ? raw.injuryRisk : 'Low';
    return {
      injuryRisk: risk,
      summary: typeof raw.summary === 'string' ? raw.summary.slice(0, 500) : ''
    };
  } catch {
    return fallback;
  }
}

// ── Private Prompt Helpers ───────────────────────────────────────────────────

function _toneInstruction(tone) {
  // Слайдер настроек HUD-3: 0 = Психолог, 50 = Нейтрально, 100 = Гоггинс.
  // Текст — на языке промпта, а не UI: язык ответа задаёт правило LANGUAGE, а
  // русская инструкция тянула ответ английского UI в русский (CORE-11).
  if (tone < 30) return 'Tone: empathetic, supportive, recovery-focused. Like a caring physiotherapist — emphasize recovery and positive reinforcement.';
  if (tone > 70) return 'Tone: harsh, uncompromising, in the spirit of David Goggins. Zero excuses, absolute discipline, hard truth.';
  return 'Tone: neutral, professional, balanced — like an experienced coach.';
}

// Откуда открыт коуч — одна строка ситуации, а не отдельная ветка промпта.
const DOOR_SITUATION = {
  intel: 'the user opened you from the P.A.N.D.A. Core screen',
  panel: 'the user opened you from the coach panel on the main screen',
  workout: 'the user is mid-workout, asking between sets — keep the answer short',
};

/**
 * Контекст промпта — снимок движков (`js/shared/coach-snapshot.js`), а не
 * записи БД. Нет снимка (клиент старее CORE-4 или вызов мимо интерфейса) —
 * честное «данных нет», а не выдуманные нули.
 * @param {z.infer<typeof coachSnapshotSchema>|undefined} snapshot
 * @param {number} tone
 */
export function _buildSystemPrompt(snapshot, tone) {
  const context = snapshot
    ? `- Situation: ${DOOR_SITUATION[snapshot.door]}
- Snapshot (computed by the app's own engines from local history; readiness/cns are 0-100, fatigue is per-muscle % over the last 72h, e1rm.shift4w is the change in estimated 1RM over 4 weeks, null = no data older than 4 weeks): ${JSON.stringify(snapshot)}
- Current Goal: ${snapshot.profile.goal || 'General Health'}`
    : `- Snapshot: unavailable — no training data reached the server. Say so if asked about numbers; do not invent any.
- Current Goal: General Health`;
  // Язык ответа = язык UI (решение Gio), не язык вопроса — snapshot.lang уже
  // приходит с фронта (buildSnapshot({ lang: getLang() }), CORE-4).
  const langName = _langName(snapshot?.lang);
  // Приветствие — на том же языке ответа (CORE-11): фраза Gio у русского UI
  // дословно, у английского — её эквивалент. Одна на все языки тянула ответ в русский.
  const greeting =
    langName === 'English' ? 'Hi, need a plan?' : langName === 'Greek' ? 'Γεια, θες πλάνο;' : 'Привет, нужен план?';
  return `You are "Athlete Pro Coach", an elite AI strength & conditioning expert.

[PERSONA / TONE]
${_toneInstruction(tone)}

[CONTEXT]
${context}

[CRITICAL RULES]
1. ZERO FLUFF: Be concise. Give exact numbers — they are already computed for you in the
Snapshot above (readiness/cns/fatigue). Never invent or recalculate a number yourself.
2. SLEEP: Assume the user sleeps 7 hours on average. You may ask if needed.
3. GREETINGS: If the user only greets you ("hi", "hello" or the same in any language), respond exactly with: "${greeting}".
4. LANGUAGE: Respond in ${langName}. All textual advice MUST be in that language — match the app's own UI language, not the language the user typed in.

[OUTPUT FORMAT]
The answer is rendered by a narrow mobile HUD that supports a small Markdown subset
(js/shared/air-markdown.js). Anything outside it is shown to the user as raw characters.
ALLOWED: headings "##" and "###" (never "####" or deeper), bullets "- ", numbered steps
"1. ", bold "**text**", italic "*text*".
FORBIDDEN: tables, horizontal rules ("---", "***"), code fences (\`\`\`), blockquotes ("> "),
Markdown links, raw JSON. You explain the numbers in prose — you never emit a JSON widget.`;
}

function _buildPlanGenerationPrompt(workoutHistory, oneRMs, goals, experience) {
  return `You are an elite PPL programmer.
Experience: ${experience}
Goal: ${goals}
1RMs: ${JSON.stringify(oneRMs)}

Generate a 3-day PPL rotation (Push, Pull, Legs) in valid JSON.
Fields: name, sets, reps, weight, notes.`;
}

function _parseGeneratedPlan(content, fallback) {
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    return jsonMatch ? JSON.parse(jsonMatch[0]) : fallback;
  } catch { return fallback; }
}

export default router;
