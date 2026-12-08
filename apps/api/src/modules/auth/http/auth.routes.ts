import { createHash } from 'node:crypto';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { defineRoutes, route } from '@/common/http';
import { noStore, requireAllowedOrigin } from '@/common/middlewares';
import type { AuthController } from './auth.controller';
import {
  accessTokenResponseSchema,
  googleSignInBodySchema,
  loginBodySchema,
  loginEmailSchema,
  refreshCookiesSchema,
} from './auth.dto';
import {
  clearRefreshCookieHeaders,
  REFRESH_COOKIE,
  setRefreshCookieHeaders,
} from './refresh-cookie';

const FIFTEEN_MINUTES = 15 * 60_000;

const RATE_LIMIT = {
  LOGIN_IP: 'login-ip',
  LOGIN_EMAIL: 'login-email',
  GOOGLE_IP: 'google-ip',
  REFRESH: 'refresh',
} as const;

/** The body is not validated yet. */
function emailKey(body: unknown): string {
  const email = loginEmailSchema.safeParse((body as { email?: unknown } | undefined)?.email);
  return createHash('sha256')
    .update(email.success ? email.data : '')
    .digest('hex');
}

export function authRoutes(
  auth: AuthController,
  allowedOrigins: readonly string[],
  store?: RateLimitStore,
) {
  const allowedOrigin = requireAllowedOrigin(allowedOrigins);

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

    route({
      method: 'post',
      path: '/google',
      operationId: 'signInWithGoogle',
      summary: 'Sign in or sign up with Google',
      description:
        'Takes the ID token from the Google button. Signs in the account linked to this Google ' +
        'account, links it to the account with the same email, or creates a customer account. ' +
        'Returns an access token and sets the refresh token as an HttpOnly cookie. ' +
        'Returns 422 AUTH.GOOGLE_TOKEN_INVALID or AUTH.GOOGLE_EMAIL_NOT_VERIFIED for a token ' +
        'that cannot be used, 403 AUTH.ACCOUNT_BANNED, 409 when another request changed the ' +
        'account at the same time (retry), and 503 when Google sign-in is not configured.',
      access: 'public',
      before: [noStore],
      rateLimit: [
        createRateLimit({
          name: RATE_LIMIT.GOOGLE_IP,
          limit: 20,
          windowMs: FIFTEEN_MINUTES,
          store,
        }),
      ],
      request: { body: googleSignInBodySchema },
      response: accessTokenResponseSchema,
      responseHeaders: setRefreshCookieHeaders,
      errors: [403, 409, 422, 503],
      handler: ({ body, req, res }) => auth.googleSignIn(body, req, res),
    }),

    route({
      method: 'post',
      path: '/refresh',
      operationId: 'refreshToken',
      summary: 'Get a new access token from the refresh cookie',
      description:
        'Rotates the refresh token. A refresh token sent a second time revokes its session. ' +
        'Requires an allowed Origin header. Invalid, expired or reused tokens return 401 AUTH.INVALID_REFRESH_TOKEN.',
      access: 'public',
      cookieAuth: 'required',
      before: [noStore, allowedOrigin],
      rateLimit: [createRateLimit({ name: RATE_LIMIT.REFRESH, limit: 30, store })],
      request: { cookies: refreshCookiesSchema },
      response: accessTokenResponseSchema,
      responseHeaders: setRefreshCookieHeaders,
      errors: [401, 403],
      handler: ({ cookies, res }) => auth.refresh(cookies[REFRESH_COOKIE], res),
    }),

    route({
      method: 'post',
      path: '/logout',
      operationId: 'logout',
      summary: 'Sign out of this device',
      description:
        'Revokes the session of the refresh cookie and clears it. Requires an allowed Origin header.',
      access: 'public',
      cookieAuth: 'optional',
      before: [noStore, allowedOrigin],
      request: { cookies: refreshCookiesSchema },
      status: 204,
      responseHeaders: clearRefreshCookieHeaders,
      errors: [403],
      handler: ({ cookies, res }) => auth.logout(cookies[REFRESH_COOKIE], res),
    }),

    route({
      method: 'post',
      path: '/logout-all',
      operationId: 'logoutAll',
      summary: 'Sign out of every device',
      description:
        'Access tokens already issued stay valid until they expire (15 minutes). ' +
        'Clears the refresh cookie when it belongs to the caller.',
      access: 'authenticated',
      request: { cookies: refreshCookiesSchema },
      status: 204,
      responseHeaders: clearRefreshCookieHeaders.partial(),
      handler: ({ auth: { userId }, cookies, res }) =>
        auth.logoutAll(userId, cookies[REFRESH_COOKIE], res),
    }),
  ]);
}
