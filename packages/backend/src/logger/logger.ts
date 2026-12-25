import { REQUEST_ID_HEADER } from '@repo/contracts';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pino, type Logger, type SerializedRequest } from 'pino';
import { pinoHttp } from 'pino-http';
import type { NodeEnv } from '../node-env';

const REQUEST_ID_PATTERN = /^[\w-]{1,128}$/;

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

type LoggerEnv = {
  LOG_LEVEL: LogLevel;
  NODE_ENV: NodeEnv;
};

export function createLogger(env: LoggerEnv, service: string): Logger {
  return pino({
    level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
    base: { service },
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      'req.headers["x-signature"]',
      'res.headers["set-cookie"]',
    ],
    transport:
      env.NODE_ENV === 'development'
        ? { target: 'pino-pretty', options: { singleLine: true } }
        : undefined,
  });
}

function requestId(req: IncomingMessage, res: ServerResponse): string {
  const incoming = req.headers[REQUEST_ID_HEADER];
  const id =
    typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  res.setHeader(REQUEST_ID_HEADER, id);
  return id;
}

/** Search text can hold a customer name or a booking code, so logs only show that it was sent. */
function hideSearch(req: SerializedRequest): SerializedRequest {
  if (!/[?&]q=/.test(req.url)) return req;
  return {
    ...req,
    url: req.url.replace(/([?&]q=)[^&#]*/g, '$1[Redacted]'),
    query: { ...req.query, q: '[Redacted]' },
  };
}

export function createHttpLogger(logger: Logger) {
  return pinoHttp({
    logger,
    genReqId: requestId,
    serializers: { req: hideSearch },
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    autoLogging: { ignore: (req) => req.url === '/health' },
  });
}
