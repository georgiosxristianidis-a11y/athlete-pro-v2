'use strict';
import { logError } from './logger.js';

/** Наши коды: текст писали мы, и он нужен клиенту как есть. */
const OWN_CODES = new Set(['NO_API_KEY', 'AI_TIMEOUT']);

/**
 * Текст ошибки, который можно отдать клиенту. Чужой `err.message` не уходит:
 * провайдер ИИ кладёт туда JSON с номером проекта. Клиент классифицирует ошибку
 * по тексту (`js/shared/errors-ui.js`), поэтому номер статуса и «API key»
 * сохраняются. `expose` ставит http-errors (body-parser, static) на 4xx.
 * @param {any} err
 * @returns {string}
 */
export function publicError(err) {
  if (err.expose === true || OWN_CODES.has(err.code)) return err.message;
  const status = err.status || 500;
  return /api[ _]?key/i.test(err.message)
    ? `API key rejected (${status})`
    : `Request failed (${status})`;
}

/**
 * Global error handler middleware.
 * Ensures consistent JSON responses for all server errors.
 */
export function errorMiddleware(err, req, res, next) {
  const status = err.status || 500;
  const message = err.message || 'Internal Server Error';

  // В лог — сырой текст, наружу — только publicError().
  logError(req, 'server_error', message, {
    stack: process.env.NODE_ENV === 'production' ? null : err.stack,
    path: req.path,
    method: req.method,
  });

  // Headers already flushed (e.g. an SSE stream failed mid-flight): a JSON body is
  // impossible. Delegate to Express's default handler, which aborts the connection.
  if (res.headersSent) return next(err);

  res.status(status).json({
    error: publicError(err),
    requestId: req.correlationId,
    code: err.code || 'INTERNAL_ERROR'
  });
}

/**
 * Helper to wrap async route handlers and catch errors.
 */
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};
