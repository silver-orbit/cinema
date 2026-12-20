import { AppException, createRateLimit, type RateLimitStore } from '@repo/backend';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import type { ClientInfo } from '../model/auth.model';
import { loginEmailSchema } from './auth.dto';

export function clientInfo(req: Request): ClientInfo {
  return {
    userAgent: req.get('user-agent')?.slice(0, 512) ?? null,
    ipAddress: req.ip ?? null,
  };
}

export function logFailure(req: Request, message: string) {
  return (err: unknown): never => {
    if (err instanceof AppException) {
      req.log.warn({ code: err.code, ip: req.ip, requestId: req.id }, message);
    }
    throw err;
  };
}

export const FIFTEEN_MINUTES = 15 * 60_000;

export const RATE_LIMIT = {
  REGISTER_IP: 'register-ip',
  REGISTER_EMAIL: 'register-email',
  VERIFY_EMAIL: 'verify-email',
  VERIFY_RESEND_IP: 'verify-resend-ip',
  VERIFY_RESEND_EMAIL: 'verify-resend-email',
  LOGIN_IP: 'login-ip',
  LOGIN_EMAIL: 'login-email',
  GOOGLE_IP: 'google-ip',
  REFRESH: 'refresh',
  PASSWORD_CHANGE: 'password-change',
  PASSWORD_FORGOT_IP: 'password-forgot-ip',
  PASSWORD_FORGOT_EMAIL: 'password-forgot-email',
  PASSWORD_RESET_EMAIL: 'password-reset-email',
} as const;

/** The body is not validated yet. */
export function emailKey(body: unknown): string {
  const email = loginEmailSchema.safeParse((body as { email?: unknown } | undefined)?.email);
  return createHash('sha256')
    .update(email.success ? email.data : '')
    .digest('hex');
}

type CounterName = (typeof RATE_LIMIT)[keyof typeof RATE_LIMIT];

export function ipLimit(name: CounterName, limit: number, store?: RateLimitStore) {
  return createRateLimit({ name, limit, windowMs: FIFTEEN_MINUTES, store });
}

export function emailLimit(name: CounterName, limit: number, store?: RateLimitStore) {
  return createRateLimit({
    name,
    limit,
    windowMs: FIFTEEN_MINUTES,
    key: (req) => emailKey(req.body),
    store,
  });
}
