import { REQUEST_ID_HEADER } from '@repo/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers';

describe('CORS request ID', () => {
  const origin = 'https://web.example';
  const app = createTestApp({ env: { CORS_ORIGINS: origin } });

  it('exposes the request ID for allowed origins with credentials', async () => {
    const res = await request(app).get('/health').set('origin', origin);

    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-expose-headers']).toBe(REQUEST_ID_HEADER);
    expect(res.headers[REQUEST_ID_HEADER]).toBeDefined();
  });

  it('does not grant access to another origin', async () => {
    const res = await request(app).get('/health').set('origin', 'https://other.example');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
