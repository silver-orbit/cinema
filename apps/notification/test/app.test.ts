import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp, signAsApi } from './helpers';

const app = createTestApp();

describe('app', () => {
  it('GET /health returns ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'notification' });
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

  it('requires a service token to post to the email endpoint', async () => {
    const res = await request(app).post('/api/v1/emails').set('x-request-id', 'email-request');

    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe('Bearer');
    expect(res.body).toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
      requestId: 'email-request',
    });
  });

  it('lets a valid token reach the current not-found handler', async () => {
    const token = await signAsApi('notification', 'emails:send');
    const res = await request(app).post('/api/v1/emails').set('authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('preserves the response for an unknown method on the email path', async () => {
    const res = await request(app).get('/api/v1/emails');

    expect(res.status).toBe(404);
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
