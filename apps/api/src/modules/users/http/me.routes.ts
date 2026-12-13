import { defineRoutes, route } from '@/common/http';
import type { MeController } from './me.controller';
import {
  confirmEmailChangeBodySchema,
  meResponseSchema,
  requestEmailChangeBodySchema,
  updateMeBodySchema,
} from './me.dto';

export function meRoutes(me: MeController) {
  return defineRoutes('/me', 'Me', [
    route({
      method: 'get',
      path: '/',
      operationId: 'getMe',
      summary: 'Get my profile',
      description: 'The web calls this after a refresh to learn who is signed in.',
      access: 'authenticated',
      response: meResponseSchema,
      handler: ({ auth }) => me.get(auth.userId),
    }),

    route({
      method: 'patch',
      path: '/',
      operationId: 'updateMe',
      summary: 'Update my profile',
      description:
        'Updates only the fields sent. Email and role cannot be changed here; unknown fields are ignored.',
      access: 'authenticated',
      request: { body: updateMeBodySchema },
      response: meResponseSchema,
      handler: ({ auth, body }) => me.update(auth.userId, body),
    }),

    route({
      method: 'post',
      path: '/email',
      operationId: 'requestEmailChange',
      summary: 'Request an email change verification code',
      description:
        'Queues a 6-digit verification email for the new address. Only customers can change ' +
        'their own email (403 FORBIDDEN for staff, manager and admin). Returns 422 ' +
        'USER.EMAIL_UNCHANGED when newEmail matches the current email, 429 ' +
        'AUTH.OTP_RESEND_TOO_SOON during the 60-second resend cooldown, and 503 ' +
        'SERVICE_UNAVAILABLE when the OTP store is unavailable or the notification service does ' +
        'not confirm it accepted the email request. Does not reveal whether newEmail is already ' +
        'registered.',
      access: 'authenticated',
      request: { body: requestEmailChangeBodySchema },
      status: 202,
      errors: [403, 422, 503],
      handler: ({ auth, body, req }) => me.requestEmailChange(auth, body, req),
    }),

    route({
      method: 'post',
      path: '/email/confirm',
      operationId: 'confirmEmailChange',
      summary: 'Confirm my new email address',
      description:
        'Verifies the 6-digit code sent to the new email, checks that the address is still free ' +
        '(409 USER.EMAIL_TAKEN otherwise), updates the email while keeping emailVerified true, ' +
        'and returns the updated profile. Only customers can change their own email (403 ' +
        'FORBIDDEN for staff, manager and admin). Returns 422 AUTH.OTP_INVALID or ' +
        'AUTH.OTP_ATTEMPTS_EXCEEDED for bad codes, and 503 SERVICE_UNAVAILABLE when the OTP ' +
        'store is unavailable.',
      access: 'authenticated',
      request: { body: confirmEmailChangeBodySchema },
      response: meResponseSchema,
      errors: [403, 409, 422, 503],
      handler: ({ auth, body }) => me.confirmEmailChange(auth, body),
    }),
  ]);
}
