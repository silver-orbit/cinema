import { TimeoutReadError } from 'redis';
import { expect, it } from 'vitest';
import { createRedis } from '../src/redis';
import { silentLogger } from './helpers';

it('times out a sent command when a connected Redis server stops replying', async ({
  onTestFinished,
}) => {
  const client = createRedis(
    { REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379' },
    silentLogger,
  );
  onTestFinished(() => {
    if (client.isOpen) client.destroy();
  });
  await client.connect();
  expect(await client.ping()).toBe('PONG');

  // Redis suppresses even this command's reply, only on this connection.
  await expect(client.sendCommand(['CLIENT', 'REPLY', 'OFF'])).rejects.toBeInstanceOf(
    TimeoutReadError,
  );
  expect(client.isReady).toBe(true);
}, 10_000);
