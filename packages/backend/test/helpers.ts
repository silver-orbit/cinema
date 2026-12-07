import type { Express } from 'express';
import type { AddressInfo } from 'node:net';
import { pino } from 'pino';
import { afterAll } from 'vitest';

/** Serves `app` on a free port until the test file ends; returns its base URL. */
export async function serve(app: Express): Promise<string> {
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  afterAll(() => void server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export const silentLogger = pino({ level: 'silent' });
