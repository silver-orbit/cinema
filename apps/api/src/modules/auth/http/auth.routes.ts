import { createHash } from 'node:crypto';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { defineRoutes, route } from '@/common/http';
import { noStore, requireAllowedOrigin } from '@/common/middlewares';
import type { AuthController } from './auth.controller';
import {
  accessTokenResponseSchema,
  changePasswordBodySchema,
  forgotPasswordBodySchema,
  googleSignInBodySchema,
  loginBodySchema,
  loginEmailSchema,
  passwordOptionsResponseSchema,
  refreshCookiesSchema,
  registerBodySchema,
  registerResponseSchema,
  resendVerificationBodySchema,
  resetPasswordBodySchema,
  verifyEmailBodySchema,
} from './auth.dto';
import {
  clearRefreshCookieHeaders,
  REFRESH_COOKIE,
  setRefreshCookieHeaders,
} from './refresh-cookie';

const FIFTEEN_MINUTES = 15 * 60_000;

const RATE_LIMIT = {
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
      path: '/register',
      operationId: 'register',
      summary: 'Register a customer account',
      description:
        'Creates an unverified customer account (or updates the name and password of an existing ' +
        'unverified account) and sends a 6-digit verification code by email. Returns 409 ' +
        'USER.EMAIL_TAKEN when the email is already verified, 429 AUTH.OTP_RESEND_TOO_SOON during ' +
        'the 60-second resend cooldown, and 503 SERVICE_UNAVAILABLE when Redis is unavailable ' +
        'or the notification service does not confirm it accepted the email request.',
      access: 'public',
      before: [noStore],
      rateLimit: [
        createRateLimit({
          name: RATE_LIMIT.REGISTER_IP,
          limit: 10,
          windowMs: FIFTEEN_MINUTES,
          store,
        }),
        createRateLimit({
          name: RATE_LIMIT.REGISTER_EMAIL,
          limit: 5,
          windowMs: FIFTEEN_MINUTES,
          key: (req) => emailKey(req.body),
          store,
        }),
      ],
      request: { body: registerBodySchema },
      response: registerResponseSchema,
      status: 201,
      errors: [409, 503],
      handler: ({ body, req }) => auth.register(body, req),
    }),

    route({
      method: 'post',
      path: '/verify-email',
      operationId: 'verifyEmail',
      summary: 'Verify an email address with a 6-digit code and sign in',
      description:
        'Marks the customer email verified, returns an access token, and sets the refresh token ' +
        'as an HttpOnly cookie. Unknown or already-verified emails return 422 AUTH.OTP_INVALID ' +
        'just like a wrong code; five wrong attempts return 422 AUTH.OTP_ATTEMPTS_EXCEEDED; ' +
        'banned accounts return 403 AUTH.ACCOUNT_BANNED.',
      access: 'public',
      before: [noStore],
      rateLimit: [
        createRateLimit({
          name: RATE_LIMIT.VERIFY_EMAIL,
          limit: 10,
          windowMs: FIFTEEN_MINUTES,
          key: (req) => emailKey(req.body),
          store,
        }),
      ],
      request: { body: verifyEmailBodySchema },
      response: accessTokenResponseSchema,
      responseHeaders: setRefreshCookieHeaders,
      errors: [403, 422, 503],
      handler: ({ body, req, res }) => auth.verifyEmail(body, req, res),
    }),

    route({
      method: 'post',
      path: '/verify-email/resend',
      operationId: 'resendVerificationEmail',
      summary: 'Resend the email verification code',
      description:
        'Sends a new 6-digit verification code when the email belongs to an unverified account. ' +
        'Unknown or already-verified emails still return 202 without sending anything. Returns ' +
        '429 AUTH.OTP_RESEND_TOO_SOON during the 60-second cooldown and 503 SERVICE_UNAVAILABLE ' +
        'when Redis is unavailable.',
      access: 'public',
      before: [noStore],
      rateLimit: [
        createRateLimit({
          name: RATE_LIMIT.VERIFY_RESEND_IP,
          limit: 10,
          windowMs: FIFTEEN_MINUTES,
          store,
        }),
        createRateLimit({
          name: RATE_LIMIT.VERIFY_RESEND_EMAIL,
          limit: 5,
          windowMs: FIFTEEN_MINUTES,
          key: (req) => emailKey(req.body),
          store,
        }),
      ],
      request: { body: resendVerificationBodySchema },
      status: 202,
      errors: [503],
      handler: ({ body, req }) => auth.resendVerification(body, req),
    }),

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

    route({
      method: 'post',
      path: '/password/change',
      operationId: 'changePassword',
      summary: 'Change my password',
      description:
        'Verifies the current password, sets a new 8–72 UTF-8 byte password, and revokes every ' +
        'other active session of the caller. Returns 422 AUTH.CURRENT_PASSWORD_INVALID when the ' +
        'current password is wrong, AUTH.PASSWORD_NOT_SET when the account only signs in with ' +
        'Google (use forgot password to set one), or AUTH.PASSWORD_UNCHANGED when the new ' +
        'password matches the current password.',
      access: 'authenticated',
      rateLimit: [
        createRateLimit({
          name: RATE_LIMIT.PASSWORD_CHANGE,
          limit: 5,
          windowMs: FIFTEEN_MINUTES,
          key: (req) => req.auth?.userId ?? clientIpKey(req),
          store,
        }),
      ],
      request: { body: changePasswordBodySchema },
      status: 204,
      errors: [422],
      handler: ({ auth: caller, body, req }) => auth.changePassword(caller, body, req),
    }),

    route({
      method: 'get',
      path: '/password/options',
      operationId: 'getPasswordOptions',
      summary: 'Get password action for the current account',
      description:
        'Returns `change` when the account already has a password identity or `set_via_email` ' +
        'when it does not (for example Google-only sign-in). Read-only.',
      access: 'authenticated',
      before: [noStore],
      response: passwordOptionsResponseSchema,
      handler: ({ auth: caller }) => auth.getPasswordOptions(caller),
    }),

    route({
      method: 'post',
      path: '/password/forgot',
      operationId: 'forgotPassword',
      summary: 'Request a password reset code',
      description:
        'Sends a 6-digit password reset code when the email belongs to an active account past ' +
        'its resend cooldown. Unknown, banned, or cooldown-throttled emails still return 202 ' +
        'without sending anything. Returns 429 TOO_MANY_REQUESTS when rate-limited and 503 ' +
        'SERVICE_UNAVAILABLE when Redis is unavailable.',
      access: 'public',
      before: [noStore],
      rateLimit: [
        createRateLimit({
          name: RATE_LIMIT.PASSWORD_FORGOT_IP,
          limit: 10,
          windowMs: FIFTEEN_MINUTES,
          store,
        }),
        createRateLimit({
          name: RATE_LIMIT.PASSWORD_FORGOT_EMAIL,
          limit: 5,
          windowMs: FIFTEEN_MINUTES,
          key: (req) => emailKey(req.body),
          store,
        }),
      ],
      request: { body: forgotPasswordBodySchema },
      status: 202,
      errors: [503],
      handler: ({ body, req }) => auth.forgotPassword(body, req),
    }),

    route({
      method: 'post',
      path: '/password/reset',
      operationId: 'resetPassword',
      summary: 'Reset password with a 6-digit code',
      description:
        'Verifies the 6-digit code, sets or updates the password identity with a new 8–72 UTF-8 ' +
        'byte password, marks unverified emails as verified, and revokes every active session. ' +
        'Unknown or banned accounts return 422 AUTH.OTP_INVALID just like a wrong code; five ' +
        'wrong attempts return 422 AUTH.OTP_ATTEMPTS_EXCEEDED; Redis errors return 503 ' +
        'SERVICE_UNAVAILABLE.',
      access: 'public',
      before: [noStore],
      rateLimit: [
        createRateLimit({
          name: RATE_LIMIT.PASSWORD_RESET_EMAIL,
          limit: 10,
          windowMs: FIFTEEN_MINUTES,
          key: (req) => emailKey(req.body),
          store,
        }),
      ],
      request: { body: resetPasswordBodySchema },
      status: 204,
      errors: [422, 503],
      handler: ({ body, req }) => auth.resetPassword(body, req),
    }),
  ]);
}
