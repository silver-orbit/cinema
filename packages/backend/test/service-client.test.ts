import { ErrorResponse, PaginatedResponse, SuccessResponse } from '@repo/contracts';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { GatewayTimeoutException, ServiceUnavailableException } from '../src/errors';
import { createServiceClient, ServiceCallException } from '../src/http/service-client';

let server: Server;
let baseUrl: string;
let lastHeaders: IncomingHttpHeaders = {};

const pathSchema = z.object({ path: z.string() });

beforeAll(async () => {
  server = createServer((req, res) => {
    lastHeaders = req.headers;
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    switch (req.url) {
      case '/slow':
        return void setTimeout(() => json(200, SuccessResponse.of({ path: '/slow' })), 200);
      case '/missing':
        return json(404, new ErrorResponse('USER_NOT_FOUND', 'User not found'));
      case '/list':
        return json(
          200,
          PaginatedResponse.of({ items: [{ path: '/a' }], page: 2, limit: 1, total: 3 }),
        );
      case '/wrong-data':
        return json(200, SuccessResponse.of({ path: 42 }));
      case '/bad-gateway':
        res.writeHead(502, { 'content-type': 'text/html' });
        return void res.end('<html>Bad Gateway</html>');
      default:
        return json(200, SuccessResponse.of({ path: req.url }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

describe('createServiceClient', () => {
  it('returns the checked data and forwards the request id and default headers', async () => {
    const call = createServiceClient({ baseUrl, headers: { 'x-api-key': 'key' } });
    const data = await call(pathSchema, { url: '/orders', requestId: 'req-1' });

    expect(data).toEqual({ path: '/orders' });
    expectTypeOf(data).toEqualTypeOf<{ path: string }>();
    expect(lastHeaders['x-request-id']).toBe('req-1');
    expect(lastHeaders['x-api-key']).toBe('key');
  });

  it('returns a checked page and rejects items of another shape', async () => {
    const call = createServiceClient({ baseUrl });
    const page = await call.page(pathSchema, { url: '/list', requestId: 'req-2' });

    expect(page).toEqual({ items: [{ path: '/a' }], page: 2, limit: 1, total: 3 });
    expect(lastHeaders['x-request-id']).toBe('req-2');
    await expect(
      call.page(z.object({ path: z.number() }), { url: '/list' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(call.page(pathSchema, { url: '/missing' })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('throws ServiceCallException with the error envelope', async () => {
    const error = await createServiceClient({ baseUrl })(pathSchema, { url: '/missing' }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(ServiceCallException);
    expect(error).toMatchObject({ status: 404, body: { code: 'USER_NOT_FOUND' } });
  });

  it.each(['/wrong-data', '/bad-gateway'])(
    'throws ServiceUnavailableException for an unexpected answer (%s)',
    async (url) => {
      const call = createServiceClient({ baseUrl });
      const error = await call(pathSchema, { url }).catch((err: unknown) => err);

      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect(error).not.toBeInstanceOf(ServiceCallException);
    },
  );

  it('throws GatewayTimeoutException on timeout', async () => {
    const call = createServiceClient({ baseUrl, timeoutMs: 50 });
    await expect(call(pathSchema, { url: '/slow' })).rejects.toBeInstanceOf(
      GatewayTimeoutException,
    );
  });

  it('throws ServiceUnavailableException when the service is unreachable', async () => {
    const call = createServiceClient({ baseUrl: 'http://127.0.0.1:1' });
    await expect(call(pathSchema, { url: '/' })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
