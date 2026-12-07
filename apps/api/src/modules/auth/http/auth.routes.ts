import { createHash } from 'node:crypto';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import type { AuthController } from './auth.controller';
import { accessTokenResponseSchema, loginBodySchema, loginEmailSchema } from './auth.dto';
import { setRefreshCookieHeaders } from './refresh-cookie';

const FIFTEEN_MINUTES = 15 * 60_000;

const RATE_LIMIT = {
  LOGIN_IP: 'login-ip',
  LOGIN_EMAIL: 'login-email',
} as const;

/** The body is not validated yet. */
function emailKey(body: unknown): string {
  const email = loginEmailSchema.safeParse((body as { email?: unknown } | undefined)?.email);
  return createHash('sha256')
    .update(email.success ? email.data : '')
    .digest('hex');
}

export function authRoutes(auth: AuthController, store?: RateLimitStore) {
  return defineRoutes('/auth', 'Auth', [
    route({
      method: 'post',
      path: '/login',
      operationId: 'login',
      summary: 'Sign in with email and password',
      description:
        'Returns an access token and sets the refresh token as an HttpOnly cookie. ' +
        'Returns 401 AUTH.INVALID_CREDENTIALS for invalid credentials, or 403 ' +
        'AUTH.EMAIL_NOT_VERIFIED or AUTH.ACCOUNT_BANNED after verifying the password.',
      access: 'public',
      before: [noStore],
      // Per IP, and per email + IP.
      rateLimit: [
        createRateLimit({ name: RATE_LIMIT.LOGIN_IP, limit: 20, windowMs: FIFTEEN_MINUTES, store }),
        createRateLimit({
          name: RATE_LIMIT.LOGIN_EMAIL,
          limit: 5,
          windowMs: FIFTEEN_MINUTES,
          key: (req) => `${emailKey(req.body)}:${clientIpKey(req)}`,
          store,
        }),
      ],
      request: { body: loginBodySchema },
      response: accessTokenResponseSchema,
      responseHeaders: setRefreshCookieHeaders,
      errors: [401, 403],
      handler: ({ body, req, res }) => auth.login(body, req, res),
    }),
  ]);
}
