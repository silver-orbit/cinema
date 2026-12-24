import { PAYMENT_ERROR_CODE } from '@repo/backend';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { MODULE_ERROR_HTTP_STATUS } from '@/payments.errors';
import { createTestApp } from '../helpers';

const app = createTestApp();

it('gives every payment error code a status', () => {
  expect(MODULE_ERROR_HTTP_STATUS).toEqual({
    [PAYMENT_ERROR_CODE.AMOUNT_MISMATCH]: 409,
    [PAYMENT_ERROR_CODE.ORDER_EXPIRED]: 422,
    [PAYMENT_ERROR_CODE.RECONCILIATION_NOT_FOUND]: 404,
    [PAYMENT_ERROR_CODE.RECONCILIATION_ALREADY_CLOSED]: 409,
  });
});

describe('app', () => {
  it('GET /health returns ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'payment' });
  });

  it('echoes x-request-id', async () => {
    const res = await request(app).get('/health').set('x-request-id', 'abc-123');

    expect(res.headers['x-request-id']).toBe('abc-123');
  });

  it('returns the error contract for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope').set('x-request-id', 'req-1');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND', requestId: 'req-1' });
  });

  it('rejects bodies over the limit with 413', async () => {
    const res = await request(app)
      .post('/api/v1/nope')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ data: 'x'.repeat(200_000) }));

    expect(res.status).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
