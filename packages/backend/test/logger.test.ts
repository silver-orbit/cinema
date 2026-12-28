import express from 'express';
import { pino } from 'pino';
import { expect, it, vi } from 'vitest';
import { createHttpLogger } from '../src/logger/logger';
import { serve } from './helpers';

it('logs the request without its search text', async () => {
  const lines: string[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
  const app = express()
    .use(createHttpLogger(logger))
    .get('/orders', (_req, res) => void res.json({}));
  const baseUrl = await serve(app);
  await fetch(`${baseUrl}/orders?q=K7M2P9XQ4T&page=2`);
  await fetch(`${baseUrl}/orders?page=3&q=Nguyen%20Van%20An`);

  await vi.waitFor(() => expect(lines).toHaveLength(2));
  expect(lines.join()).not.toMatch(/K7M2P9XQ4T|Nguyen/);
  const { req } = JSON.parse(lines[0]!) as { req: { url: string; method: string } };
  expect(req).toMatchObject({ method: 'GET', url: '/orders?q=[Redacted]&page=2' });
});
