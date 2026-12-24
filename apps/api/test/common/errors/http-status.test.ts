import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  AppException,
  createErrorHandler,
  createHttpLogger,
  createLogger,
  PAYMENT_ERROR_CODE,
} from '@repo/backend';
import { COMMON_ERROR_CODE } from '@repo/contracts';
import { ERROR_CODE_HTTP_STATUS, MODULE_ERROR_HTTP_STATUS } from '@/common/errors';
import { AUTH_ERROR_CODE } from '@/modules/auth/auth.errors';
import { USER_ERROR_CODE, UserNotFoundException } from '@/modules/users/users.errors';

describe('error codes', () => {
  it('maps every common code to a status', () => {
    for (const code of Object.values(COMMON_ERROR_CODE)) {
      expect(ERROR_CODE_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it('maps module codes', () => {
    expect(ERROR_CODE_HTTP_STATUS[USER_ERROR_CODE.NOT_FOUND]).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS[USER_ERROR_CODE.EMAIL_TAKEN]).toBe(409);
    expect(ERROR_CODE_HTTP_STATUS[USER_ERROR_CODE.EMAIL_UNCHANGED]).toBe(422);
  });

  it('maps the reconciliation codes it passes on from Payment', () => {
    expect(ERROR_CODE_HTTP_STATUS[PAYMENT_ERROR_CODE.RECONCILIATION_NOT_FOUND]).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS[PAYMENT_ERROR_CODE.RECONCILIATION_ALREADY_CLOSED]).toBe(409);
  });

  it('maps a wrong bank transfer note to 422', () => {
    expect(ERROR_CODE_HTTP_STATUS['REFUND.TRANSFER_NOTE_MISMATCH']).toBe(422);
  });

  it('maps login error codes', () => {
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.INVALID_CREDENTIALS]).toBe(401);
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.EMAIL_NOT_VERIFIED]).toBe(403);
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.ACCOUNT_BANNED]).toBe(403);
  });

  it('maps invalid refresh tokens to 401', () => {
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.INVALID_REFRESH_TOKEN]).toBe(401);
  });

  it('maps OTP error codes', () => {
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.OTP_INVALID]).toBe(422);
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.OTP_ATTEMPTS_EXCEEDED]).toBe(422);
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.OTP_RESEND_TOO_SOON]).toBe(429);
  });

  it('maps session management error codes', () => {
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.SESSION_NOT_FOUND]).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.CANNOT_REVOKE_CURRENT_SESSION]).toBe(422);
  });

  it('maps password change error codes', () => {
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.CURRENT_PASSWORD_INVALID]).toBe(422);
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.PASSWORD_NOT_SET]).toBe(422);
    expect(ERROR_CODE_HTTP_STATUS[AUTH_ERROR_CODE.PASSWORD_UNCHANGED]).toBe(422);
  });

  it('module exceptions carry their code and a default message', () => {
    const error = new UserNotFoundException();

    expect(error.code).toBe('USER.NOT_FOUND');
    expect(error.name).toBe('UserNotFoundException');
    expect(error.message).toBe('User not found');
  });

  it.each([
    [new UserNotFoundException(), 404],
    [
      new (class extends AppException {
        readonly code = 'constructor';
      })('Unmapped error'),
      500,
    ],
  ])('returns the HTTP status for $code', async (error, status) => {
    const app = express();
    app.use(createHttpLogger(createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, 'test')));
    app.get('/', () => {
      throw error;
    });
    app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS));

    const res = await request(app).get('/');
    expect(res.status).toBe(status);
    expect(res.body.code).toBe(error.code);
  });
});
