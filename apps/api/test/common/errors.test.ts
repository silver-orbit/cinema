import { ErrorResponse } from '@repo/contracts';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  AppException,
  COMMON_ERROR_CODE,
  createErrorHandler,
  createHttpLogger,
  createLogger,
  ResourceNotFoundException,
} from '@repo/backend';
import { ERROR_CODE_HTTP_STATUS, MODULE_ERROR_HTTP_STATUS } from '@/common/errors/http-status';

describe('error codes', () => {
  it('maps every common code to a status', () => {
    for (const code of Object.values(COMMON_ERROR_CODE)) {
      expect(ERROR_CODE_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it.each([
    [new ResourceNotFoundException(), 404],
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
    app.use(createErrorHandler(ErrorResponse, MODULE_ERROR_HTTP_STATUS));

    const res = await request(app).get('/');
    expect(res.status).toBe(status);
    expect(res.body.code).toBe(error.code);
  });
});
