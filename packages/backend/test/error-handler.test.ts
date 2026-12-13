import express from 'express';
import { pinoHttp } from 'pino-http';
import { beforeAll, describe, expect, it } from 'vitest';
import { createErrorHandler, PG_ERROR_CODE } from '../src/middlewares/error-handler';
import { serve, silentLogger } from './helpers';

const SECRET_DETAIL = 'duplicate key value violates unique constraint "users_email_key"';

function postgresError(code: string) {
  return Object.assign(new Error(SECRET_DETAIL), { code, table: 'users' });
}

describe('createErrorHandler with Postgres errors', () => {
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(pinoHttp({ logger: silentLogger }));
    app.get('/pg/:code', (req) => {
      throw postgresError(req.params.code);
    });
    app.use(createErrorHandler());
    baseUrl = await serve(app);
  });

  it.each([
    [PG_ERROR_CODE.UNIQUE_VIOLATION, 409, 'CONFLICT'],
    [PG_ERROR_CODE.FOREIGN_KEY_VIOLATION, 409, 'CONFLICT'],
    [PG_ERROR_CODE.CHECK_VIOLATION, 422, 'UNPROCESSABLE_ENTITY'],
    [PG_ERROR_CODE.NOT_NULL_VIOLATION, 422, 'UNPROCESSABLE_ENTITY'],
    [PG_ERROR_CODE.INVALID_TEXT_REPRESENTATION, 400, 'BAD_REQUEST'],
    ['40001', 500, 'INTERNAL'],
  ])('maps %s to %i without leaking the database message', async (code, status, errorCode) => {
    const res = await fetch(`${baseUrl}/pg/${code}`);
    const body = await res.text();

    expect(res.status).toBe(status);
    expect(JSON.parse(body)).toMatchObject({ code: errorCode });
    expect(body).not.toContain('users');
    expect(body).not.toContain('constraint');
  });
});
