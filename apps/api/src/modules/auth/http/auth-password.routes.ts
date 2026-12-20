import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import type { AuthPasswordController } from './auth-password.controller';
import { FIFTEEN_MINUTES, RATE_LIMIT, emailLimit, ipLimit } from './auth-request';
import {
  changePasswordBodySchema,
  forgotPasswordBodySchema,
  passwordOptionsResponseSchema,
  resetPasswordBodySchema,
} from './auth.dto';

export function authPasswordRoutes(auth: AuthPasswordController, store?: RateLimitStore) {
  return defineRoutes('/auth', 'Auth', [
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
        ipLimit(RATE_LIMIT.PASSWORD_FORGOT_IP, 10, store),
        emailLimit(RATE_LIMIT.PASSWORD_FORGOT_EMAIL, 5, store),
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
      rateLimit: [emailLimit(RATE_LIMIT.PASSWORD_RESET_EMAIL, 10, store)],
      request: { body: resetPasswordBodySchema },
      status: 204,
      errors: [422, 503],
      handler: ({ body, req }) => auth.resetPassword(body, req),
    }),
  ]);
}
