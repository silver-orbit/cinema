import { REQUEST_ID_HEADER } from '@repo/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers';

describe('CORS response headers', () => {
  const origin = 'https://web.example';
  const app = createTestApp({ env: { CORS_ORIGINS: origin } });

  it('exposes the request ID and Retry-After for allowed origins with credentials', async () => {
    const res = await request(app).get('/health').set('origin', origin);

    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    const exposed = res.headers['access-control-expose-headers'].toLowerCase().split(/\s*,\s*/);
    expect(new Set(exposed)).toEqual(new Set([REQUEST_ID_HEADER, 'retry-after']));
    expect(res.headers[REQUEST_ID_HEADER]).toBeDefined();
  });

  it('does not grant access to another origin', async () => {
    const res = await request(app).get('/health').set('origin', 'https://other.example');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
