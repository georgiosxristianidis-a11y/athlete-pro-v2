'use strict';

/**
 * Карточка 7 аудита 22.12: `/coach` отдавал клиенту сырой `err.message`
 * провайдера — JSON Google с номером проекта. Два пути: до первого байта
 * (`lib/errors.js`) и SSE-кадр посреди потока (`routes/coach.js`).
 *
 * Замена обязана оставлять то, по чему клиент классифицирует ошибку
 * (`js/shared/errors-ui.js` читает ТЕКСТ): номер статуса или «API key».
 * Сети и живых вызовов ИИ нет — оркестратор подменён.
 */

import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

import coachRouter from '../routes/coach.js';
import { errorMiddleware } from '../lib/errors.js';
import { AIOrchestrator } from '../lib/aiOrchestrator.js';

const PROJECT = '123456789012';

function providerError(status, reason, message) {
  const err = new Error(JSON.stringify({
    error: { code: status, message, status: reason, details: [{ consumer: `projects/${PROJECT}` }] },
  }));
  err.status = status;
  return err;
}

const denied = () => providerError(403, 'PERMISSION_DENIED', `Permission denied on projects/${PROJECT}.`);

describe('/coach не отдаёт клиенту сырой текст провайдера', () => {
  const original = AIOrchestrator.streamResponse;
  let server;
  let url;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/coach', coachRouter);
    app.use(errorMiddleware);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    url = `http://127.0.0.1:${server.address().port}/api/coach`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));
  afterEach(() => { AIOrchestrator.streamResponse = original; });

  /** @param {(opts: any) => Promise<void>} stub */
  async function ask(stub) {
    AIOrchestrator.streamResponse = stub;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'план' }] }),
    });
    return { status: res.status, body: await res.text() };
  }

  const clean = (body) => {
    assert.ok(!body.includes(PROJECT), `номер проекта ушёл клиенту: ${body}`);
    assert.ok(!body.includes('PERMISSION_DENIED'), `ответ провайдера ушёл клиенту: ${body}`);
  };

  it('отказ до первого байта: JSON без текста провайдера, статус в тексте', async () => {
    const { status, body } = await ask(async () => { throw denied(); });
    assert.equal(status, 403);
    clean(body);
    assert.match(JSON.parse(body).error, /403/);
  });

  it('обрыв посреди потока: SSE-кадр без текста провайдера, статус в тексте', async () => {
    const { status, body } = await ask(async ({ onChunk }) => {
      onChunk('Жим');
      throw denied();
    });
    assert.equal(status, 200);
    clean(body);
    assert.match(body, /"error":"[^"]*403/);
  });

  it('непринятый ключ (400 у Google): клиент всё ещё узнаёт про ключ', async () => {
    const { body } = await ask(async () => {
      throw providerError(400, 'INVALID_ARGUMENT', `API key not valid. projects/${PROJECT}`);
    });
    assert.ok(!body.includes(PROJECT), body);
    assert.match(JSON.parse(body).error, /API key/i);
  });

  it('ошибка с expose (тело больше лимита) доходит как есть', async () => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pad: 'x'.repeat(200_000) }),
    });
    assert.equal(res.status, 413);
    assert.equal((await res.json()).error, 'request entity too large');
  });

  it('наш таймаут доходит как есть', async () => {
    const { status, body } = await ask(async () => {
      const err = new Error('AI stream timed out after 120s');
      err.code = 'AI_TIMEOUT';
      err.status = 504;
      throw err;
    });
    assert.equal(status, 504);
    assert.equal(JSON.parse(body).error, 'AI stream timed out after 120s');
  });
});
