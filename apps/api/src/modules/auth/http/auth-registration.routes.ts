import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import type { RateLimitStore } from '@repo/backend';
import type { AuthRegistrationController } from './auth-registration.controller';
import { RATE_LIMIT, emailLimit, ipLimit } from './auth-request';
import {
  accessTokenResponseSchema,
  registerBodySchema,
  registerResponseSchema,
  resendVerificationBodySchema,
  verifyEmailBodySchema,
} from './auth.dto';
import { setRefreshCookieHeaders } from './refresh-cookie';

export function authRegistrationRoutes(auth: AuthRegistrationController, store?: RateLimitStore) {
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
        ipLimit(RATE_LIMIT.REGISTER_IP, 10, store),
        emailLimit(RATE_LIMIT.REGISTER_EMAIL, 5, store),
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
      rateLimit: [emailLimit(RATE_LIMIT.VERIFY_EMAIL, 10, store)],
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
        ipLimit(RATE_LIMIT.VERIFY_RESEND_IP, 10, store),
        emailLimit(RATE_LIMIT.VERIFY_RESEND_EMAIL, 5, store),
      ],
      request: { body: resendVerificationBodySchema },
      status: 202,
      errors: [503],
      handler: ({ body, req }) => auth.resendVerification(body, req),
    }),
  ]);
}
