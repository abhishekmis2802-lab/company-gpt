import { env } from '../config/env.js';

export function notFound(_req, res) {
  res.status(404).json({ success: false, error: { message: 'Not found' } });
}

// Central error handler. Never leaks stack traces to clients.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = err.status || 500;
  let message = err.message;
  if (err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'File too large';
  }
  if (err.code === '23505') {
    status = 409;
    message = 'Resource already exists';
  }
  if (status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, err);
    message = 'Internal server error';
  }
  res.status(status).json({ success: false, error: { message, code: err.code && typeof err.code === 'string' && status < 500 ? err.code : undefined } });
}

export const isProd = env.nodeEnv === 'production';
