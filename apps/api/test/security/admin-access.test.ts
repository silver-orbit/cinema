import { readFileSync } from 'node:fs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { bearer, createTestApp } from '@test/support/helpers';

const ADMIN_PREFIX = '/admin/';
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];

// app.test.ts keeps this file equal to the document built from the route groups.
const { paths } = JSON.parse(
  readFileSync(new URL('../../openapi.json', import.meta.url), 'utf8'),
) as { paths: Record<string, Partial<Record<HttpMethod, object>>> };

const adminRoutes = Object.entries(paths)
  .filter(([path]) => path.startsWith(ADMIN_PREFIX))
  .flatMap(([path, operations]) =>
    HTTP_METHODS.filter((method) => operations[method]).map((method) => ({
      method,
      path,
      url: '/api/v1' + path.replace(/\{\w+\}/g, '00000000-0000-4000-8000-000000000001'),
    })),
  );

describe('every admin route', () => {
  const app = createTestApp({ env: { RATE_LIMIT_PER_MINUTE: '10000' } });

  it('is found in the OpenAPI document', () => {
    expect(adminRoutes.length).toBeGreaterThan(0);
  });

  it.each(adminRoutes)(
    '$method $path answers 401 to a guest and 403 to a customer',
    async ({ method, url }) => {
      const guest = await request(app)[method](url);
      expect(guest.status).toBe(401);
      expect(guest.body.code).toBe('UNAUTHORIZED');

      const customer = await request(app)
        [method](url)
        .set('authorization', await bearer('customer'));
      expect(customer.status).toBe(403);
      expect(customer.body.code).toBe('FORBIDDEN');
    },
  );
});
