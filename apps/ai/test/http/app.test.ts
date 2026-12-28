import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from '../support/app';
import { scriptedModel } from '../support/model';

const { app } = createTestApp(scriptedModel([]));

describe('app', () => {
  it('GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.body).toEqual({ status: 'ok', service: 'ai' });
  });

  it('returns the error contract for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND' });
  });
});
