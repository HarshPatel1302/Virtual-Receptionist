/**
 * logger.js — single pino instance for the Next.js kiosk server.
 *
 * Use:
 *   import { logger } from '@/lib/server/logger';
 *   logger.info({ userId, route: '/api/visitor/log' }, 'visitor log written');
 *   logger.warn({ err }, 'something off');
 *
 * Production output: line-delimited JSON (one log entry per line) — easy
 * to ship to Loki, Datadog, CloudWatch, etc.
 *
 * Dev output: human-readable colourised pretty-print via pino-pretty.
 *
 * Levels respect the LOG_LEVEL env var (trace | debug | info | warn |
 * error | fatal). Default: info in production, debug in dev.
 */

import pino from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const level = process.env.LOG_LEVEL || (isDev ? 'debug' : 'info');

export const logger = pino({
  level,
  // Keep the timestamp as ISO so log shippers can parse it directly.
  timestamp: () => `,"time":"${new Date().toISOString()}"`,
  // Redact obvious secrets if they ever land in a log object by accident.
  redact: {
    paths: ['password', 'pass', 'token', 'access_token', '*.password', '*.token', '*.access_token'],
    censor: '[REDACTED]',
  },
  // Pretty-print only in dev — production keeps strict NDJSON.
  transport: isDev
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
});

/**
 * Convenience wrapper for Route Handlers — returns a child logger with
 * the route path baked in so every log line in that handler is grouped.
 */
export function routeLogger(routeName) {
  return logger.child({ route: routeName });
}
