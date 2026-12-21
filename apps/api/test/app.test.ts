import { readFileSync } from 'node:fs';
import { REQUEST_ID_HEADER } from '@repo/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from '@test/support/helpers';

const app = createTestApp();

describe('app', () => {
  it('GET /health returns ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'api' });
  });

  it('echoes a valid x-request-id and creates one otherwise', async () => {
    const given = await request(app).get('/health').set('x-request-id', 'abc-123');
    const created = await request(app).get('/health').set('x-request-id', 'bad id!');

    expect(given.headers['x-request-id']).toBe('abc-123');
    expect(created.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns the error contract for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope').set('x-request-id', 'req-1');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND', requestId: 'req-1' });
    expect(Date.parse(res.body.timestamp)).not.toBeNaN();
  });

  it('rejects bodies over the limit with 413', async () => {
    const res = await request(app)
      .post('/api/v1/users')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ name: 'x'.repeat(200_000) }));

    expect(res.status).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/v1/users')
      .set('content-type', 'application/json')
      .send('{');

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BAD_REQUEST');
  });

  it('limits requests per minute', async () => {
    const limited = createTestApp({ env: { RATE_LIMIT_PER_MINUTE: '1' } });

    await request(limited).get('/api/v1/nope');
    const res = await request(limited).get('/api/v1/nope');

    expect(res.status).toBe(429);
    expect(res.body.code).toBe('TOO_MANY_REQUESTS');
    expect(res.headers['retry-after']).toBe('60');
  });

  it('counts rejected bodies against the API-wide limit', async () => {
    const limited = createTestApp({ env: { RATE_LIMIT_PER_MINUTE: '1' } });
    const malformed = () =>
      request(limited).post('/api/v1/users').set('content-type', 'application/json').send('{');

    expect((await malformed()).status).toBe(400);
    expect((await malformed()).status).toBe(429);
  });

  it('sets security headers', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('serves the OpenAPI document', async () => {
    const res = await request(app).get('/docs/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.servers).toEqual([{ url: '/api/v1' }]);
    const generated: unknown = JSON.parse(
      readFileSync(new URL('../openapi.json', import.meta.url), 'utf8'),
    );
    expect(res.body).toEqual(generated);
    expect(res.body.components.securitySchemes).toMatchObject({
      bearerAuth: { type: 'http', scheme: 'bearer' },
      refreshCookie: { type: 'apiKey', in: 'cookie', name: 'refresh_token' },
    });
    expect(Object.keys(res.body.paths).sort()).toEqual([
      '/audit-logs',
      '/auth/google',
      '/auth/login',
      '/auth/logout',
      '/auth/logout-all',
      '/auth/password/change',
      '/auth/password/forgot',
      '/auth/password/options',
      '/auth/password/reset',
      '/auth/refresh',
      '/auth/register',
      '/auth/verify-email',
      '/auth/verify-email/resend',
      '/catalog/cinemas',
      '/catalog/cinemas/{id}/concessions',
      '/catalog/cinemas/{slug}',
      '/catalog/movies',
      '/catalog/movies/suggestions',
      '/catalog/movies/{slug}',
      '/catalog/showtimes',
      '/catalog/showtimes/{id}',
      '/catalog/showtimes/{id}/prices',
      '/catalog/showtimes/{id}/seats',
      '/cinemas',
      '/cinemas/{id}',
      '/cinemas/{id}/concessions',
      '/cinemas/{id}/concessions/{concessionId}',
      '/cinemas/{id}/rooms',
      '/concessions',
      '/concessions/{id}',
      '/me',
      '/me/email',
      '/me/email/confirm',
      '/me/sessions',
      '/me/sessions/{id}',
      '/movie-imports/tmdb',
      '/movie-imports/tmdb/{tmdbId}',
      '/movie-versions/{id}',
      '/movies',
      '/movies/{id}',
      '/movies/{id}/archive',
      '/movies/{id}/publish',
      '/movies/{id}/versions',
      '/orders',
      '/orders/guest-session',
      '/orders/{id}',
      '/orders/{id}/payment',
      '/price-lists',
      '/price-lists/{id}',
      '/room-layouts/{id}',
      '/rooms/{id}',
      '/rooms/{id}/layout-draft',
      '/rooms/{id}/layout-draft/copy',
      '/rooms/{id}/layout-draft/publish',
      '/rooms/{id}/layouts',
      '/seat-types',
      '/seat-types/{code}',
      '/seats/{id}/status',
      '/showtimes',
      '/showtimes/bulk',
      '/showtimes/bulk/cancel',
      '/showtimes/bulk/delete',
      '/showtimes/bulk/publish',
      '/showtimes/{id}',
      '/showtimes/{id}/cancel',
      '/showtimes/{id}/prices',
      '/showtimes/{id}/publish',
      '/showtimes/{id}/sales-window',
      '/users',
      '/users/{id}',
      '/users/{id}/ban',
      '/users/{id}/cinema',
      '/users/{id}/password',
      '/users/{id}/role',
      '/users/{id}/unban',
    ]);
    expect(res.body.paths['/auth/login'].post).toMatchObject({
      operationId: 'login',
      security: [],
    });
    // subtitleLanguageCode accepts null ("remove subtitles") — nullable must survive into the doc.
    for (const name of ['CreateMovieVersionRequest', 'UpdateMovieVersionRequest']) {
      expect(res.body.components.schemas[name].properties.subtitleLanguageCode.type).toEqual([
        'string',
        'null',
      ]);
    }
    expect(res.body.paths['/auth/login'].post.responses['200'].headers).toHaveProperty(
      'Set-Cookie',
    );
    expect(res.body.paths['/auth/refresh'].post).toMatchObject({
      operationId: 'refreshToken',
      security: [{ refreshCookie: [] }],
    });
    expect(res.body.paths['/auth/refresh'].post.parameters).toBeUndefined();
    expect(res.body.paths['/auth/refresh'].post.responses['200'].headers).toHaveProperty(
      'Set-Cookie',
    );
    expect(res.body.paths['/auth/logout'].post).toMatchObject({
      operationId: 'logout',
      security: [{}, { refreshCookie: [] }],
    });
    expect(res.body.paths['/auth/logout'].post.responses['204'].headers).toHaveProperty(
      'Set-Cookie',
    );
    expect(res.body.paths['/auth/logout-all'].post).toMatchObject({
      operationId: 'logoutAll',
      security: [{ bearerAuth: [] }],
      parameters: [{ in: 'cookie', name: 'refresh_token', required: false }],
    });
    expect(res.body.paths['/auth/logout-all'].post.responses['204'].headers).toHaveProperty(
      'Set-Cookie',
    );
    expect(res.body.paths['/users'].get).toMatchObject({
      operationId: 'listUsers',
      security: [{ bearerAuth: [] }],
    });
    expect(res.body.paths['/users/{id}'].get).toMatchObject({
      operationId: 'getUser',
      security: [{ bearerAuth: [] }],
    });
    expect(res.body.paths['/users'].get.responses).toHaveProperty('403');
  });
});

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
