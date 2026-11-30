import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GatewayTimeoutException, ServiceUnavailableException } from '../src/errors';
import { createServiceClient } from '../src/http/service-client';

let server: Server;
let baseUrl: string;
let lastHeaders: IncomingHttpHeaders = {};

beforeAll(async () => {
  server = createServer((req, res) => {
    lastHeaders = req.headers;
    if (req.url === '/slow') return void setTimeout(() => res.end('{}'), 200);
    res.writeHead(req.url === '/missing' ? 404 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ path: req.url }));
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

describe('createServiceClient', () => {
  it('forwards the request id and default headers', async () => {
    const call = createServiceClient({ baseUrl, headers: { 'x-api-key': 'key' } });
    const res = await call<{ path: string }>('/orders', { requestId: 'req-1' });

    expect(res).toEqual({ ok: true, status: 200, body: { path: '/orders' } });
    expect(lastHeaders['x-request-id']).toBe('req-1');
    expect(lastHeaders['x-api-key']).toBe('key');
  });

  it('returns non-2xx responses instead of throwing', async () => {
    const res = await createServiceClient({ baseUrl })('/missing');
    expect(res.ok).toBe(false);
    expect(res.status).toBe(404);
  });

  it('throws GatewayTimeoutException on timeout', async () => {
    const call = createServiceClient({ baseUrl, timeoutMs: 50 });
    await expect(call('/slow')).rejects.toBeInstanceOf(GatewayTimeoutException);
  });

  it('throws ServiceUnavailableException when the service is unreachable', async () => {
    const call = createServiceClient({ baseUrl: 'http://127.0.0.1:1' });
    await expect(call('/')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
