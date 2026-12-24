import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { defineRoutes, mountRoutes, route } from '@/common/http';
import { items } from '@test/support/factories/routes';
import { testConfig } from '@test/support/helpers';
import { createRegistry, z } from '@/openapi';
import { registerRoutes, toOpenApiPath } from '@/openapi/register-routes';

describe('registerRoutes', () => {
  const registry = createRegistry();
  registerRoutes(registry, items);
  const paths = registry.definitions.flatMap((d) => (d.type === 'route' ? [d.route] : []));
  const byId = (id: string) => paths.find((r) => r.operationId === id)!;

  it('turns Express paths into OpenAPI paths', () => {
    expect(toOpenApiPath('/admin/users', '/')).toBe('/admin/users');
    expect(toOpenApiPath('/admin/users', '/:id/roles/:roleId')).toBe(
      '/admin/users/{id}/roles/{roleId}',
    );
    expect(byId('getItem').path).toBe('/items/{id}');
  });

  it('derives security and error responses from the route', () => {
    expect(Object.keys(byId('getItem').responses)).toEqual([
      '200',
      '400',
      '401',
      '403',
      '404',
      '429',
      '500',
    ]);
    expect(byId('getItem').security).toEqual([{ bearerAuth: [] }]);
    expect(Object.keys(byId('createItem').responses)).toEqual(['204', '400', '413', '429', '500']);
    expect(byId('createItem').security).toEqual([]);
    expect(Object.keys(byId('whoAmI').responses)).toEqual(['200', '401', '429', '500']);
    expect(byId('whoIsVisiting').security).toEqual([{}, { bearerAuth: [] }]);
    expect(Object.keys(byId('whoIsVisiting').responses)).toEqual(['200', '401', '429', '500']);
  });

  it('documents an ordinary cookie without changing route security', () => {
    const visits = byId('getVisits');
    expect(visits.security).toEqual([]);
    expect(visits.request?.cookies?.safeParse({ visits: '3' })).toMatchObject({
      success: true,
      data: { visits: 3 },
    });
  });

  it('documents the headers of the success response', () => {
    const download = defineRoutes('/download', 'Download', [
      route({
        method: 'post',
        path: '/',
        operationId: 'download',
        summary: 'Download an item',
        access: 'public',
        status: 204,
        responseHeaders: z.object({ 'Content-Disposition': z.string() }),
        handler: async () => {},
      }),
    ]);
    const own = createRegistry();
    registerRoutes(own, download);
    const [downloadRoute] = own.definitions.flatMap((d) => (d.type === 'route' ? [d.route] : []));

    expect(downloadRoute.responses['204']).toHaveProperty('headers', expect.anything());
    expect(byId('getItem').responses['200']).not.toHaveProperty('headers', expect.anything());
  });

  it('supports bodyless 202 Accepted routes in Express and OpenAPI', async () => {
    const jobs = defineRoutes('/jobs', 'Jobs', [
      route({
        method: 'post',
        path: '/',
        operationId: 'enqueueJob',
        summary: 'Enqueue a job',
        access: 'public',
        status: 202,
        handler: async () => {},
      }),
    ]);
    const own = createRegistry();
    registerRoutes(own, jobs);
    const [jobRoute] = own.definitions.flatMap((d) => (d.type === 'route' ? [d.route] : []));
    expect(jobRoute.responses['202']).toMatchObject({ description: 'Accepted' });

    const jobApp = express();
    jobApp.use(
      '/jobs',
      mountRoutes(
        jobs,
        createAuthenticate(new AccessTokenService(testConfig().auth.jwt)),
        (_req, _res, next) => next(),
      ),
    );
    const res = await request(jobApp).post('/jobs');
    expect(res.status).toBe(202);
    expect(res.text).toBe('');
  });
});
