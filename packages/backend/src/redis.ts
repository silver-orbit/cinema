import type { Logger } from 'pino';
import { createClient } from 'redis';

type RedisEnv = {
  REDIS_URL: string;
};

export function createRedis(env: RedisEnv, logger: Logger) {
  const client = createClient({
    url: env.REDIS_URL,
    // Fail commands immediately while reconnecting.
    disableOfflineQueue: true,
    socket: { connectTimeout: 5000 },
  });
  client.on('error', (err: unknown) => logger.warn({ err }, 'redis error'));
  return client;
}

export type RedisClient = ReturnType<typeof createRedis>;
