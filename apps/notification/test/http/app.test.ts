import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { sendEmailResponseSchema } from '@/http/emails.dto';
import { createTestApp, signAsApi } from '../helpers';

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
    const res = await request(app)
      .post('/api/v1/internal/emails')
      .set('x-request-id', 'email-request');

    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe('Bearer');
    expect(res.body).toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
      requestId: 'email-request',
    });
  });

  it('validates body on POST /api/v1/internal/emails when given a valid service token', async () => {
    const token = await signAsApi('notification', 'emails:send');
    const res = await request(app)
      .post('/api/v1/internal/emails')
      .set('authorization', `Bearer ${token}`)
      .send({ template: 'unknown', to: 'bad' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('accepts a valid email request with 202 and returns the message id', async () => {
    const token = await signAsApi('notification', 'emails:send');
    const body = {
      template: 'email-verification',
      to: 'user@cinema.local',
      idempotencyKey: 'http-test-1',
      data: { fullName: 'Nguyen Van A', code: '123456', expiresInMinutes: 10 },
    };
    const old = await request(app)
      .post('/api/v1/emails')
      .set('authorization', `Bearer ${token}`)
      .send(body)
      .expect(404);
    expect(old.body.code).toBe('NOT_FOUND');
    const res = await request(app)
      .post('/api/v1/internal/emails')
      .set('authorization', `Bearer ${token}`)
      .send(body);
    expect(res.status).toBe(202);
    const parsed = sendEmailResponseSchema.parse(res.body);
    expect(parsed.success).toBe(true);
    expect(parsed.data.id).toBeTruthy();
  });

  it('preserves the response for an unknown method on the email path', async () => {
    const res = await request(app).get('/api/v1/internal/emails');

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

it.each([
  ['payment', 'emails:send'],
  ['notification', 'payments:create'],
] as const)('rejects mismatched aud=%s scope=%s before parsing', async (aud, scope) => {
  const jwt = await signAsApi(aud, scope);
  await request(app)
    .post('/api/v1/internal/emails')
    .set('authorization', 'Bearer ' + jwt)
    .send({})
    .expect('WWW-Authenticate', 'Bearer')
    .expect(401);
});
