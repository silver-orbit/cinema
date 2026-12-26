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
      .post('/api/v1/admin/users')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ name: 'x'.repeat(200_000) }));

    expect(res.status).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/v1/admin/users')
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
      request(limited)
        .post('/api/v1/admin/users')
        .set('content-type', 'application/json')
        .send('{');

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
      '/admin/audit-logs',
      '/admin/cinemas',
      '/admin/cinemas/{id}',
      '/admin/cinemas/{id}/concessions',
      '/admin/cinemas/{id}/concessions/{concessionId}',
      '/admin/cinemas/{id}/rooms',
      '/admin/concessions',
      '/admin/concessions/{id}',
      '/admin/movie-imports/tmdb',
      '/admin/movie-imports/tmdb/{tmdbId}',
      '/admin/movie-versions/{id}',
      '/admin/movies',
      '/admin/movies/{id}',
      '/admin/movies/{id}/archive',
      '/admin/movies/{id}/publish',
      '/admin/movies/{id}/versions',
      '/admin/orders',
      '/admin/orders/lookup',
      '/admin/orders/{id}',
      '/admin/orders/{id}/concessions/collect',
      '/admin/orders/{id}/payments',
      '/admin/orders/{id}/tickets',
      '/admin/price-lists',
      '/admin/price-lists/{id}',
      '/admin/reconciliations',
      '/admin/reconciliations/{id}',
      '/admin/reconciliations/{id}/close',
      '/admin/refunds',
      '/admin/refunds/{id}',
      '/admin/refunds/{id}/account',
      '/admin/refunds/{id}/complete',
      '/admin/refunds/{id}/fail',
      '/admin/reports/cinemas',
      '/admin/reports/concessions',
      '/admin/reports/movies',
      '/admin/reports/overview',
      '/admin/reports/time-slots',
      '/admin/room-layouts/{id}',
      '/admin/rooms/{id}',
      '/admin/rooms/{id}/layout-draft',
      '/admin/rooms/{id}/layout-draft/copy',
      '/admin/rooms/{id}/layout-draft/publish',
      '/admin/rooms/{id}/layouts',
      '/admin/seat-types',
      '/admin/seat-types/{code}',
      '/admin/seats/{id}/status',
      '/admin/showtimes',
      '/admin/showtimes/bulk',
      '/admin/showtimes/bulk/cancel',
      '/admin/showtimes/bulk/delete',
      '/admin/showtimes/bulk/publish',
      '/admin/showtimes/{id}',
      '/admin/showtimes/{id}/attendance',
      '/admin/showtimes/{id}/cancel',
      '/admin/showtimes/{id}/prices',
      '/admin/showtimes/{id}/publish',
      '/admin/showtimes/{id}/sales-window',
      '/admin/tickets/verify',
      '/admin/tickets/{id}/check-in',
      '/admin/users',
      '/admin/users/{id}',
      '/admin/users/{id}/ban',
      '/admin/users/{id}/cinema',
      '/admin/users/{id}/password',
      '/admin/users/{id}/role',
      '/admin/users/{id}/unban',
      '/ai/chat',
      '/ai/conversations',
      '/ai/conversations/{id}',
      '/ai/status',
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
      '/internal/payment-events',
      '/me',
      '/me/email',
      '/me/email/confirm',
      '/me/orders',
      '/me/orders/{id}',
      '/me/sessions',
      '/me/sessions/{id}',
      '/orders',
      '/orders/guest-session',
      '/orders/lookup',
      '/orders/lookup/logout',
      '/orders/lookup/results',
      '/orders/lookup/results/{id}',
      '/orders/lookup/verify',
      '/orders/{id}',
      '/orders/{id}/payment',
      '/orders/{id}/refunds',
      '/orders/{id}/refunds/{refundId}/account',
      '/orders/{id}/tickets',
      '/orders/{id}/tickets/resend',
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
    expect(res.body.paths['/admin/users'].get).toMatchObject({
      operationId: 'listUsers',
      security: [{ bearerAuth: [] }],
    });
    expect(res.body.paths['/admin/users/{id}'].get).toMatchObject({
      operationId: 'getUser',
      security: [{ bearerAuth: [] }],
    });
    expect(res.body.paths['/admin/users'].get.responses).toHaveProperty('403');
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
